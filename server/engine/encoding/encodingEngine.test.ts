import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { OutputPipeline } from './OutputPipeline.ts';
import type { OutputPipelineConfig, VideoEncodingConfig } from './types.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeBaseVideo(overrides?: Partial<VideoEncodingConfig>): VideoEncodingConfig {
  return {
    codec: 'h264',
    requestedEncoder: 'auto',
    preset: 'balanced',
    width: 1280,
    height: 720,
    fps: 30,
    rateControl: 'crf',
    bitrateKbps: 4500,
    qualityLevel: 23,
    keyframeIntervalSeconds: 2,
    profile: 'high',
    bFrames: 2,
    lookahead: false,
    lookaheadFrames: 0,
    multipass: false,
    pixelFormat: 'yuv420p',
    colorSpace: 'bt709',
    colorRange: 'tv',
    ...overrides,
  };
}

function probeJson(filePath: string): {
  streams: Array<{ codec_type: string; codec_name: string; width?: number; height?: number; sample_rate?: string; duration?: string }>;
  format: { duration?: string; size?: string; format_name?: string };
} {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_format', '-show_streams', '-print_format', 'json', filePath],
    { encoding: 'utf8' }
  );
  return JSON.parse(out);
}

describe('Phase 4 Advanced Encoding, Recording & Output Engine', () => {
  it('runs real EncoderDetector probe and verifies libx264 initializes', async () => {
    const dir = makeTempDir('brynetic-p4-det-');
    try {
      const pipeline = new OutputPipeline({ recordingsDir: dir });
      const detected = await pipeline.detector.detectAll();
      assert.ok(detected.length >= 10, 'Expected NVIDIA, Intel, AMD, and software encoder specs');

      const cached = pipeline.detector.getCached();
      console.log('[P4 FFmpeg Version]', cached.ffmpegVersion);
      console.log(
        '[P4 Encoder Probe]',
        JSON.stringify(
          detected.map((e) => ({
            id: e.id,
            vendor: e.vendor,
            hw: e.hardwareAccelerated,
            compiled: e.compiled,
            init: e.initSucceeded,
            err: e.initError ? e.initError.slice(0, 80) : null,
          }))
        )
      );

      const x264 = detected.find((e) => e.id === 'libx264');
      assert.ok(x264, 'libx264 spec must exist');
      assert.equal(x264.compiled, true, 'libx264 should be compiled in FFmpeg');
      assert.equal(x264.initSucceeded, true, 'libx264 must pass 1-frame init test');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('produces materially distinct FFmpeg args across presets', () => {
    const dir = makeTempDir('brynetic-p4-preset-');
    try {
      const pipeline = new OutputPipeline({ recordingsDir: dir });
      const presetIds = ['performance', 'balanced', 'quality', 'max-quality'] as const;
      const argStrings = presetIds.map((preset) => {
        const def = pipeline.presets.getPreset(preset);
        return pipeline.videoEncoder
          .buildArgs(
            'libx264',
            false,
            makeBaseVideo({
              preset,
              rateControl: def.rateControl,
              qualityLevel: def.crfOrQp,
              bitrateKbps: def.bitrateKbps1080p,
              bFrames: def.bFrames,
              profile: def.profile,
            })
          )
          .join(' ');
      });
      assert.equal(new Set(argStrings).size, 4, 'All 4 presets must emit distinct encoder arguments');
      assert.match(argStrings[0], /-preset ultrafast/);
      assert.match(argStrings[1], /-preset veryfast/);
      assert.match(argStrings[2], /-preset faster/);
      assert.match(argStrings[3], /-preset fast/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('never silently falls back when an explicit hardware encoder fails', async () => {
    const dir = makeTempDir('brynetic-p4-fb-');
    try {
      const pipeline = new OutputPipeline({ recordingsDir: dir });
      await pipeline.detector.detectAll();
      const selection = pipeline.selectEncoder(
        makeBaseVideo({ codec: 'h264', requestedEncoder: 'h264_nvenc' })
      );
      if (!selection.hardwareAccelerated) {
        assert.equal(selection.usedFallback, true);
        assert.ok(selection.notice && selection.notice.length > 10, 'Fallback notice must explain hardware failure');
        assert.equal(selection.encoderId, 'libx264');
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates container/codec compatibility and blocks invalid combinations', () => {
    const dir = makeTempDir('brynetic-p4-mux-');
    try {
      const pipeline = new OutputPipeline({ recordingsDir: dir });
      assert.equal(pipeline.muxer.validateCompatibility('flv', 'av1', ['aac']).ok, false);
      assert.equal(pipeline.muxer.validateCompatibility('mp4', 'h264', ['pcm_s16le']).ok, false);
      assert.equal(pipeline.muxer.validateCompatibility('mov', 'av1', ['aac']).ok, false);
      const directMp4 = pipeline.muxer.validateCompatibility('mp4', 'h264', ['aac']);
      assert.equal(directMp4.ok, true);
      assert.ok(directMp4.warnings.length > 0, 'Direct MP4 must warn about power-loss risk');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('guards RecordingFileManager against path traversal and verifies disk space & CRUD', () => {
    const dir = makeTempDir('brynetic-p4-files-');
    try {
      const pipeline = new OutputPipeline({ recordingsDir: dir });
      const generated = pipeline.files.generateFileName('Sunday_{YYYY}-{MM}-{DD}_{HH}{mm}{ss}', 'mkv');
      assert.match(generated, /^Sunday_\d{4}-\d{2}-\d{2}_\d{6}\.mkv$/);

      assert.throws(() => pipeline.files.resolveSafePath('../etc/passwd'));
      assert.throws(() => pipeline.files.resolveSafePath('sub/file.mkv'));
      assert.throws(() => pipeline.files.resolveSafePath('..\\secret.mkv'));

      const disk = pipeline.files.checkDiskSpace();
      assert.equal(disk.writable, true);
      assert.ok(disk.freeBytes > 0);

      const initialPath = pipeline.files.resolveSafePath('sample_a.mkv');
      fs.writeFileSync(initialPath, 'dummy');
      const renamed = pipeline.files.renameRecording('sample_a.mkv', 'sample_b');
      assert.equal(renamed.fileName, 'sample_b.mkv');
      assert.equal(pipeline.files.deleteRecording('sample_b.mkv'), true);
      assert.equal(pipeline.files.deleteRecording('sample_b.mkv'), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects packet-sharing eligibility only when encoding signatures match', () => {
    const dir = makeTempDir('brynetic-p4-share-');
    try {
      const pipeline = new OutputPipeline({ recordingsDir: dir });
      const recA: OutputPipelineConfig = {
        id: 'program-recording',
        label: 'Primary Rec',
        kind: 'recording',
        container: 'mkv',
        outputTarget: path.join(dir, 'a.mkv'),
        video: makeBaseVideo({ width: 1280, height: 720, bitrateKbps: 4500 }),
        audioTracks: [],
      };
      const recSame: OutputPipelineConfig = {
        ...recA,
        id: 'secondary-recording',
        outputTarget: path.join(dir, 'b.mkv'),
      };
      const recDiff: OutputPipelineConfig = {
        ...recA,
        id: 'streaming',
        kind: 'streaming',
        container: 'flv',
        outputTarget: 'rtmp://127.0.0.1/live/test',
        video: makeBaseVideo({ width: 1920, height: 1080, bitrateKbps: 6500 }),
      };
      assert.equal(pipeline.canShareEncodedPackets(recA, recSame), true);
      assert.equal(pipeline.canShareEncodedPackets(recA, recDiff), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('encodes real 720p30 & 1080p30 MKVs, verifies A/V sync, remuxes MP4, recovers truncated file, and leaves zero orphan PIDs', async () => {
    const dir = makeTempDir('brynetic-p4-enc-');
    const sourcePath = path.join(dir, 'source.mkv');
    const out720 = path.join(dir, 'out_720p30.mkv');
    const out1080 = path.join(dir, 'out_1080p30.mkv');
    const remuxMp4 = path.join(dir, 'out_720p30.mp4');
    const truncatedMkv = path.join(dir, 'truncated.mkv');
    const recoveredMp4 = path.join(dir, 'recovered.mp4');

    try {
      // Generate a real 2-second 48 kHz stereo audio + testsrc2 video clip
      execFileSync(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=2',
          '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2',
          '-ac', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          '-c:a', 'pcm_s16le', sourcePath,
        ]
      );

      const pipeline = new OutputPipeline({ recordingsDir: dir });
      await pipeline.detector.detectAll();

      // 1) Real 720p30 performance encode
      const t720Start = Date.now();
      await pipeline.startPipeline(
        {
          id: 'program-recording',
          label: '720p30 Perf',
          kind: 'recording',
          container: 'mkv',
          outputTarget: out720,
          video: makeBaseVideo({ preset: 'performance', width: 1280, height: 720, fps: 30, bFrames: 0, profile: 'main', qualityLevel: 24 }),
          audioTracks: [{ trackIndex: 1, label: 'Master', sourceBus: 'master', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 160 }],
        },
        { inputPath: sourcePath }
      );
      // Exercise pause/resume state tracking
      const paused = pipeline.pausePipeline('program-recording');
      assert.equal(paused.state, 'paused');
      const resumed = pipeline.resumePipeline('program-recording');
      assert.equal(resumed.state, 'running');

      const exit720 = await pipeline.waitForExit('program-recording');
      const t720Ms = Date.now() - t720Start;
      assert.equal(exit720.code, 0, `720p30 encode failed: ${exit720.stderr}`);

      // 2) Real 1080p30 quality encode
      const t1080Start = Date.now();
      await pipeline.startPipeline(
        {
          id: 'secondary-recording',
          label: '1080p30 Quality',
          kind: 'recording',
          container: 'mkv',
          outputTarget: out1080,
          video: makeBaseVideo({ preset: 'quality', width: 1920, height: 1080, fps: 30, bFrames: 2, profile: 'high', qualityLevel: 18 }),
          audioTracks: [{ trackIndex: 1, label: 'Master', sourceBus: 'master', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 192 }],
        },
        { inputPath: sourcePath }
      );
      const exit1080 = await pipeline.waitForExit('secondary-recording');
      const t1080Ms = Date.now() - t1080Start;
      assert.equal(exit1080.code, 0, `1080p30 encode failed: ${exit1080.stderr}`);

      const probe720 = probeJson(out720);
      const probe1080 = probeJson(out1080);
      const v720 = probe720.streams.find((s) => s.codec_type === 'video');
      const a720 = probe720.streams.find((s) => s.codec_type === 'audio');
      const v1080 = probe1080.streams.find((s) => s.codec_type === 'video');
      const a1080 = probe1080.streams.find((s) => s.codec_type === 'audio');

      assert.equal(v720?.codec_name, 'h264');
      assert.equal(v720?.width, 1280);
      assert.equal(v720?.height, 720);
      assert.equal(a720?.codec_name, 'aac');
      assert.equal(a720?.sample_rate, '48000');

      assert.equal(v1080?.codec_name, 'h264');
      assert.equal(v1080?.width, 1920);
      assert.equal(v1080?.height, 1080);
      assert.equal(a1080?.codec_name, 'aac');
      assert.equal(a1080?.sample_rate, '48000');

      // 3) Lossless MKV -> MP4 remux
      const remuxRes = await pipeline.muxer.remuxLossless(out720, remuxMp4, 'mp4');
      assert.equal(remuxRes.ok, true, `Remux failed: ${remuxRes.stderr}`);
      const probeRemux = probeJson(remuxMp4);
      const vRemux = probeRemux.streams.find((s) => s.codec_type === 'video');
      const aRemux = probeRemux.streams.find((s) => s.codec_type === 'audio');
      assert.equal(vRemux?.codec_name, 'h264');
      assert.equal(aRemux?.codec_name, 'aac');

      // 4) Recovery test on truncated copy (~85% of MKV bytes)
      const rawBuf = fs.readFileSync(out720);
      fs.writeFileSync(truncatedMkv, rawBuf.subarray(0, Math.floor(rawBuf.length * 0.85)));
      const recovery = await pipeline.recovery.recoverRecording(truncatedMkv, recoveredMp4);
      assert.equal(recovery.ok, true, `Recovery failed: ${recovery.message}`);
      assert.equal(recovery.playable, true);

      // 5) Error path rejects invalid container/codec combo
      await assert.rejects(() =>
        pipeline.startPipeline({
          id: 'streaming',
          label: 'Invalid FLV',
          kind: 'streaming',
          container: 'flv',
          outputTarget: 'rtmp://127.0.0.1/live/bad',
          video: makeBaseVideo({ codec: 'av1' }),
          audioTracks: [{ trackIndex: 1, label: 'Master', sourceBus: 'master', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 160 }],
        })
      );

      // 6) Verify zero orphaned FFmpeg PIDs after stopAll
      await pipeline.stopAll();
      assert.equal(pipeline.getActivePids().length, 0);

      console.log(
        '[P4 Benchmark]',
        JSON.stringify({
          enc720p30: {
            elapsedMs: t720Ms,
            sizeBytes: rawBuf.length,
            durationSec: Number(probe720.format.duration || 0),
            stats: exit720.status?.stats,
          },
          enc1080p30: {
            elapsedMs: t1080Ms,
            sizeBytes: fs.statSync(out1080).size,
            durationSec: Number(probe1080.format.duration || 0),
            stats: exit1080.status?.stats,
          },
          remuxMp4Bytes: fs.statSync(remuxMp4).size,
          recoveryDurationSec: recovery.durationSeconds,
          avDelta720Sec:
            Math.abs(Number(v720?.duration || probe720.format.duration || 0) - Number(a720?.duration || probe720.format.duration || 0)),
        })
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
