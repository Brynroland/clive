import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildLosslessRemuxArgs,
  buildSafeRecoveryArgs,
  classifyFfmpegError,
  createStructuredRecordingError,
  getSystemDiagnostics,
  parseFfprobeJson,
  probeMediaFile,
  runFfmpegJob,
} from './mediaEngine.ts';
import { buildObsRecordingFfmpegArgs } from './recordingEncoder.ts';

const FFMPEG_BIN = process.env['FFMPEG_PATH'] || 'ffmpeg';
const FFPROBE_BIN = process.env['FFPROBE_PATH'] || 'ffprobe';

function hasBinary(bin: string): boolean {
  const res = spawnSync(bin, ['-version'], { stdio: 'ignore' });
  return res.status === 0;
}

test('createStructuredRecordingError populates every required field with non-empty values', () => {
  const err = createStructuredRecordingError({
    category: 'ENCODER_INIT_FAILURE',
    format: 'mkv',
    encoder: 'h264_qsv',
    resolution: '1920x1080',
    fps: 30,
    outputPath: '/tmp/test.mkv',
  });
  assert.ok(err.code.length > 0);
  assert.equal(err.category, 'ENCODER_INIT_FAILURE');
  assert.ok(err.message.length > 0);
  assert.ok(err.timestamp.length > 0);
  assert.ok(err.technicalDetail.length > 0);
  assert.ok(err.recommendedAction.length > 0);
  assert.equal(err.format, 'mkv');
  assert.equal(err.encoder, 'h264_qsv');
  assert.equal(err.fps, 30);
});

test('classifyFfmpegError accurately classifies real FFmpeg failure signatures', () => {
  assert.equal(classifyFfmpegError('No space left on device'), 'INSUFFICIENT_STORAGE');
  assert.equal(classifyFfmpegError('Permission denied opening file'), 'DISK_WRITE_FAILURE');
  assert.equal(classifyFfmpegError('Error initializing an internal MFX session'), 'ENCODER_INIT_FAILURE');
  assert.equal(classifyFfmpegError('Cannot load libcuda.so.1'), 'ENCODER_INIT_FAILURE');
  assert.equal(classifyFfmpegError('moov atom not found'), 'FINALIZATION_FAILURE');
  assert.equal(classifyFfmpegError('Could not write header for output file #0'), 'MUXER_FAILURE');
  assert.equal(classifyFfmpegError('Non-monotonous DTS in output stream'), 'TIMESTAMP_FAILURE');
});

test('parseFfprobeJson handles valid, empty, and corrupt inputs cleanly', () => {
  const valid = parseFfprobeJson(
    JSON.stringify({
      format: { format_name: 'matroska,webm', duration: '12.50', bit_rate: '5200000' },
      streams: [
        {
          codec_type: 'video',
          codec_name: 'h264',
          profile: 'High',
          width: 1920,
          height: 1080,
          avg_frame_rate: '30/1',
          pix_fmt: 'yuv420p',
          color_space: 'bt709',
          color_range: 'tv',
        },
        {
          codec_type: 'audio',
          codec_name: 'aac',
          sample_rate: '48000',
          channels: 2,
          bit_rate: '192000',
        },
      ],
    }),
    '/tmp/sermon.mkv',
    8_125_000
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.playable, true);
  assert.equal(valid.video.width, 1920);
  assert.equal(valid.video.height, 1080);
  assert.equal(valid.video.fps, 30);
  assert.equal(valid.audio.sampleRate, 48000);
  assert.equal(valid.audio.channels, 2);

  const empty = parseFfprobeJson('', '/tmp/empty.mkv', 0);
  assert.equal(empty.ok, false);
  assert.equal(empty.playable, false);
  assert.ok(empty.issues.length > 0);

  const corrupt = parseFfprobeJson('{not json', '/tmp/corrupt.mkv', 2048);
  assert.equal(corrupt.ok, false);
  assert.equal(corrupt.playable, false);
});

test('buildLosslessRemuxArgs and buildSafeRecoveryArgs use stream copy without re-encoding', () => {
  const remuxMp4 = buildLosslessRemuxArgs('/in.mkv', '/out.mp4', 'mp4');
  assert.ok(remuxMp4.includes('-c') && remuxMp4.includes('copy'));
  assert.ok(remuxMp4.includes('-movflags') && remuxMp4.includes('+faststart'));

  const remuxMkv = buildLosslessRemuxArgs('/in.mp4', '/out.mkv', 'mkv');
  assert.ok(remuxMkv.includes('copy'));
  assert.ok(!remuxMkv.includes('+faststart'));

  const recover = buildSafeRecoveryArgs('/broken.mkv', '/fixed.mkv', 'mkv');
  assert.ok(recover.includes('ignore_err'));
  assert.ok(recover.includes('+genpts+igndts'));
  assert.ok(recover.includes('copy'));
});

test('getSystemDiagnostics returns real OS CPU, RAM, and disk metrics', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-diag-'));
  try {
    const diag = getSystemDiagnostics(tmpDir);
    assert.ok(diag.cpuCores >= 1);
    assert.ok(diag.memory.totalBytes > 0);
    assert.ok(diag.memory.freeBytes >= 0);
    assert.ok(diag.memory.processRssBytes > 0);
    assert.ok(['low-performance', 'balanced', 'high-quality'].includes(diag.recommendedProfile));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test(
  'real FFmpeg + FFprobe pipeline: encode 1080p MKV, verify, lossless remux to MP4, and recover truncated MKV',
  { skip: !hasBinary(FFMPEG_BIN) || !hasBinary(FFPROBE_BIN) },
  async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brynetic-media-'));
    try {
      // Synthesize a crisp 1.5s 1080p30 video + 48kHz stereo audio source using FFmpeg
      const mkvPath = path.join(tmpDir, 'master_1080p.mkv');
      const obsArgs = buildObsRecordingFfmpegArgs({
        inputPath: 'pipe:0',
        outputPath: mkvPath,
        format: 'mkv',
        presetMode: 'intelligent-quality',
        encoderName: 'libx264',
        rateControl: 'cbr',
        bitrateKbps: 5000,
        qualityLevel: 20,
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
      // Replace the single `-i pipe:0` input with synthetic 1080p30 testsrc2 + 48kHz stereo sine audio
      const inputFlagIdx = obsArgs.indexOf('-i');
      assert.ok(inputFlagIdx >= 0, 'Expected -i flag in OBS FFmpeg args');
      const tailArgs = obsArgs.slice(inputFlagIdx + 2).map((arg) => (arg === '0:a:0?' ? '1:a:0' : arg));
      const fullArgs = [
        ...obsArgs.slice(0, inputFlagIdx),
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=1920x1080:rate=30',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000',
        '-t',
        '1.5',
        ...tailArgs,
      ];
      const encodeResult = await runFfmpegJob(FFMPEG_BIN, fullArgs, 60_000);
      assert.equal(encodeResult.ok, true, `FFmpeg encode failed: ${encodeResult.stderr}`);

      const mkvProbe = await probeMediaFile(FFPROBE_BIN, mkvPath);
      assert.equal(mkvProbe.ok, true, `MKV probe failed: ${mkvProbe.issues.join(' ')}`);
      assert.equal(mkvProbe.video.codec, 'h264');
      assert.equal(mkvProbe.video.width, 1920);
      assert.equal(mkvProbe.video.height, 1080);
      assert.equal(mkvProbe.audio.codec, 'aac');
      assert.equal(mkvProbe.audio.sampleRate, 48000);

      // Lossless remux MKV -> MP4 (-c copy)
      const mp4Path = path.join(tmpDir, 'master_1080p.mp4');
      const remuxResult = await runFfmpegJob(
        FFMPEG_BIN,
        buildLosslessRemuxArgs(mkvPath, mp4Path, 'mp4'),
        30_000
      );
      assert.equal(remuxResult.ok, true, `Remux failed: ${remuxResult.stderr}`);
      const mp4Probe = await probeMediaFile(FFPROBE_BIN, mp4Path);
      assert.equal(mp4Probe.ok, true, `MP4 probe failed: ${mp4Probe.issues.join(' ')}`);
      assert.equal(mp4Probe.video.codec, mkvProbe.video.codec);
      assert.equal(mp4Probe.video.width, 1920);
      assert.equal(mp4Probe.video.height, 1080);
      assert.equal(mp4Probe.audio.codec, mkvProbe.audio.codec);

      // Truncate the tail of the MKV to simulate an abrupt power cut and recover it
      const rawBuf = fs.readFileSync(mkvPath);
      const truncatedPath = path.join(tmpDir, 'truncated.mkv');
      fs.writeFileSync(truncatedPath, rawBuf.subarray(0, Math.floor(rawBuf.length * 0.78)));

      const recoveredPath = path.join(tmpDir, 'truncated_recovered.mkv');
      const recoveryResult = await runFfmpegJob(
        FFMPEG_BIN,
        buildSafeRecoveryArgs(truncatedPath, recoveredPath, 'mkv'),
        30_000
      );
      assert.equal(recoveryResult.ok, true, `Recovery failed: ${recoveryResult.stderr}`);
      const recoveredProbe = await probeMediaFile(FFPROBE_BIN, recoveredPath);
      assert.equal(recoveredProbe.playable, true, `Recovered file not playable: ${recoveredProbe.issues.join(' ')}`);
      assert.equal(recoveredProbe.video.width, 1920);
      assert.equal(recoveredProbe.video.height, 1080);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
);
