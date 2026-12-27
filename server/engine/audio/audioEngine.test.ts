import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  AudioBusManager,
  AudioFilterEngine,
  AudioMeterEngine,
  AudioMixer,
  AudioSyncManager,
  computeEqCurveDb,
  createDefaultEqBands,
  createDefaultFilterConfig,
  dbToFaderPos,
  faderPosToDb,
  linearToDb,
  type EqFilterParams,
} from './index.ts';
import { runFfmpegJob } from '../../mediaEngine.ts';

const SR = 48000;

function fillSine(buf: Float32Array, freqHz: number, amp: number, phaseOffset = 0): void {
  for (let i = 0; i < buf.length; i++) {
    buf[i] = Math.sin((2 * Math.PI * freqHz * i) / SR + phaseOffset) * amp;
  }
}

function measureRms(buf: Float32Array, start = 0): number {
  let sum = 0;
  const count = Math.max(1, buf.length - start);
  for (let i = start; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / count);
}

function measurePeak(buf: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > peak) peak = a;
  }
  return peak;
}

test('Logarithmic fader curve maps 0 -> -96 dB, 0.75 -> 0 dB unity, 1.0 -> +12 dB', () => {
  assert.equal(faderPosToDb(0), -96);
  assert.ok(Math.abs(faderPosToDb(0.75)) < 0.01);
  assert.ok(Math.abs(faderPosToDb(1) - 12) < 0.01);
  assert.ok(Math.abs(dbToFaderPos(0) - 0.75) < 0.01);
  assert.ok(Math.abs(dbToFaderPos(6) - 0.875) < 0.01);
});

test('AudioMeterEngine measures exact Peak, RMS, clip indicator, peak hold, and decay', () => {
  const meter = new AudioMeterEngine({ decayDbPerSec: 48, peakHoldMs: 500 });
  const left = new Float32Array(1024);
  const right = new Float32Array(1024);
  fillSine(left, 1000, 0.5); // -6.02 dBFS peak, -9.03 dBFS RMS
  fillSine(right, 1000, 1.05); // clipped!

  meter.processBlock('m1', left, right, SR);
  const snap = meter.getSnapshot('m1');
  assert.ok(Math.abs(snap.peakLeftDb - -6.02) < 0.15, `expected ~-6 dB peak L, got ${snap.peakLeftDb}`);
  assert.ok(Math.abs(snap.rmsLeftDb - -9.03) < 0.25, `expected ~-9 dB RMS L, got ${snap.rmsLeftDb}`);
  assert.equal(snap.clipLeft, false);
  assert.equal(snap.clipRight, true);
  assert.ok(snap.clipCount >= 1);

  // Silence block: peak decays while peakHold stays pinned during hold window
  left.fill(0);
  right.fill(0);
  meter.processBlock('m1', left, right, SR);
  const after = meter.getSnapshot('m1');
  assert.ok(after.peakLeftDb < snap.peakLeftDb, 'peak must decay on silence');
  assert.equal(after.peakHoldLeftDb, snap.peakHoldLeftDb, 'peak hold must remain pinned during hold time');
});

test('AudioFilterEngine processes real audio through every DSP filter type', () => {
  const engine = new AudioFilterEngine();
  const n = 4800; // 100 ms @ 48 kHz

  // 1. Gain (+6 dB doubles amplitude)
  {
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    fillSine(l, 440, 0.25);
    fillSine(r, 440, 0.25);
    const cfg = createDefaultFilterConfig('gain', 'g1');
    cfg.params = { gainDb: 6.02 };
    engine.processChain('t-gain', [cfg], l, r, SR);
    assert.ok(Math.abs(measurePeak(l) - 0.5) < 0.02);
  }

  // 2. Noise Suppression (attenuates steady low-level noise below voice level)
  {
    const l = new Float32Array(512);
    const r = new Float32Array(512);
    const cfg = createDefaultFilterConfig('noise-suppression', 'ns1');
    cfg.params = { strength: 0.8, mode: 'adaptive-dsp' };
    let lastNoiseRms = 1;
    for (let b = 0; b < 12; b++) {
      fillSine(l, 180, 0.002); // quiet hum
      fillSine(r, 180, 0.002);
      engine.processChain('t-ns', [cfg], l, r, SR);
      lastNoiseRms = measureRms(l);
    }
    assert.ok(lastNoiseRms < 0.001, `expected noise suppressed, got RMS=${lastNoiseRms}`);
  }

  // 3. Noise Gate (closes below threshold, opens above)
  {
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    const cfg = createDefaultFilterConfig('noise-gate', 'ng1');
    cfg.params = { thresholdDb: -30, attackMs: 2, holdMs: 20, releaseMs: 20 };
    fillSine(l, 440, 0.005); // -46 dBFS
    fillSine(r, 440, 0.005);
    engine.processChain('t-ng', [cfg], l, r, SR);
    assert.ok(measureRms(l, 2400) < 0.0005, 'gate must close on quiet input');

    fillSine(l, 440, 0.3); // -10.5 dBFS
    fillSine(r, 440, 0.3);
    engine.processChain('t-ng', [cfg], l, r, SR);
    assert.ok(measureRms(l, 1200) > 0.18, 'gate must open on loud input');
  }

  // 4. Downward Expander
  {
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    const cfg = createDefaultFilterConfig('expander', 'exp1');
    cfg.params = { thresholdDb: -24, ratio: 3, attackMs: 5, releaseMs: 40 };
    fillSine(l, 440, 0.02); // -34 dBFS
    fillSine(r, 440, 0.02);
    const before = measureRms(l);
    engine.processChain('t-exp', [cfg], l, r, SR);
    assert.ok(measureRms(l, 2400) < before * 0.5, 'expander must reduce low-level signal');
  }

  // 5. De-esser (cuts 6.5 kHz sibilance while preserving 300 Hz fundamental)
  {
    const cfg = createDefaultFilterConfig('de-esser', 'de1');
    cfg.params = { frequency: 6500, thresholdDb: -30, reductionDb: 12, q: 2.5 };
    const sibL = new Float32Array(n);
    const sibR = new Float32Array(n);
    fillSine(sibL, 6500, 0.4);
    fillSine(sibR, 6500, 0.4);
    const sibBefore = measureRms(sibL);
    engine.processChain('t-de-s', [cfg], sibL, sibR, SR);
    const sibAfter = measureRms(sibL, 2000);

    const lowL = new Float32Array(n);
    const lowR = new Float32Array(n);
    fillSine(lowL, 300, 0.4);
    fillSine(lowR, 300, 0.4);
    const lowBefore = measureRms(lowL);
    engine.processChain('t-de-l', [cfg], lowL, lowR, SR);
    const lowAfter = measureRms(lowL, 2000);

    assert.ok(sibAfter < sibBefore * 0.55, `de-esser must attenuate 6.5 kHz sibilance (${sibAfter} vs ${sibBefore})`);
    assert.ok(lowAfter > lowBefore * 0.92, `de-esser must preserve 300 Hz voice body (${lowAfter} vs ${lowBefore})`);
  }

  // 6. Parametric EQ + curve accuracy
  {
    const bands = createDefaultEqBands();
    bands[2].frequency = 1000;
    bands[2].gainDb = 9;
    bands[2].q = 1.4;
    const eqCfg = createDefaultFilterConfig('eq', 'eq1');
    (eqCfg.params as EqFilterParams).bands = bands;
    const curve = computeEqCurveDb(bands, SR, 64);
    const near1k = curve.reduce((best, p) => (Math.abs(p.frequency - 1000) < Math.abs(best.frequency - 1000) ? p : best));
    assert.ok(Math.abs(near1k.gainDb - 9) < 1.2, `curve near 1 kHz should be ~+9 dB, got ${near1k.gainDb}`);

    const l = new Float32Array(n);
    const r = new Float32Array(n);
    fillSine(l, 1000, 0.1);
    fillSine(r, 1000, 0.1);
    const before = measureRms(l);
    engine.processChain('t-eq', [eqCfg], l, r, SR);
    const gainMeasuredDb = linearToDb(measureRms(l, 1500) / before);
    assert.ok(Math.abs(gainMeasuredDb - 9) < 1.0, `measured EQ boost should be ~+9 dB, got ${gainMeasuredDb}`);
  }

  // 7. Compressor
  {
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    fillSine(l, 440, 0.8); // -1.9 dBFS
    fillSine(r, 440, 0.8);
    const cfg = createDefaultFilterConfig('compressor', 'c1');
    cfg.params = { thresholdDb: -20, ratio: 4, attackMs: 2, releaseMs: 80, kneeDb: 0, makeupGainDb: 0, preset: 'custom' };
    const before = measureRms(l);
    engine.processChain('t-comp', [cfg], l, r, SR);
    const after = measureRms(l, 1500);
    assert.ok(after < before * 0.4, `compressor must reduce loud signal (${after} vs ${before})`);
  }

  // 8. Brickwall Safety Limiter
  {
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    fillSine(l, 440, 3.0); // massive +9.5 dBFS overdrive
    fillSine(r, 440, 3.0);
    const cfg = createDefaultFilterConfig('limiter', 'lim1');
    cfg.params = { thresholdDb: -2, releaseMs: 50, ceilingDb: -1.0 };
    engine.processChain('t-lim', [cfg], l, r, SR);
    const peakDb = linearToDb(measurePeak(l));
    assert.ok(peakDb <= -0.99, `limiter must clamp strictly <= -1.0 dBFS, got ${peakDb}`);
  }
});

test('AudioBusManager blocks circular bus routing to guarantee feedback freedom', () => {
  const buses = new AudioBusManager();
  assert.equal(buses.wouldCreateCycle('master', 'mic'), true, 'mic already feeds master');
  assert.throws(() => buses.setBusFeeds('master', ['mic']), /Circular audio routing blocked/);
  assert.throws(() => buses.setBusFeeds('aux1', ['aux1']), /Circular audio routing blocked/);

  // Non-cyclic routing succeeds cleanly
  const updated = buses.setBusFeeds('aux1', ['master']);
  assert.deepEqual(updated.feedsBuses, ['master']);
  assert.ok(buses.getProcessingOrder().indexOf('aux1') < buses.getProcessingOrder().indexOf('master'));
});

test('AudioSyncManager shifts positive audio delay by exact sample count and tracks drift', () => {
  const sync = new AudioSyncManager(SR, 500);
  sync.ensureChannel('mic1', 10); // 480 samples delay @ 48 kHz
  const l = new Float32Array(1024);
  const r = new Float32Array(1024);
  l[0] = 1.0;
  r[0] = 1.0;
  sync.processDelayInPlace('mic1', l, r);
  assert.equal(l[0], 0);
  assert.equal(l[480], 1.0, 'impulse must appear at exact 480-sample (10 ms) offset');
  assert.equal(sync.getRecommendedVideoDelayMs([10, -25, 0]), 25);

  sync.recordClockTick(48000, 1000);
  sync.recordClockTick(48000, 2000);
  const drift = sync.getDriftStats();
  assert.equal(drift.totalSamplesProcessed, 96000);
  assert.ok(Number.isFinite(drift.driftPpm));
});

test('AudioMixer handles multi-channel mix, mute, solo, monitor modes, ENHANCE VOICE, feedback warnings, and 1000-block stability benchmark', () => {
  const mixer = new AudioMixer({ sampleRate: 48000, bufferSize: 256 });
  const mic1 = mixer.addChannel({
    id: 'mic1',
    name: 'Pastor Wireless',
    inputType: 'wireless-mic',
    backend: 'synthetic',
    busSends: ['mic'],
    monitorMode: 'monitor-and-output',
  });
  const music = mixer.addChannel({
    id: 'music1',
    name: 'Piano Keys',
    inputType: 'media-audio',
    backend: 'synthetic',
    busSends: ['music'],
    monitorMode: 'output-only',
  });

  // Feedback warning must trigger when wireless mic has live monitoring on
  const initialSnap = mixer.getSnapshot();
  assert.equal(initialSnap.feedbackWarnings.length, 1);

  // Feed real sine waves into both channels
  const inL1 = new Float32Array(256);
  const inR1 = new Float32Array(256);
  const inL2 = new Float32Array(256);
  const inR2 = new Float32Array(256);
  fillSine(inL1, 300, 0.25);
  fillSine(inR1, 300, 0.25);
  fillSine(inL2, 880, 0.2);
  fillSine(inR2, 880, 0.2);

  mixer.capture.pushStereoBlock(mic1.id, inL1, inR1);
  mixer.capture.pushStereoBlock(music.id, inL2, inR2);
  const out = mixer.processBlock();
  assert.ok(measureRms(out.programLeft) > 0.1, 'program output must contain real mixed signal');
  assert.ok(measureRms(out.monitoringLeft) > 0.1, 'monitoring output must receive mic1');

  // Solo music: mic1 must drop from both program and monitoring
  mixer.updateChannel(music.id, { solo: true });
  mixer.capture.pushStereoBlock(mic1.id, inL1, inR1);
  mixer.capture.pushStereoBlock(music.id, inL2, inR2);
  const soloOut = mixer.processBlock();
  assert.ok(measureRms(soloOut.programLeft) > 0.05);
  assert.equal(measureRms(soloOut.monitoringLeft), 0, 'solo on music must silence mic1 monitor');

  // ENHANCE VOICE analyzes actual samples buffered from mic1
  mixer.updateChannel(music.id, { solo: false });
  const enhanced = mixer.enhanceVoice(mic1.id, 'broadcast');
  assert.equal(enhanced.channel.enhancementPreset, 'broadcast');
  assert.equal(enhanced.channel.filters.length, 6);
  assert.ok(enhanced.report.analyzedSamples >= 256);

  // 1000-block stability & CPU benchmark (~5.3 seconds of real-time 48 kHz audio)
  const monL = new Float32Array(256);
  const monR = new Float32Array(256);
  mixer.playback.clear();
  for (let i = 0; i < 1000; i++) {
    mixer.capture.pushStereoBlock(mic1.id, inL1, inR1);
    mixer.capture.pushStereoBlock(music.id, inL2, inR2);
    mixer.processBlock(1000 + i * (256 / 48));
    mixer.playback.pullBlock(monL, monR);
  }
  const perf = mixer.getSnapshot().performance;
  console.log('PHASE3_PERF_BENCH', JSON.stringify(perf));
  assert.equal(perf.bufferUnderruns, 0, 'must have zero underruns during continuous steady-state mixing');
  assert.equal(perf.bufferOverruns, 0, 'must have zero overruns during continuous steady-state mixing');
  assert.ok(perf.cpuLoadPercent < 50, `DSP load should stay well under real-time budget, got ${perf.cpuLoadPercent}%`);
});

test('AudioOutputManager encodes real PCM -> AAC M4A via FFmpeg and verifies 48 kHz stereo metadata', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-audio-out-'));
  const pcmPath = path.join(tmpDir, 'mix.s16le');
  const m4aPath = path.join(tmpDir, 'mix.m4a');
  const mixer = new AudioMixer({ sampleRate: 48000, bufferSize: 1024 });

  try {
    const ch = mixer.addChannel({ name: 'Synth Test', inputType: 'media-audio', backend: 'synthetic', busSends: ['media'] });
    const l = new Float32Array(1024);
    const r = new Float32Array(1024);
    const chunks: Buffer[] = [];
    for (let b = 0; b < 47; b++) {
      fillSine(l, 440, 0.35, b * 0.2);
      fillSine(r, 554.37, 0.35, b * 0.2);
      mixer.capture.pushStereoBlock(ch.id, l, r);
      const res = mixer.processBlock();
      chunks.push(mixer.outputs.encodeInterleavedS16Le(res.recordingLeft, res.recordingRight, false));
    }
    fs.writeFileSync(pcmPath, Buffer.concat(chunks));

    const profile = mixer.outputs.getRecordingProfile();
    const audioArgs = mixer.outputs.buildFfmpegAudioArgs(profile);
    const enc = await runFfmpegJob(
      process.env['FFMPEG_PATH'] || 'ffmpeg',
      ['-y', '-hide_banner', '-loglevel', 'error', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', pcmPath, ...audioArgs, m4aPath],
      20_000
    );
    assert.equal(enc.ok, true, `AAC encode failed: ${enc.stderr}`);
    assert.ok(fs.statSync(m4aPath).size > 2000);

    const probeOut = execFileSync(
      process.env['FFPROBE_PATH'] || 'ffprobe',
      ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,sample_rate,channels', '-of', 'json', m4aPath],
      { encoding: 'utf8', timeout: 10_000 }
    );
    const info = JSON.parse(probeOut);
    assert.equal(info.streams[0].codec_name, 'aac');
    assert.equal(Number(info.streams[0].sample_rate), 48000);
    assert.equal(Number(info.streams[0].channels), 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
