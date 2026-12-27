import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type RecordingErrorCategory =
  | 'CAPTURE_FAILURE'
  | 'ENCODER_INIT_FAILURE'
  | 'UNSUPPORTED_CONFIG'
  | 'AUDIO_INIT_FAILURE'
  | 'MUXER_FAILURE'
  | 'DISK_WRITE_FAILURE'
  | 'INSUFFICIENT_STORAGE'
  | 'RENDER_OVERLOAD'
  | 'ENCODE_OVERLOAD'
  | 'TIMESTAMP_FAILURE'
  | 'FINALIZATION_FAILURE'
  | 'REMUX_FAILURE'
  | 'RECOVERY_FAILURE';

export interface StructuredRecordingError {
  code: string;
  category: RecordingErrorCategory;
  message: string;
  timestamp: string;
  format: string;
  encoder: string;
  resolution: string;
  fps: number;
  outputPath: string;
  technicalDetail: string;
  recommendedAction: string;
}

export interface MediaVerificationReport {
  ok: boolean;
  filePath: string;
  fileName: string;
  formatName: string;
  sizeBytes: number;
  durationSeconds: number;
  bitrateKbps: number;
  playable: boolean;
  video: {
    present: boolean;
    codec: string;
    profile: string;
    width: number;
    height: number;
    fps: number;
    pixFmt: string;
    colorSpace: string;
    colorRange: string;
  };
  audio: {
    present: boolean;
    codec: string;
    sampleRate: number;
    channels: number;
    bitrateKbps: number;
  };
  issues: string[];
  checkedAt: string;
}

export interface SystemDiagnosticsSnapshot {
  timestamp: string;
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  loadAvg1m: number;
  memory: {
    totalBytes: number;
    freeBytes: number;
    usedBytes: number;
    processRssBytes: number;
    processHeapUsedBytes: number;
  };
  storage: {
    recordingsDir: string;
    availableBytes: number;
    totalBytes: number;
    lowSpaceWarning: boolean;
  };
  recommendedProfile: 'low-performance' | 'balanced' | 'high-quality';
  recommendedReason: string;
}

const DEFAULT_ACTIONS: Record<RecordingErrorCategory, string> = {
  CAPTURE_FAILURE: 'Check the USB/HDMI cable, confirm no other app holds the camera, then reconnect the source.',
  ENCODER_INIT_FAILURE: 'Switch to Auto or x264 software encoding, or update your GPU drivers.',
  UNSUPPORTED_CONFIG: 'Select a supported codec/container combination or use H.264 in MKV.',
  AUDIO_INIT_FAILURE: 'Confirm an audio input is enabled and set to 48 kHz stereo.',
  MUXER_FAILURE: 'Switch recording container to crash-safe MKV and check free disk space.',
  DISK_WRITE_FAILURE: 'Verify write permissions for the recordings folder or choose a local SSD folder.',
  INSUFFICIENT_STORAGE: 'Free up at least 2 GB on the recording drive or select another destination.',
  RENDER_OVERLOAD: 'Lower Preview quality or close heavy background apps; keep Program recording isolated.',
  ENCODE_OVERLOAD: 'Switch to a hardware encoder, lower FPS from 60 to 30, or choose 720p on low-spec systems.',
  TIMESTAMP_FAILURE: 'Keep capture sources running continuously during layout switches and retry.',
  FINALIZATION_FAILURE: 'Use Recover in the Recording Library to salvage readable data from the file.',
  REMUX_FAILURE: 'Your original master recording was preserved. Inspect it with FFprobe or play it directly.',
  RECOVERY_FAILURE: 'Keep the original file for manual inspection; the container header may be severely damaged.',
};

export function createStructuredRecordingError(params: {
  code?: string;
  category: RecordingErrorCategory;
  message?: string;
  format?: string;
  encoder?: string;
  resolution?: string;
  fps?: number;
  outputPath?: string;
  technicalDetail?: string;
  recommendedAction?: string;
}): StructuredRecordingError {
  const category = params.category;
  const safeMessage =
    (params.message || '').trim() ||
    `Recording encountered a ${category.toLowerCase().replace(/_/g, ' ')}.`;
  return {
    code: (params.code || '').trim() || `BRY-${category}`,
    category,
    message: safeMessage,
    timestamp: new Date().toISOString(),
    format: params.format || 'unknown',
    encoder: params.encoder || 'unknown',
    resolution: params.resolution || 'unknown',
    fps: Number.isFinite(params.fps) && (params.fps ?? 0) > 0 ? Number(params.fps) : 30,
    outputPath: params.outputPath || '',
    technicalDetail: (params.technicalDetail || '').trim() || safeMessage,
    recommendedAction: (params.recommendedAction || '').trim() || DEFAULT_ACTIONS[category],
  };
}

export function classifyFfmpegError(stderr: string): RecordingErrorCategory {
  const s = stderr.toLowerCase();
  if (s.includes('no space left') || s.includes('disk full') || s.includes('enospc')) {
    return 'INSUFFICIENT_STORAGE';
  }
  if (s.includes('permission denied') || s.includes('read-only file system') || s.includes('eacces')) {
    return 'DISK_WRITE_FAILURE';
  }
  if (
    s.includes('cannot load nvcuda') ||
    s.includes('libcuda') ||
    s.includes('openencodesessionex failed') ||
    s.includes('error initializing an internal mfx session') ||
    s.includes('mfx') && s.includes('failed') ||
    s.includes('amf') && s.includes('failed') ||
    s.includes('unknown encoder') ||
    s.includes('error initializing output stream')
  ) {
    return 'ENCODER_INIT_FAILURE';
  }
  if (s.includes('non-monotonous dts') || s.includes('invalid dropping')) {
    return 'TIMESTAMP_FAILURE';
  }
  if (s.includes('could not write header') || s.includes('muxer')) {
    return 'MUXER_FAILURE';
  }
  if (s.includes('moov atom not found') || s.includes('invalid data found')) {
    return 'FINALIZATION_FAILURE';
  }
  return 'ENCODE_OVERLOAD';
}

function parseFraction(raw: unknown): number {
  if (typeof raw !== 'string' || !raw.trim()) return 0;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function parseFfprobeJson(
  rawJson: string,
  filePath: string,
  sizeBytes: number
): MediaVerificationReport {
  const checkedAt = new Date().toISOString();
  const fileName = path.basename(filePath);
  const issues: string[] = [];

  const emptyReport = (issue: string): MediaVerificationReport => ({
    ok: false,
    filePath,
    fileName,
    formatName: 'unknown',
    sizeBytes,
    durationSeconds: 0,
    bitrateKbps: 0,
    playable: false,
    video: {
      present: false,
      codec: '',
      profile: '',
      width: 0,
      height: 0,
      fps: 0,
      pixFmt: '',
      colorSpace: '',
      colorRange: '',
    },
    audio: {
      present: false,
      codec: '',
      sampleRate: 0,
      channels: 0,
      bitrateKbps: 0,
    },
    issues: [issue],
    checkedAt,
  });

  if (sizeBytes <= 0) {
    return emptyReport('File is empty (0 bytes).');
  }

  let parsed: {
    format?: Record<string, unknown>;
    streams?: Array<Record<string, unknown>>;
  };
  try {
    parsed = JSON.parse(rawJson) as {
      format?: Record<string, unknown>;
      streams?: Array<Record<string, unknown>>;
    };
  } catch {
    return emptyReport('FFprobe could not parse container metadata. File may be truncated or corrupt.');
  }

  const format = parsed.format ?? {};
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const vStream = streams.find((s) => s['codec_type'] === 'video');
  const aStream = streams.find((s) => s['codec_type'] === 'audio');

  const durationSeconds = Math.max(0, Number(format['duration']) || Number(vStream?.['duration']) || 0);
  const formatBitrate = Number(format['bit_rate']) || 0;
  const bitrateKbps =
    formatBitrate > 0
      ? Math.round(formatBitrate / 1000)
      : durationSeconds > 0
      ? Math.round((sizeBytes * 8) / durationSeconds / 1000)
      : 0;

  if (!vStream) {
    issues.push('No video stream detected in file.');
  }
  if (!aStream) {
    issues.push('No audio stream detected (video-only recording).');
  }
  if (durationSeconds <= 0) {
    issues.push('Missing or zero duration metadata — run Recover to rebuild timestamps.');
  }

  const videoWidth = Number(vStream?.['width']) || 0;
  const videoHeight = Number(vStream?.['height']) || 0;
  const videoFps =
    parseFraction(vStream?.['avg_frame_rate']) || parseFraction(vStream?.['r_frame_rate']);

  if (vStream && (videoWidth <= 0 || videoHeight <= 0)) {
    issues.push('Video stream has invalid dimensions.');
  }

  const playable = Boolean(vStream && videoWidth > 0 && videoHeight > 0 && sizeBytes > 0);
  const ok = playable && durationSeconds > 0;

  return {
    ok,
    filePath,
    fileName,
    formatName: String(format['format_name'] || 'unknown'),
    sizeBytes,
    durationSeconds: Math.round(durationSeconds * 100) / 100,
    bitrateKbps,
    playable,
    video: {
      present: Boolean(vStream),
      codec: String(vStream?.['codec_name'] || ''),
      profile: String(vStream?.['profile'] || ''),
      width: videoWidth,
      height: videoHeight,
      fps: videoFps,
      pixFmt: String(vStream?.['pix_fmt'] || ''),
      colorSpace: String(vStream?.['color_space'] || ''),
      colorRange: String(vStream?.['color_range'] || ''),
    },
    audio: {
      present: Boolean(aStream),
      codec: String(aStream?.['codec_name'] || ''),
      sampleRate: Number(aStream?.['sample_rate']) || 0,
      channels: Number(aStream?.['channels']) || 0,
      bitrateKbps: Math.round((Number(aStream?.['bit_rate']) || 0) / 1000),
    },
    issues,
    checkedAt,
  };
}

export async function probeMediaFile(
  ffprobeBin: string,
  filePath: string
): Promise<MediaVerificationReport> {
  let sizeBytes = 0;
  try {
    sizeBytes = fs.statSync(filePath).size;
  } catch {
    return parseFfprobeJson('', filePath, 0);
  }

  return new Promise((resolve) => {
    const proc = spawn(
      ffprobeBin,
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ],
      { shell: false, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {}
    }, 15_000);
    proc.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < 256_000) stdout += chunk.toString('utf8');
    });
    proc.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 8_000) stderr += chunk.toString('utf8');
    });
    proc.on('error', (err) => {
      clearTimeout(timeout);
      const report = parseFfprobeJson('', filePath, sizeBytes);
      report.issues = [`FFprobe could not run: ${err.message}`];
      resolve(report);
    });
    proc.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0 && !stdout.trim()) {
        const report = parseFfprobeJson('', filePath, sizeBytes);
        report.issues = [stderr.trim().slice(0, 300) || `FFprobe exited with code ${code}.`];
        resolve(report);
        return;
      }
      resolve(parseFfprobeJson(stdout, filePath, sizeBytes));
    });
  });
}

export type RemuxTargetFormat = 'mp4' | 'mov' | 'mkv';

export function buildLosslessRemuxArgs(
  inputPath: string,
  outputPath: string,
  targetFormat: RemuxTargetFormat
): string[] {
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-fflags',
    '+genpts',
    '-i',
    inputPath,
    '-map',
    '0:v:0',
    '-map',
    '0:a?',
    '-c',
    'copy',
  ];
  if (targetFormat === 'mp4' || targetFormat === 'mov') {
    args.push('-movflags', '+faststart');
  }
  args.push(outputPath);
  return args;
}

export function buildSafeRecoveryArgs(
  inputPath: string,
  outputPath: string,
  targetFormat: 'mkv' | 'mp4' | 'mov' | 'webm'
): string[] {
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-err_detect',
    'ignore_err',
    '-fflags',
    '+genpts+igndts',
    '-i',
    inputPath,
    '-map',
    '0:v:0?',
    '-map',
    '0:a?',
    '-c',
    'copy',
  ];
  if (targetFormat === 'mp4' || targetFormat === 'mov') {
    args.push('-movflags', '+faststart');
  }
  args.push(outputPath);
  return args;
}

export function buildNonCollidingOutputPath(
  sourcePath: string,
  suffix: string,
  targetExt: string
): string {
  const dir = path.dirname(sourcePath);
  const base = path.basename(sourcePath, path.extname(sourcePath));
  const ext = targetExt.startsWith('.') ? targetExt : `.${targetExt}`;
  let candidate = path.join(dir, `${base}${suffix}${ext}`);
  let idx = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base}${suffix}_${idx}${ext}`);
    idx += 1;
  }
  return candidate;
}

export function getSystemDiagnostics(recordingsDir: string): SystemDiagnosticsSnapshot {
  const cpus = os.cpus();
  const cpuCores = cpus.length || 1;
  const cpuModel = cpus[0]?.model?.trim() || 'Unknown CPU';
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const mem = process.memoryUsage();
  const loadAvg1m = Math.round((os.loadavg()[0] || 0) * 100) / 100;

  let availableBytes = 0;
  let diskTotalBytes = 0;
  try {
    fs.mkdirSync(recordingsDir, { recursive: true });
    if (typeof fs.statfsSync === 'function') {
      const stat = fs.statfsSync(recordingsDir);
      availableBytes = Number(stat.bavail) * Number(stat.bsize);
      diskTotalBytes = Number(stat.blocks) * Number(stat.bsize);
    }
  } catch {
    // fallback leaves 0 (unknown) without fabricating fake capacity
  }

  const totalGb = totalBytes / (1024 ** 3);
  let recommendedProfile: SystemDiagnosticsSnapshot['recommendedProfile'] = 'balanced';
  let recommendedReason = 'Balanced hardware detected — 1080p30 H.264 High Profile recommended.';
  if (totalGb <= 8.5 || cpuCores <= 4) {
    recommendedProfile = 'low-performance';
    recommendedReason =
      'Modest RAM/CPU detected — use hardware encoding if available, MKV container, and adaptive Preview.';
  } else if (totalGb >= 16 && cpuCores >= 8) {
    recommendedProfile = 'high-quality';
    recommendedReason =
      'Strong CPU/RAM headroom — 1080p60 quality-based recording supported.';
  }

  return {
    timestamp: new Date().toISOString(),
    platform: os.platform(),
    arch: os.arch(),
    cpuModel,
    cpuCores,
    loadAvg1m,
    memory: {
      totalBytes,
      freeBytes,
      usedBytes,
      processRssBytes: mem.rss,
      processHeapUsedBytes: mem.heapUsed,
    },
    storage: {
      recordingsDir,
      availableBytes,
      totalBytes: diskTotalBytes,
      lowSpaceWarning: diskTotalBytes > 0 && availableBytes < 2 * 1024 ** 3,
    },
    recommendedProfile,
    recommendedReason,
  };
}

export async function runFfmpegJob(
  ffmpegBin: string,
  args: string[],
  timeoutMs = 10 * 60 * 1000
): Promise<{ ok: boolean; code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    const proc = spawn(ffmpegBin, args, {
      shell: false,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill('SIGKILL');
      } catch {}
      resolve({ ok: false, code: -1, stderr: 'FFmpeg job timed out.' });
    }, timeoutMs);
    proc.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 8_000) stderr += chunk.toString('utf8');
    });
    proc.on('error', (err) => {
      clearTimeout(timeout);
      if (settled) return;
      settled = true;
      resolve({ ok: false, code: -1, stderr: err.message });
    });
    proc.on('close', (code) => {
      clearTimeout(timeout);
      if (settled) return;
      settled = true;
      resolve({ ok: code === 0, code, stderr });
    });
  });
}
