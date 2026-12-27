import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  GraphicsManager,
  ChromaKeyManager,
  LumaKeyManager,
  BrowserSourceManager,
} from './index.ts';
import { OutputPipeline } from '../encoding/OutputPipeline.ts';

const execFileAsync = promisify(execFile);

test('Phase 6: Transparent PNG asset registration + real FFmpeg alpha overlay composite', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-gfx-'));
  try {
    const pngPath = path.join(tmpDir, 'alpha_badge.png');
    const bgPath = path.join(tmpDir, 'base_frame.mp4');
    const outPath = path.join(tmpDir, 'composited.mp4');

    // Generate real RGBA PNG with half-transparent green box using FFmpeg
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=0x00ff0080:s=160x80:d=1',
      '-frames:v', '1', '-pix_fmt', 'rgba',
      pngPath,
    ]);

    // Generate real 1s 640x360 background test video
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=1',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      bgPath,
    ]);

    const gfx = new GraphicsManager({ baseDir: tmpDir });
    const asset = await gfx.assets.registerAsset({ name: 'Alpha Badge', filePath: pngPath });
    assert.equal(asset.hasAlpha, true, 'PNG alpha channel should be detected by ffprobe');
    assert.equal(asset.width, 160);
    assert.equal(asset.height, 80);

    // Composite real overlay onto real video using GraphicsCompositor filter
    const filter = gfx.compositor.buildFfmpegOverlayFilter({ x: 0.1, y: 0.1, opacity: 0.9 });
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', bgPath,
      '-i', pngPath,
      '-filter_complex', filter,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      outPath,
    ]);

    const stat = fs.statSync(outPath);
    assert.ok(stat.size > 1024, 'Composited output MP4 must be non-empty');

    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,width,height', '-of', 'json',
      outPath,
    ]);
    const info = JSON.parse(stdout);
    assert.equal(info.streams[0].codec_name, 'h264');
    assert.equal(info.streams[0].width, 640);
    assert.equal(info.streams[0].height, 360);
    gfx.dispose();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 6: ChromaKeyManager real RGBA pixel keying + spill suppression + FFmpeg filter', async () => {
  const ck = new ChromaKeyManager();
  const cfg = ck.upsert({
    targetId: 'cam_1',
    enabled: true,
    keyColor: '#00ff00',
    similarity: 0.35,
    smoothness: 0.12,
    spillSuppression: 0.6,
  });

  // 3 pixels: [pure green, skin tone, greenish edge]
  const src = new Uint8ClampedArray([
    0, 255, 0, 255,
    210, 160, 120, 255,
    120, 195, 115, 255,
  ]);
  const res = ck.processRgbaFrame(src, 3, 1, cfg);
  assert.equal(res.output[3], 0, 'Pure green background pixel must be keyed to alpha=0');
  assert.equal(res.output[7], 255, 'Skin-tone foreground pixel must remain opaque');
  assert.ok(res.output[9] < 195, 'Spill suppression must reduce excess green channel');
  assert.ok(res.stats.keyedOutPixels >= 1);

  // Verify real FFmpeg chromakey filter runs cleanly on synthetic green screen video
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-ck-'));
  try {
    const outPng = path.join(tmpDir, 'keyed.png');
    const filter = ck.buildFfmpegFilter(cfg);
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=0x00ff00:s=64x64:d=0.5',
      '-vf', `format=rgba,${filter}`,
      '-frames:v', '1',
      outPng,
    ]);
    assert.ok(fs.statSync(outPng).size > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 6: LumaKeyManager real RGBA Rec.709 pixel keying + invert + FFmpeg filter', async () => {
  const lk = new LumaKeyManager();
  const cfg = lk.upsert({
    targetId: 'cam_1',
    enabled: true,
    threshold: 0.4,
    softness: 0.1,
    contrast: 1,
    transparency: 1,
    invert: false,
  });

  // 2 pixels: [near-black, bright white]
  const src = new Uint8ClampedArray([
    10, 10, 10, 255,
    245, 245, 245, 255,
  ]);
  const res = lk.processRgbaFrame(src, 2, 1, cfg);
  assert.equal(res.output[3], 0, 'Dark pixel should be keyed out');
  assert.equal(res.output[7], 255, 'Bright pixel should remain opaque');

  const invCfg = { ...cfg, invert: true };
  const invRes = lk.processRgbaFrame(src, 2, 1, invCfg);
  assert.equal(invRes.output[3], 255, 'Invert should keep dark pixel');
  assert.equal(invRes.output[7], 0, 'Invert should key out bright pixel');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-lk-'));
  try {
    const outPng = path.join(tmpDir, 'luma.png');
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=0x101010:s=64x64:d=0.5',
      '-vf', `format=rgba,${lk.buildFfmpegFilter(cfg)}`,
      '-frames:v', '1',
      outPng,
    ]);
    assert.ok(fs.statSync(outPng).size > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 6: Strict Preview vs Program isolation, lower-third trigger/clear, auto-hide', () => {
  const gfx = new GraphicsManager();
  const lt = gfx.lowerThirds.create({
    name: 'Timed Guest',
    lines: 3,
    line1: 'JANE DOE',
    line2: 'Director',
    line3: 'Studio B',
    animation: { inType: 'slide-left', outType: 'fade', durationMs: 250, holdDurationMs: 2000 },
  });

  // Staging in Preview must NEVER touch Program
  gfx.lowerThirds.setBusActive(lt.id, 'preview', true, 1000);
  let snap = gfx.getSnapshot(1000);
  assert.ok(snap.previewComposite.layers.some((l) => l.sourceId === lt.id));
  assert.equal(snap.programComposite.layers.some((l) => l.sourceId === lt.id), false);

  // Take to Program
  gfx.lowerThirds.takeToProgram(lt.id, 1000);
  snap = gfx.getSnapshot(1500);
  assert.ok(snap.programComposite.layers.some((l) => l.sourceId === lt.id));

  // Auto-hide after holdDurationMs
  snap = gfx.getSnapshot(3100);
  assert.equal(snap.programComposite.layers.some((l) => l.sourceId === lt.id), false);
  gfx.dispose();
});

test('Phase 6: Ticker hot-updates & continuous scroll + Scoreboard decoupled template & timer', () => {
  const gfx = new GraphicsManager();
  gfx.ticker.start(1000);
  const s1 = gfx.ticker.getState(1000).scrollOffsetPx;
  gfx.ticker.addMessage('Live breaking update without restart', 'UPDATE');
  const s2 = gfx.ticker.getState(2000).scrollOffsetPx;
  assert.ok(s2 > s1, 'Ticker scroll offset must advance continuously across hot updates');

  // Scoreboard: switching template must NOT reset match score or running timer
  gfx.scoreboard.adjustScore('home', 2);
  gfx.scoreboard.adjustScore('away', 1);
  gfx.scoreboard.startTimer(5000);
  gfx.scoreboard.setTemplate('tpl_lt_breaking_red');
  const sb = gfx.scoreboard.getState(10000);
  assert.equal(sb.templateId, 'tpl_lt_breaking_red');
  assert.equal(sb.data.homeScore, 2);
  assert.equal(sb.data.awayScore, 1);
  assert.equal(sb.elapsedTimerMs, 5000);
  gfx.dispose();
});

test('Phase 6: BrowserSourceManager security — blocks unsafe schemes, SSRF, and path traversal', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-brw-'));
  try {
    const brw = new BrowserSourceManager(tmpDir);
    assert.throws(() => brw.create({ name: 'Bad JS', mode: 'url', url: 'javascript:alert(1)' }));
    assert.throws(() => brw.create({ name: 'Bad Data', mode: 'url', url: 'data:text/html,<script>x</script>' }));
    assert.throws(() => brw.create({ name: 'Bad SSRF', mode: 'url', url: 'http://169.254.169.254/latest/meta-data/' }));
    assert.throws(() => brw.create({ name: 'Bad Trav', mode: 'local-html', localFilePath: '../../etc/passwd.html' }));

    const safeLocal = path.join(tmpDir, 'overlay.html');
    fs.writeFileSync(safeLocal, '<h1>Safe Overlay</h1>', 'utf8');
    const ok = brw.create({ name: 'Valid Local', mode: 'local-html', localFilePath: safeLocal });
    assert.equal(ok.sandboxPolicy, 'allow-scripts');
    assert.equal(ok.status, 'ready');
    assert.equal(brw.dispose(ok.id), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 6: All 5 transitions + stinger alpha fallback + zero interruption to concurrent recording', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-tr-rec-'));
  try {
    const gfx = new GraphicsManager({ baseDir: tmpDir });
    for (const kind of ['cut', 'fade', 'dissolve', 'wipe'] as const) {
      const tr = gfx.transitions.start({ kind, durationMs: 400, nowMs: 1000 });
      assert.equal(tr.activeKind, kind);
    }

    // Stinger without alpha must gracefully fall back to Fade with warning notice
    const stFallback = gfx.transitions.start({ kind: 'stinger', nowMs: 2000 });
    assert.equal(stFallback.activeKind, 'fade');
    assert.ok(stFallback.fallbackNotice && stFallback.fallbackNotice.length > 0);

    // Concurrent graphics updates while Phase 4 FFmpeg recording is active
    const srcClip = path.join(tmpDir, 'src_input.mp4');
    const recFile = path.join(tmpDir, 'gfx_concurrent.mkv');
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      srcClip,
    ]);

    const pipeline = new OutputPipeline({ ffmpegBin: 'ffmpeg', ffprobeBin: 'ffprobe', recordingsDir: tmpDir });
    const started = await pipeline.startPipeline(
      {
        id: 'program-recording',
        label: 'Phase 6 Concurrent Recording',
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
    assert.ok(started.state === 'running');

    // Update lower third, ticker, scoreboard, and transition mid-recording
    gfx.lowerThirds.takeToProgram('lt_presenter_1');
    gfx.ticker.start();
    gfx.scoreboard.adjustScore('home', 1);
    gfx.transitions.start({ kind: 'dissolve', durationMs: 300 });
    gfx.clearAll('program');

    await pipeline.stopPipeline('program-recording', 10_000);
    assert.ok(fs.existsSync(recFile) && fs.statSync(recFile).size > 1024, 'Concurrent recording must finalize cleanly');
    assert.equal(pipeline.getActivePids().length, 0, 'No orphan FFmpeg PIDs may remain');
    gfx.dispose();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
