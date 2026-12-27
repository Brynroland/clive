import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  MediaEngine,
  VideoCompositor,
  VideoFramePipeline,
  classifyCaptureError,
  parseAvfoundationDevicesOutput,
  parseDshowDevicesOutput,
  parseDshowModesOutput,
} from './index.ts';

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test('DeviceManager parsers accurately extract Windows DirectShow devices and modes', () => {
  const dshowStderr = `
[dshow @ 000001] DirectShow video devices (some may be both video and audio devices)
[dshow @ 000001]  "Cam Link 4K"
[dshow @ 000001]     Alternative name "@device_pnp_\\\\?\\usb#vid_0fd9"
[dshow @ 000001]  "Integrated Webcam" (video)
[dshow @ 000001] DirectShow audio devices
[dshow @ 000001]  "Focusrite Scarlett 2i2 USB"
[dshow @ 000001]     Alternative name "@device_cm_audio"
`;
  const devices = parseDshowDevicesOutput(dshowStderr);
  assert.equal(devices.length, 3);
  assert.equal(devices[0].name, 'Cam Link 4K');
  assert.equal(devices[0].type, 'hdmi-capture');
  assert.equal(devices[0].backend, 'dshow');
  assert.equal(devices[1].type, 'webcam');
  assert.equal(devices[2].kind, 'audio-input');
  assert.equal(devices[2].type, 'audio-interface');

  const modesStderr = `
[dshow @ 000001]   pixel_format=yuyv422  min s=1920x1080 fps=30 max s=1920x1080 fps=60
[dshow @ 000001]   vcodec=mjpeg  min s=1280x720 fps=15 max s=1280x720 fps=30
`;
  const modes = parseDshowModesOutput(modesStderr);
  assert.equal(modes.length, 2);
  assert.deepEqual(modes[0], { width: 1920, height: 1080, fps: 60, pixelFormat: 'yuyv422' });
  assert.deepEqual(modes[1], { width: 1280, height: 720, fps: 30, pixelFormat: 'mjpeg' });
});

test('DeviceManager parses macOS AVFoundation output accurately', () => {
  const avfStderr = `
[AVFoundation indev @ 0x1] AVFoundation video devices:
[AVFoundation indev @ 0x1] [0] FaceTime HD Camera
[AVFoundation indev @ 0x1] AVFoundation audio devices:
[AVFoundation indev @ 0x1] [0] Built-in Microphone
`;
  const devices = parseAvfoundationDevicesOutput(avfStderr);
  assert.equal(devices.length, 2);
  assert.equal(devices[0].kind, 'video');
  assert.equal(devices[0].backend, 'avfoundation');
  assert.equal(devices[1].kind, 'audio-input');
});

test('classifyCaptureError distinguishes busy, permission, disconnected, and mode errors', () => {
  assert.equal(classifyCaptureError('Device or resource busy').code, 'CAPTURE_DEVICE_BUSY');
  assert.equal(classifyCaptureError('Permission denied').code, 'CAPTURE_PERMISSION_DENIED');
  assert.equal(classifyCaptureError('No such file or directory').code, 'CAPTURE_DEVICE_NOT_FOUND');
  assert.equal(classifyCaptureError('Invalid argument').code, 'CAPTURE_UNSUPPORTED_MODE');
});

test('VideoFramePipeline enforces monotonic timestamps and drop-oldest backpressure', () => {
  const pipeline = new VideoFramePipeline({ capacityFrames: 3, maxMemoryBytes: 1024 * 1024, targetFps: 30 });
  const payload = new Uint8Array(64);

  const f1 = pipeline.acquireAndPush({ sourceId: 'cam-1', width: 1280, height: 720, pixelFormat: 'yuv420p', ptsMs: 1000, data: payload });
  const f2 = pipeline.acquireAndPush({ sourceId: 'cam-1', width: 1280, height: 720, pixelFormat: 'yuv420p', ptsMs: 900, data: payload });
  assert.ok(f2.ptsMs > f1.ptsMs, 'PTS must stay strictly monotonic even when incoming clock jumps back');

  pipeline.acquireAndPush({ sourceId: 'cam-1', width: 1280, height: 720, pixelFormat: 'yuv420p', ptsMs: 1033, data: payload });
  pipeline.acquireAndPush({ sourceId: 'cam-1', width: 1280, height: 720, pixelFormat: 'yuv420p', ptsMs: 1066, data: payload });

  const stats = pipeline.getStats();
  assert.equal(stats.bufferedFrames, 3);
  assert.equal(stats.totalDropped, 1);
  assert.equal(stats.backpressureActive, true);
  assert.ok(pipeline.popOldest());
});

test('VideoCompositor maintains aspect ratio, applies crop/layering/opacity, and blends fade transitions', () => {
  const compositor = new VideoCompositor();
  const cfg = compositor.getConfig();
  assert.equal(cfg.canvasWidth, 1920);
  assert.equal(cfg.canvasHeight, 1080);
  assert.equal(cfg.fps, 30);

  const rect = compositor.resolveLayerRect(
    {
      id: 'layer-1',
      sourceId: 'cam-1',
      label: 'Cam 1',
      visible: true,
      locked: false,
      zIndex: 1,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      fitMode: 'contain',
      opacity: 0.8,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    1080,
    1080
  );
  // Square source inside 1920x1080 contain-fit must center horizontally with width 1080.
  assert.equal(rect.dstWidth, 1080);
  assert.equal(rect.dstHeight, 1080);
  assert.equal(rect.dstX, 420);
  assert.equal(rect.opacity, 0.8);

  const plan = compositor.composeFrame({
    programScene: {
      id: 's1',
      name: 'Cam 1',
      updatedAt: '',
      layers: [
        {
          id: 'l1',
          sourceId: 'cam-1',
          label: 'Cam 1',
          visible: true,
          locked: false,
          zIndex: 0,
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          fitMode: 'cover',
          opacity: 1,
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
        },
      ],
    },
    incomingScene: {
      id: 's2',
      name: 'Cam 2',
      updatedAt: '',
      layers: [
        {
          id: 'l2',
          sourceId: 'cam-2',
          label: 'Cam 2',
          visible: true,
          locked: false,
          zIndex: 0,
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          fitMode: 'cover',
          opacity: 1,
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
        },
      ],
    },
    transitionType: 'fade',
    transitionProgress: 0.5,
  });
  assert.equal(plan.transitionBlend.active, true);
  assert.equal(plan.layers.length, 2);
  assert.equal(plan.layers[0].opacity, 0.5);
  assert.equal(plan.layers[1].opacity, 0.5);
});

test('MediaEngine integration: real encoder detection, cut/fade without restarting capture, real H.264/AAC MKV recording & clean shutdown', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-engine-test-'));
  const sampleInput = path.join(tmpDir, 'sample_input.mkv');

  const engine = new MediaEngine({
    ffmpegBin: process.env['FFMPEG_PATH'] || 'ffmpeg',
    ffprobeBin: process.env['FFPROBE_PATH'] || 'ffprobe',
    recordingsDir: tmpDir,
  });

  try {
    const status = await engine.init();
    assert.equal(status.initialized, true);
    assert.equal(status.encoders.ffmpegAvailable, true);
    assert.equal(status.encoders.software, true);

    // Connect synthetic test-pattern capture (explicit test backend only) and verify live frames enter pipeline.
    await engine.inputs.connectInput({
      id: 'test-cam-1',
      label: 'Test Cam 1',
      kind: 'video',
      deviceId: 'test-1',
      deviceName: 'test-1',
      backend: 'test-pattern',
      width: 320,
      height: 180,
      fps: 30,
    });
    await new Promise((r) => setTimeout(r, 400));
    const camPidsBefore = engine.videoCapture.getActivePids();
    assert.equal(camPidsBefore.length, 1);

    // Perform CUT and FADE transitions; confirm capture PID is NOT restarted!
    engine.cutPreviewToProgram();
    engine.transitionPreviewToProgram('fade', 120);
    await new Promise((r) => setTimeout(r, 180));
    const camPidsAfter = engine.videoCapture.getActivePids();
    assert.deepEqual(camPidsAfter, camPidsBefore, 'Transitions must not restart active capture processes');

    // Generate a 2-second 1080p audio+video source clip for real RecordingManager verification.
    const { runFfmpegJob } = await import('../mediaEngine.ts');
    const gen = await runFfmpegJob(
      process.env['FFMPEG_PATH'] || 'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=1280x720:rate=30:duration=2',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=2',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-c:a',
        'aac',
        sampleInput,
      ],
      30_000
    );
    assert.equal(gen.ok, true, `Sample clip generation failed: ${gen.stderr}`);

    // Record real H.264/AAC MKV through RecordingManager and verify clean exit + FFprobe metadata.
    const recStart = await engine.recording.startRecording({
      outputDir: tmpDir,
      filePrefix: 'phase1-test',
      format: 'mkv',
      encoder: 'x264',
      width: 1280,
      height: 720,
      fps: 30,
      audioBitrateKbps: 160,
      inputPath: sampleInput,
    });
    assert.equal(recStart.state, 'recording');
    const recPid = recStart.pid;
    assert.ok(recPid && recPid > 0);

    const completion = await engine.recording.waitForCompletion();
    assert.equal(completion.ok, true);
    assert.equal(completion.verification?.ok, true);
    assert.equal(completion.verification?.video.codec, 'h264');
    assert.equal(completion.verification?.audio.codec, 'aac');
    assert.equal(completion.verification?.audio.sampleRate, 48000);
    assert.equal(isPidAlive(recPid), false, 'Recording FFmpeg process must exit completely');

    // Verify PerformanceMonitor samples real values.
    const perf = engine.performance.sample();
    assert.ok(perf.cpuCores >= 1);
    assert.ok(perf.ramTotalBytes > 0);
    assert.equal(perf.recordingStatus, 'stopped');

    await engine.shutdown();
    assert.equal(engine.getActiveChildProcessCount(), 0, 'Shutdown must leave zero child processes');
    assert.equal(isPidAlive(camPidsBefore[0]), false, 'Capture FFmpeg PID must be cleaned up on shutdown');
  } finally {
    await engine.shutdown();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
