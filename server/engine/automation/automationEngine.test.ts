import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { MediaEngine } from '../MediaEngine.ts';
import { AutoCameraSwitcher, measurePcmBuffer, RemoteControlAuth } from './index.ts';
import { OutputPipeline } from '../encoding/OutputPipeline.ts';

const execFileAsync = promisify(execFile);

function makeSinePcm(amplitude: number, samples = 1024): Float32Array {
  const buf = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    buf[i] = amplitude * Math.sin((2 * Math.PI * 440 * i) / 48000);
  }
  return buf;
}

test('Phase 7: Scene collection persistence, reload, import/export, Preview/Program independence & prototype guard', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-p7-scn-'));
  const regPath = path.join(tmpDir, 'registry.json');
  try {
    const e1 = new MediaEngine({ recordingsDir: tmpDir, registryPath: regPath });
    const created = e1.sceneState.collections.createScene({ name: 'Stage Left Cam', group: 'Bonus', cameraRole: 'cam3' });
    const dup = e1.sceneState.collections.duplicateScene(created.id);
    assert.ok(dup.name.includes('(Copy)'));

    // Preview selection must NOT mutate Program when autoTakeOnSelect=false
    const beforePgm = e1.sceneState.program.getSceneId();
    const sel = e1.sceneState.selectScene(created.id);
    assert.equal(sel.tookLive, false);
    assert.equal(e1.sceneState.program.getSceneId(), beforePgm);

    // Export + prototype pollution rejection
    const exported = e1.sceneState.collections.exportCollection();
    const badJson = JSON.parse('{"name":"Evil","scenes":[],"__proto__":{"polluted":true}}');
    assert.throws(() => e1.sceneState.collections.importCollection(badJson));

    // Persist and reload into fresh MediaEngine instance
    assert.equal(e1.automation.persist(), true);
    await e1.shutdown();

    const e2 = new MediaEngine({ recordingsDir: tmpDir, registryPath: regPath });
    assert.ok(e2.sceneState.collections.getScene(created.id), 'Created scene must reload after restart');
    assert.ok(exported.scenes.length >= 6);
    await e2.shutdown();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 7: Audio-triggered switching with real PCM buffers, noise rejection, hysteresis, cooldown, hold & manual override', () => {
  const switches: Array<{ sceneId: string; at: number }> = [];
  let fakeNow = 10_000;
  const switcher = new AutoCameraSwitcher({
    initialConfig: {
      enabled: true,
      activationDelayMs: 300,
      holdTimeMs: 2000,
      minSceneDurationMs: 1500,
      cooldownMs: 1200,
      fallbackSceneId: 'scn_wide',
      transitionType: 'cut',
      transitionDurationMs: 200,
    },
    onSwitchScene: (sceneId) => switches.push({ sceneId, at: fakeNow }),
  });

  // Noise floor (-60 dBFS) must NEVER switch
  const quiet = makeSinePcm(0.001);
  assert.ok(measurePcmBuffer(quiet).rmsDb < -50);
  switcher.processMicSamples('mic-presenter', quiet, fakeNow);
  fakeNow += 500;
  switcher.processMicSamples('mic-presenter', quiet, fakeNow);
  assert.equal(switches.filter((s) => s.sceneId === 'scn_cam1').length, 0);

  // Loud presenter speech (-12 dBFS) across activation delay -> switches to cam1
  const loud = makeSinePcm(0.3);
  switcher.processMicSamples('mic-presenter', loud, fakeNow);
  fakeNow += 400;
  switcher.processMicSamples('mic-presenter', loud, fakeNow);
  assert.equal(switcher.getStatus().activeSceneId, 'scn_cam1');

  // Presenter stops speaking, Guest mic attempts switch immediately inside cooldown/minDuration -> suppressed!
  switcher.processMicSamples('mic-presenter', quiet, fakeNow);
  switcher.processMicSamples('mic-guest', loud, fakeNow);
  fakeNow += 400;
  switcher.processMicSamples('mic-guest', loud, fakeNow);
  assert.equal(switcher.getStatus().activeSceneId, 'scn_cam1');
  assert.ok(switcher.getStatus().suppressedSwitches >= 1);

  // Silence drops; manual override MUST always win immediately
  switcher.applyManualOverride('scn_closeup', fakeNow + 5000);
  assert.equal(switcher.getStatus().manualOverrideActive, true);
  switcher.processMicSamples('mic-presenter', loud, fakeNow + 6000);
  switcher.processMicSamples('mic-presenter', loud, fakeNow + 7000);
  assert.equal(switcher.getStatus().activeSceneId, 'scn_closeup');
});

test('Phase 7: Schedules (safe missed recovery on restart), rules, video completion dedupe & source-disconnect fallback', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-p7-auto-'));
  const regPath = path.join(tmpDir, 'reg.json');
  try {
    const engine = new MediaEngine({ recordingsDir: tmpDir, registryPath: regPath });

    // Missed one-time schedule must be marked 'missed' safely on restart (never auto-start stream)
    const missedSch = engine.automation.schedules.create({
      name: 'Past Broadcast',
      mode: 'one-time',
      startTime: '00:01',
      dateIso: '2020-01-01',
      sceneId: 'scn_standby',
      autoStream: true,
    });
    const reconciled = engine.automation.schedules.reconcileMissedOnStartup(Date.now());
    assert.ok(reconciled.some((s) => s.id === missedSch.id));
    assert.equal(engine.automation.schedules.get(missedSch.id)?.status, 'missed');

    // Source disconnect fallback rule switches Program to scn_wide
    engine.sceneState.takeToProgram('scn_cam2', 'cut', 0, 'manual');
    const res = await engine.automation.triggers.emit('source-disconnected', 'cam-2', 'safety-fallback');
    assert.ok(res.executed >= 1);
    assert.equal(engine.sceneState.program.getSceneId(), 'scn_wide');

    // Deduplicated video playback completion event fires ONLY once per generation
    engine.automation.playlist.addItem({
      title: 'Intro Clip',
      kind: 'video',
      sourceId: 'vid-1',
      durationMs: 2000,
      nextSceneId: 'scn_cam1',
    });
    engine.automation.playlist.play(0);
    const gen = engine.automation.playlist.getState().playbackGeneration;
    assert.equal(engine.automation.playlist.notifyCompleted(gen).accepted, true);
    assert.equal(engine.automation.playlist.notifyCompleted(gen).accepted, false);

    await engine.shutdown();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 7: Macros multi-step execution + fail-safe abort on critical step failure', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-p7-mac-'));
  try {
    const engine = new MediaEngine({ recordingsDir: tmpDir });

    // Built-in START LIVE PROGRAM succeeds
    const okRes = await engine.automation.runMacro('mac_start_program', 'manual');
    assert.equal(okRes.status, 'succeeded');
    assert.equal(engine.sceneState.program.getSceneId(), 'scn_wide');

    // Critical failure must abort subsequent steps instead of continuing blindly
    const badMacro = engine.automation.macros.create({
      name: 'Failing Critical Macro',
      steps: [
        {
          label: 'Switch to Missing Scene',
          action: { type: 'switch-scene-program', targetId: 'scn_does_not_exist' },
          delayBeforeMs: 0,
          critical: true,
        },
        {
          label: 'Should Be Skipped',
          action: { type: 'clear-graphics', bus: 'program' },
          delayBeforeMs: 0,
          critical: false,
        },
      ],
    });
    const failRes = await engine.automation.runMacro(badMacro.id, 'manual');
    assert.equal(failRes.status, 'aborted');
    assert.equal(failRes.executedSteps[0].status, 'failed');
    assert.equal(failRes.executedSteps[1].status, 'skipped');
    await engine.shutdown();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 7: RemoteControlAuth security — SHA-256 Bearer auth, localhost default, scope enforcement & revoke', () => {
  const auth = new RemoteControlAuth();
  const { token, plaintextToken } = auth.createToken({
    label: 'Read+Scene Local',
    scopes: ['read', 'scene'],
    allowRemoteIp: false,
  });

  // Missing / wrong token denied (401)
  assert.equal(auth.authorize({ authHeader: undefined, remoteIp: '127.0.0.1', requiredScope: 'read' }).ok, false);
  assert.equal(auth.authorize({ authHeader: 'Bearer wrong_token_value_123456', remoteIp: '127.0.0.1', requiredScope: 'read' }).ok, false);

  // Remote IP blocked when allowRemoteIp=false (403)
  const remoteAttempt = auth.authorize({ authHeader: `Bearer ${plaintextToken}`, remoteIp: '10.0.0.42', requiredScope: 'read' });
  assert.equal(remoteAttempt.ok, false);
  if (!remoteAttempt.ok) assert.equal(remoteAttempt.status, 403);

  // Loopback allowed for granted scope, denied for ungranted scope
  assert.equal(auth.authorize({ authHeader: `Bearer ${plaintextToken}`, remoteIp: '127.0.0.1', requiredScope: 'scene' }).ok, true);
  const scopeDenied = auth.authorize({ authHeader: `Bearer ${plaintextToken}`, remoteIp: '127.0.0.1', requiredScope: 'recording' });
  assert.equal(scopeDenied.ok, false);
  if (!scopeDenied.ok) assert.equal(scopeDenied.status, 403);

  // Revoke blocks subsequent calls
  assert.equal(auth.revokeToken(token.id), true);
  assert.equal(auth.authorize({ authHeader: `Bearer ${plaintextToken}`, remoteIp: '127.0.0.1', requiredScope: 'read' }).ok, false);
});

test('Phase 7: Concurrent scene switches & macro run during active Phase 4 FFmpeg recording', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-p7-rec-'));
  try {
    const srcClip = path.join(tmpDir, 'src.mp4');
    const recFile = path.join(tmpDir, 'auto_rec.mkv');
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      srcClip,
    ]);

    const engine = new MediaEngine({ recordingsDir: tmpDir });
    const pipeline = new OutputPipeline({ ffmpegBin: 'ffmpeg', ffprobeBin: 'ffprobe', recordingsDir: tmpDir });
    await pipeline.startPipeline(
      {
        id: 'program-recording',
        label: 'Phase 7 Concurrent Recording',
        kind: 'recording',
        container: 'mkv',
        outputTarget: recFile,
        video: {
          codec: 'h264',
          requestedEncoder: 'auto',
          preset: 'performance',
          width: 320,
          height: 180,
          fps: 30,
          rateControl: 'cbr',
          bitrateKbps: 1200,
          qualityLevel: 23,
          keyframeIntervalSeconds: 2,
          profile: 'high',
          bFrames: 0,
          pixelFormat: 'yuv420p',
          colorSpace: 'bt709',
          colorRange: 'tv',
          lookahead: false,
          lookaheadFrames: 0,
          multipass: false,
        },
        audioTracks: [],
      },
      { inputPath: srcClip }
    );

    engine.automation.manualSwitchScene('scn_cam1', 'cut', 0);
    await engine.automation.runMacro('mac_start_program', 'manual');
    engine.automation.manualSwitchScene('scn_cam2', 'fade', 200);

    await pipeline.stopPipeline('program-recording', 10_000);
    assert.ok(fs.existsSync(recFile) && fs.statSync(recFile).size > 1024);
    assert.equal(pipeline.getActivePids().length, 0);
    await engine.shutdown();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
