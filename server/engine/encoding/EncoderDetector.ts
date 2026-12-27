import { spawn } from 'node:child_process';
import type { DetectedEncoderInfo, EncoderVendor, VideoCodec } from './types.ts';

interface EncoderProbeSpec {
  id: string;
  name: string;
  vendor: EncoderVendor;
  codec: VideoCodec;
  hardwareAccelerated: boolean;
  profiles: string[];
  maxResolution: string;
  priority: number;
}

const ENCODER_SPECS: EncoderProbeSpec[] = [
  // NVIDIA NVENC
  { id: 'h264_nvenc', name: 'NVIDIA NVENC H.264', vendor: 'nvidia', codec: 'h264', hardwareAccelerated: true, profiles: ['baseline', 'main', 'high'], maxResolution: '4096x4096', priority: 100 },
  { id: 'hevc_nvenc', name: 'NVIDIA NVENC HEVC', vendor: 'nvidia', codec: 'hevc', hardwareAccelerated: true, profiles: ['main', 'main10'], maxResolution: '8192x8192', priority: 98 },
  { id: 'av1_nvenc', name: 'NVIDIA NVENC AV1', vendor: 'nvidia', codec: 'av1', hardwareAccelerated: true, profiles: ['main'], maxResolution: '8192x8192', priority: 96 },
  // Intel Quick Sync Video
  { id: 'h264_qsv', name: 'Intel Quick Sync H.264', vendor: 'intel', codec: 'h264', hardwareAccelerated: true, profiles: ['baseline', 'main', 'high'], maxResolution: '4096x4096', priority: 90 },
  { id: 'hevc_qsv', name: 'Intel Quick Sync HEVC', vendor: 'intel', codec: 'hevc', hardwareAccelerated: true, profiles: ['main', 'main10'], maxResolution: '8192x8192', priority: 88 },
  { id: 'av1_qsv', name: 'Intel Quick Sync AV1', vendor: 'intel', codec: 'av1', hardwareAccelerated: true, profiles: ['main'], maxResolution: '8192x8192', priority: 86 },
  // AMD AMF
  { id: 'h264_amf', name: 'AMD AMF H.264', vendor: 'amd', codec: 'h264', hardwareAccelerated: true, profiles: ['baseline', 'main', 'high'], maxResolution: '4096x4096', priority: 80 },
  { id: 'hevc_amf', name: 'AMD AMF HEVC', vendor: 'amd', codec: 'hevc', hardwareAccelerated: true, profiles: ['main', 'main10'], maxResolution: '8192x8192', priority: 78 },
  { id: 'av1_amf', name: 'AMD AMF AV1', vendor: 'amd', codec: 'av1', hardwareAccelerated: true, profiles: ['main'], maxResolution: '8192x8192', priority: 76 },
  // Software Fallbacks
  { id: 'libx264', name: 'x264 Software H.264', vendor: 'software', codec: 'h264', hardwareAccelerated: false, profiles: ['baseline', 'main', 'high'], maxResolution: '4096x4096', priority: 40 },
  { id: 'libx265', name: 'x265 Software HEVC', vendor: 'software', codec: 'hevc', hardwareAccelerated: false, profiles: ['main', 'main10'], maxResolution: '8192x8192', priority: 35 },
  { id: 'libsvtav1', name: 'SVT-AV1 Software', vendor: 'software', codec: 'av1', hardwareAccelerated: false, profiles: ['main'], maxResolution: '4096x4096', priority: 25 },
  { id: 'libaom-av1', name: 'libaom Software AV1', vendor: 'software', codec: 'av1', hardwareAccelerated: false, profiles: ['main'], maxResolution: '4096x4096', priority: 15 },
];

function execFf(ffmpegBin: string, args: string[], timeoutMs = 6000): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let proc;
    try {
      proc = spawn(ffmpegBin, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: err instanceof Error ? err.message : String(err) });
      return;
    }
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill('SIGKILL');
      } catch {}
      resolve({ code: -1, stdout, stderr: stderr || 'Encoder initialization timed out.' });
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    proc.stdout?.on('data', (d: Buffer) => {
      if (stdout.length < 512_000) stdout += d.toString('utf8');
    });
    proc.stderr?.on('data', (d: Buffer) => {
      if (stderr.length < 512_000) stderr += d.toString('utf8');
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({ code: -1, stdout, stderr: err.message });
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({ code, stdout, stderr });
    });
  });
}

/**
 * Probes FFmpeg for compiled AND actually initializable hardware/software encoders.
 * Never claims availability from driver presence or compiled encoder lists alone:
 * every candidate must encode 1 synthetic frame cleanly to pass `initSucceeded`.
 */
export class EncoderDetector {
  private readonly ffmpegBin: string;
  private cachedEncoders: DetectedEncoderInfo[] = [];
  private checkedAt: string | null = null;
  private ffmpegVersion = '';

  constructor(ffmpegBin = 'ffmpeg') {
    this.ffmpegBin = ffmpegBin;
  }

  getCached(): { encoders: DetectedEncoderInfo[]; checkedAt: string | null; ffmpegVersion: string } {
    return {
      encoders: this.cachedEncoders.map((e) => ({ ...e, profiles: [...e.profiles] })),
      checkedAt: this.checkedAt,
      ffmpegVersion: this.ffmpegVersion,
    };
  }

  async detectAll(): Promise<DetectedEncoderInfo[]> {
    const [verRes, listRes] = await Promise.all([
      execFf(this.ffmpegBin, ['-version'], 5000),
      execFf(this.ffmpegBin, ['-hide_banner', '-encoders'], 6000),
    ]);

    if (verRes.code === 0) {
      this.ffmpegVersion = (verRes.stdout.split('\n')[0] || '').trim();
    }
    const encText = `${listRes.stdout}\n${listRes.stderr}`;

    const results: DetectedEncoderInfo[] = await Promise.all(
      ENCODER_SPECS.map(async (spec) => {
        const regex = new RegExp(`\\b${spec.id.replace('-', '\\-')}\\b`);
        const compiled = regex.test(encText);
        if (!compiled) {
          return {
            id: spec.id,
            name: spec.name,
            vendor: spec.vendor,
            codec: spec.codec,
            hardwareAccelerated: spec.hardwareAccelerated,
            compiled: false,
            initSucceeded: false,
            initError: `Encoder "${spec.id}" is not compiled in this FFmpeg build.`,
            profiles: spec.profiles,
            maxResolution: spec.maxResolution,
            recommendedPriority: spec.priority,
          };
        }

        // Skip slow libaom-av1 1-frame init probe unless explicitly needed; still probe all others.
        const args = [
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=c=black:s=256x256:r=1',
          '-frames:v',
          '1',
          '-pix_fmt',
          'yuv420p',
          '-c:v',
          spec.id,
          ...(spec.id === 'libvpx-vp9' ? ['-deadline', 'realtime', '-cpu-used', '8'] : []),
          ...(spec.id === 'libaom-av1' ? ['-cpu-used', '8', '-usage', 'realtime'] : []),
          ...(spec.id === 'libx264' ? ['-preset', 'ultrafast'] : []),
          ...(spec.id === 'libx265' ? ['-preset', 'ultrafast', '-x265-params', 'log-level=error'] : []),
          '-f',
          'null',
          '-',
        ];
        const testRes = await execFf(this.ffmpegBin, args, 8000);
        const initSucceeded = testRes.code === 0;
        return {
          id: spec.id,
          name: spec.name,
          vendor: spec.vendor,
          codec: spec.codec,
          hardwareAccelerated: spec.hardwareAccelerated,
          compiled: true,
          initSucceeded,
          initError: initSucceeded
            ? null
            : testRes.stderr.trim().slice(-240) || `Initialization failed with exit code ${testRes.code}.`,
          profiles: spec.profiles,
          maxResolution: spec.maxResolution,
          recommendedPriority: spec.priority,
        };
      })
    );

    this.cachedEncoders = results;
    this.checkedAt = new Date().toISOString();
    return this.getCached().encoders;
  }
}
