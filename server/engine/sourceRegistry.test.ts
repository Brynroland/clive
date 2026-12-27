import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  INPUT_TYPE_CATALOG,
  InputManager,
  MediaEngine,
  SceneManager,
  SourceRegistry,
  VideoCaptureManager,
  VideoFramePipeline,
  AudioCaptureManager,
} from './index.ts';

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test('INPUT_TYPE_CATALOG exposes all 19 types across video, audio, and graphics with honest availability flags', () => {
  assert.equal(INPUT_TYPE_CATALOG.length, 19);

  const byCategory = {
    video: INPUT_TYPE_CATALOG.filter((item) => item.category === 'video'),
    audio: INPUT_TYPE_CATALOG.filter((item) => item.category === 'audio'),
    graphics: INPUT_TYPE_CATALOG.filter((item) => item.category === 'graphics'),
  };
  assert.equal(byCategory.video.length, 9);
  assert.equal(byCategory.audio.length, 6);
  assert.equal(byCategory.graphics.length, 4);

  const byType = new Map(INPUT_TYPE_CATALOG.map((item) => [item.type, item]));
  assert.equal(byType.get('ndi')?.availability, 'requires-addon');
  assert.equal(byType.get('browser-source')?.availability, 'requires-addon');
  assert.equal(byType.get('browser-graphics')?.availability, 'requires-addon');
  assert.equal(byType.get('network-audio')?.availability, 'requires-addon');
  assert.equal(byType.get('screen-capture')?.availability, 'browser-only');
  assert.equal(byType.get('window-capture')?.availability, 'browser-only');
  assert.equal(byType.get('desktop-audio')?.availability, 'browser-only');
  assert.equal(byType.get('camera')?.availability, 'supported');
  assert.equal(byType.get('video-file')?.availability, 'supported');
  assert.equal(byType.get('text')?.availability, 'supported');
});

test('SourceRegistry validates inputs, clamps numeric parameters, duplicates, and reorders sources', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-src-val-'));
  const registryPath = path.join(tmpDir, 'sources.json');
  const pipeline = new VideoFramePipeline({ capacityFrames: 2, maxMemoryBytes: 1024 * 1024, targetFps: 30 });
  const videoCapture = new VideoCaptureManager({ ffmpegBin: 'ffmpeg', pipeline });
  const audioCapture = new AudioCaptureManager('ffmpeg');
  const inputManager = new InputManager({ videoCapture, audioCapture });
  const sceneManager = new SceneManager();
  const registry = new SourceRegistry({ storagePath: registryPath, inputManager, sceneManager });

  try {
    assert.throws(() => registry.create({ name: '   ', sourceType: 'camera' }), /Source name is required/);
    assert.throws(
      () =>
        registry.create({
          name: 'Bad URL',
          sourceType: 'network-video',
          media: { url: 'javascript:alert(1)' },
        }),
      /Media URL must use/
    );
    assert.throws(
      () =>
        registry.create({
          name: 'Bad File',
          sourceType: 'network-video',
          media: { url: 'file:///etc/passwd' },
        }),
      /Media URL must use/
    );

    const created = registry.create({
      name: 'Sanctuary Feed',
      sourceType: 'network-video',
      media: { url: 'rtsp://127.0.0.1:8554/stream1' },
      resolution: { width: 9999, height: 10 },
      fps: 500,
      audio: { gain: 99, sampleRate: 12000 as 48000, channels: 8 as 2 },
      transform: { opacity: 4, rotation: 999, crop: { top: 0.99, right: -1, bottom: 0.2, left: 0 } },
    });

    assert.equal(created.resolution.width, 3840);
    assert.equal(created.resolution.height, 90);
    assert.equal(created.fps, 120);
    assert.equal(created.audio.gain, 2);
    assert.equal(created.audio.sampleRate, 48000);
    assert.equal(created.audio.channels, 2);
    assert.equal(created.transform.opacity, 1);
    assert.equal(created.transform.rotation, 360);
    assert.equal(created.transform.crop.top, 0.9);
    assert.equal(created.transform.crop.right, 0);

    assert.throws(
      () => registry.update(created.id, { media: { url: 'javascript:void(0)' } }),
      /Media URL must use/
    );
    assert.throws(() => registry.update(created.id, { name: '  ' }), /cannot be empty/);

    const copy = registry.duplicate(created.id);
    assert.notEqual(copy.id, created.id);
    assert.equal(copy.name, 'Sanctuary Feed (Copy)');
    assert.equal(copy.order, 1);

    const reordered = registry.reorder([copy.id, created.id]);
    assert.deepEqual(
      reordered.map((s) => s.id),
      [copy.id, created.id]
    );
    assert.equal(reordered[0].order, 0);
    assert.equal(reordered[1].order, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SourceRegistry persists atomically and restores idle connection state on reload (lazy init)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-src-persist-'));
  const registryPath = path.join(tmpDir, 'nested', '.brynetic-sources.json');
  const pipeline = new VideoFramePipeline({ capacityFrames: 2, maxMemoryBytes: 1024 * 1024, targetFps: 30 });
  const videoCapture = new VideoCaptureManager({ ffmpegBin: 'ffmpeg', pipeline });
  const audioCapture = new AudioCaptureManager('ffmpeg');
  const inputManager = new InputManager({ videoCapture, audioCapture });
  const sceneManager = new SceneManager();

  try {
    const r1 = new SourceRegistry({ storagePath: registryPath, inputManager, sceneManager });
    const cam = r1.create({
      name: 'Pulpit Cam',
      sourceType: 'camera',
      deviceId: 'virtual-cam-1',
      backend: 'test-pattern',
      resolution: { width: 1280, height: 720 },
      fps: 30,
    });
    const text = r1.create({
      name: 'Sermon Title',
      sourceType: 'text',
      media: { textContent: 'Grace Upon Grace', fontSize: 48, textColor: '#ffffff' },
    });

    assert.equal(fs.existsSync(registryPath), true);
    const onDisk = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    assert.equal(Array.isArray(onDisk), true);
    assert.equal(onDisk.length, 2);

    // Simulate a live status persisted on disk before crash/restart.
    onDisk[0].connectionStatus = 'live';
    onDisk[0].lastError = 'stale error';
    fs.writeFileSync(registryPath, JSON.stringify(onDisk, null, 2), 'utf8');

    const r2 = new SourceRegistry({ storagePath: registryPath, inputManager, sceneManager });
    const restored = r2.list();
    assert.equal(restored.length, 2);
    assert.equal(restored[0].id, cam.id);
    assert.equal(restored[0].connectionStatus, 'idle', 'Must never auto-open hardware devices on restart');
    assert.equal(restored[0].lastError, null);
    assert.equal(restored[1].id, text.id);
    assert.equal(restored[1].media.textContent, 'Grace Upon Grace');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('MediaEngine SourceRegistry shares one capture session across sources, supports independent scene reuse, reconnects, and cleans up on remove', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-src-shared-'));
  const registryPath = path.join(tmpDir, '.brynetic-sources.json');
  const engine = new MediaEngine({
    ffmpegBin: process.env['FFMPEG_PATH'] || 'ffmpeg',
    ffprobeBin: process.env['FFPROBE_PATH'] || 'ffprobe',
    recordingsDir: tmpDir,
    registryPath,
  });

  try {
    const camA = engine.sources.create({
      name: 'Cam A Wide',
      sourceType: 'camera',
      deviceId: 'shared-test-dev',
      deviceName: 'Synthetic Test Device',
      backend: 'test-pattern',
      resolution: { width: 320, height: 180 },
      fps: 30,
    });
    const camB = engine.sources.create({
      name: 'Cam B Tight Crop',
      sourceType: 'camera',
      deviceId: 'shared-test-dev',
      deviceName: 'Synthetic Test Device',
      backend: 'test-pattern',
      resolution: { width: 320, height: 180 },
      fps: 30,
      transform: { crop: { top: 0.1, right: 0.1, bottom: 0.1, left: 0.1 } },
    });

    assert.ok(camA.sharedSessionKey);
    assert.equal(camA.sharedSessionKey, camB.sharedSessionKey);

    // Connect both sources referencing the same device: must open only ONE capture session/process.
    const connectingA = await engine.sources.connect(camA.id);
    assert.ok(
      connectingA.connectionStatus === 'connecting' || connectingA.connectionStatus === 'live',
      `Expected connecting or live, got ${connectingA.connectionStatus}`
    );
    assert.equal(engine.videoCapture.getActiveCount(), 1);
    assert.equal(engine.sources.getSharedSessionOwnerCount(camA.sharedSessionKey!), 1);
    const pidsBefore = engine.videoCapture.getActivePids();
    assert.equal(pidsBefore.length, 1);

    // Wait for FFmpeg to deliver the first real frame and transition camA to 'live'.
    const deadline = Date.now() + 3000;
    while (engine.sources.get(camA.id)?.connectionStatus !== 'live' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(engine.sources.get(camA.id)?.connectionStatus, 'live', 'camA should transition to live after first frame');

    const liveB = await engine.sources.connect(camB.id);
    assert.equal(liveB.connectionStatus, 'live');
    assert.equal(engine.videoCapture.getActiveCount(), 1, 'Must reuse existing capture session');
    assert.equal(engine.sources.getSharedSessionOwnerCount(camA.sharedSessionKey!), 2);
    assert.deepEqual(engine.videoCapture.getActivePids(), pidsBefore);

    // Scene reuse: attach camA to both default scenes with independent visibility/transform overrides.
    engine.sources.attachToScene(camA.id, 'scene-program', {
      visible: true,
      transform: { x: 0, y: 0, width: 1, height: 1 },
    });
    const attached = engine.sources.attachToScene(camA.id, 'scene-preview', {
      visible: false,
      transform: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    });
    assert.deepEqual(attached.sceneIds.sort(), ['scene-preview', 'scene-program']);
    const progLayer = engine.scenes.getScene('scene-program')?.layers.find((l) => l.sourceId === camA.id);
    const prevLayer = engine.scenes.getScene('scene-preview')?.layers.find((l) => l.sourceId === camA.id);
    assert.equal(progLayer?.visible, true);
    assert.equal(progLayer?.width, 1);
    assert.equal(prevLayer?.visible, false);
    assert.equal(prevLayer?.width, 0.5);

    // Disconnect first owner: underlying capture session MUST stay alive for camB.
    const discA = await engine.sources.disconnect(camA.id);
    assert.equal(discA.connectionStatus, 'disconnected');
    assert.equal(engine.videoCapture.getActiveCount(), 1);
    assert.equal(engine.sources.getSharedSessionOwnerCount(camA.sharedSessionKey!), 1);
    assert.equal(isPidAlive(pidsBefore[0]), true);

    // Reconnect camA: preserves configuration and re-joins the active session without spawning another PID.
    const reconA = await engine.sources.reconnect(camA.id);
    assert.equal(reconA.connectionStatus, 'live');
    assert.equal(reconA.name, 'Cam A Wide');
    assert.equal(engine.videoCapture.getActiveCount(), 1);
    assert.equal(engine.sources.getSharedSessionOwnerCount(camA.sharedSessionKey!), 2);

    // Remove camA: detaches from both scenes, preserves camB's live session.
    const removedA = await engine.sources.remove(camA.id);
    assert.equal(removedA, true);
    assert.equal(engine.scenes.getScene('scene-program')?.layers.find((l) => l.sourceId === camA.id), undefined);
    assert.equal(engine.scenes.getScene('scene-preview')?.layers.find((l) => l.sourceId === camA.id), undefined);
    assert.equal(engine.videoCapture.getActiveCount(), 1);
    assert.equal(engine.sources.getSharedSessionOwnerCount(camA.sharedSessionKey!), 1);

    // Remove last owner (camB): capture session exits cleanly with zero orphaned processes.
    const removedB = await engine.sources.remove(camB.id);
    assert.equal(removedB, true);
    assert.equal(engine.videoCapture.getActiveCount(), 0);
    assert.equal(engine.sources.getSharedSessionOwnerCount(camA.sharedSessionKey!), 0);
    assert.equal(engine.getActiveChildProcessCount(), 0);
    assert.equal(isPidAlive(pidsBefore[0]), false);
  } finally {
    await engine.shutdown();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
