import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildObsRecordingFfmpegArgs,
  selectRecordingEncoder,
  shouldStreamCopyRecording,
} from './recordingEncoder.ts';

test('libx264 CRF uses OBS High Profile, CABAC, BT.709, adaptive scenecut, and omits invalid -b:v 0', () => {
  const args = buildObsRecordingFfmpegArgs({
    inputPath: '/tmp/in.webm',
    outputPath: '/tmp/out.mkv',
    format: 'mkv',
    presetMode: 'intelligent-quality',
    encoderName: 'libx264',
    rateControl: 'crf',
    bitrateKbps: 5000,
    qualityLevel: 18,
    targetUsage: 'tu4',
    profile: 'high',
    keyframeSeconds: 2,
    latency: 'normal',
    bFrames: 3,
    audioTrack: 1,
    audioBitrateKbps: 192,
    width: 1280,
    height: 720,
    fps: 30,
  });

  assert.equal(args.includes('-crf'), true);
  assert.equal(args[args.indexOf('-crf') + 1], '18');
  assert.equal(args.includes('-b:v'), false);
  assert.equal(args.includes('-sc_threshold'), false);
  assert.equal(args.includes('-coder'), true);
  assert.equal(args[args.indexOf('-colorspace') + 1], 'bt709');
  assert.equal(args[args.indexOf('-preset') + 1], 'faster');
  const params = args[args.indexOf('-x264-params') + 1];
  assert.match(params, /scenecut=40/);
  assert.match(params, /aq-mode=2/);
  assert.match(params, /deblock=-1,-1/);
});

test('libx264 automatic-performance lowers lookahead and refs for low CPU systems', () => {
  const args = buildObsRecordingFfmpegArgs({
    inputPath: '/tmp/in.webm',
    outputPath: '/tmp/out.mp4',
    format: 'mp4',
    presetMode: 'automatic-performance',
    encoderName: 'libx264',
    rateControl: 'crf',
    bitrateKbps: 5000,
    qualityLevel: 20,
    targetUsage: 'tu4',
    profile: 'high',
    keyframeSeconds: 2,
    latency: 'normal',
    bFrames: 3,
    audioTrack: 1,
    audioBitrateKbps: 192,
    width: 1280,
    height: 720,
    fps: 30,
    maxBitrateKbps: 6000,
  });

  assert.equal(args[args.indexOf('-preset') + 1], 'veryfast');
  const params = args[args.indexOf('-x264-params') + 1];
  assert.match(params, /ref=1/);
  assert.match(params, /rc-lookahead=10/);
  assert.equal(args[args.indexOf('-maxrate') + 1], '6000k');
  assert.equal(args[args.indexOf('-movflags') + 1], '+faststart');
});

test('h264_qsv uses accurate target-usage ordering and ICQ without invalid -rc icq flag', () => {
  const best = buildObsRecordingFfmpegArgs({
    inputPath: '/tmp/in.webm',
    outputPath: '/tmp/out.mkv',
    format: 'mkv',
    presetMode: 'intelligent-quality',
    encoderName: 'h264_qsv',
    rateControl: 'icq',
    bitrateKbps: 5000,
    qualityLevel: 20,
    targetUsage: 'tu1',
    profile: 'high',
    keyframeSeconds: 2,
    latency: 'normal',
    bFrames: 3,
    audioTrack: 1,
    audioBitrateKbps: 192,
    width: 1280,
    height: 720,
    fps: 30,
  });

  assert.equal(best[best.indexOf('-preset') + 1], 'veryslow');
  assert.equal(best.includes('-rc'), false);
  assert.equal(best[best.indexOf('-global_quality') + 1], '20');
  assert.equal(best[best.indexOf('-look_ahead') + 1], '1');
  assert.equal(best[best.indexOf('-extbrc') + 1], '1');

  const fast = buildObsRecordingFfmpegArgs({
    inputPath: '/tmp/in.webm',
    outputPath: '/tmp/out.mkv',
    format: 'mkv',
    presetMode: 'automatic-performance',
    encoderName: 'h264_qsv',
    rateControl: 'icq',
    bitrateKbps: 5000,
    qualityLevel: 22,
    targetUsage: 'tu7',
    profile: 'high',
    keyframeSeconds: 2,
    latency: 'low',
    bFrames: 3,
    audioTrack: 1,
    audioBitrateKbps: 192,
    width: 1280,
    height: 720,
    fps: 30,
  });
  assert.equal(fast[fast.indexOf('-preset') + 1], 'veryfast');
  assert.equal(fast[fast.indexOf('-look_ahead') + 1], '0');
});

test('h264_nvenc uses constqp and hq tuning with AQ for quality recordings', () => {
  const args = buildObsRecordingFfmpegArgs({
    inputPath: '/tmp/in.webm',
    outputPath: '/tmp/out.mkv',
    format: 'mkv',
    presetMode: 'intelligent-quality',
    encoderName: 'h264_nvenc',
    rateControl: 'cqp',
    bitrateKbps: 5000,
    qualityLevel: 19,
    targetUsage: 'tu4',
    profile: 'high',
    keyframeSeconds: 2,
    latency: 'normal',
    bFrames: 3,
    audioTrack: 1,
    audioBitrateKbps: 192,
    width: 1920,
    height: 1080,
    fps: 30,
  });

  assert.equal(args[args.indexOf('-preset') + 1], 'p5');
  assert.equal(args[args.indexOf('-tune') + 1], 'hq');
  assert.equal(args[args.indexOf('-rc') + 1], 'constqp');
  assert.equal(args[args.indexOf('-qp') + 1], '19');
  assert.equal(args[args.indexOf('-spatial-aq') + 1], '1');
  assert.equal(args[args.indexOf('-temporal-aq') + 1], '1');
});

test('h264_amf uses per-frame CQP quantizers instead of invalid -qp flag', () => {
  const args = buildObsRecordingFfmpegArgs({
    inputPath: '/tmp/in.webm',
    outputPath: '/tmp/out.mkv',
    format: 'mkv',
    presetMode: 'intelligent-quality',
    encoderName: 'h264_amf',
    rateControl: 'cqp',
    bitrateKbps: 5000,
    qualityLevel: 20,
    targetUsage: 'tu4',
    profile: 'high',
    keyframeSeconds: 2,
    latency: 'normal',
    bFrames: 3,
    audioTrack: 1,
    audioBitrateKbps: 192,
    width: 1280,
    height: 720,
    fps: 30,
  });

  assert.equal(args.includes('-qp'), false);
  assert.equal(args[args.indexOf('-rc') + 1], 'cqp');
  assert.equal(args[args.indexOf('-qp_i') + 1], '20');
  assert.equal(args[args.indexOf('-qp_p') + 1], '20');
  assert.equal(args[args.indexOf('-qp_b') + 1], '22');
});

test('shouldStreamCopyRecording does not bypass OBS encoding for WebM -> MKV/MP4', () => {
  assert.equal(
    shouldStreamCopyRecording({
      targetFormat: 'mkv',
      sourceContentType: 'video/webm;codecs=vp9,opus',
      remuxOnly: false,
    }),
    false
  );
  assert.equal(
    shouldStreamCopyRecording({
      targetFormat: 'mp4',
      sourceContentType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      remuxOnly: false,
    }),
    false
  );
  assert.equal(
    shouldStreamCopyRecording({
      targetFormat: 'mkv',
      sourceContentType: 'video/webm;codecs=vp9,opus',
      remuxOnly: true,
    }),
    true
  );
});

test('selectRecordingEncoder prefers NVENC > QSV > AMF > libx264 in auto mode', () => {
  assert.equal(
    selectRecordingEncoder('auto', { software: true, nvenc: true, qsv: true, amf: false }),
    'h264_nvenc'
  );
  assert.equal(
    selectRecordingEncoder('auto', { software: true, nvenc: false, qsv: true, amf: true }),
    'h264_qsv'
  );
  assert.equal(
    selectRecordingEncoder('qsv', { software: true, nvenc: false, qsv: false, amf: false }),
    'libx264'
  );
});
