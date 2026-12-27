import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyFfmpegError,
  createStructuredRecordingError,
  probeMediaFile,
  type MediaVerificationReport,
  type StructuredRecordingError,
} from '../mediaEngine.ts';
import type { EncoderManager } from './EncoderManager.ts';
import type {
  RecordingLifecycleState,
  RecordingStartOptions,
  RecordingStatusSnapshot,
} from './types.ts';

function sanitizeFilePrefix(raw: string | undefined): string {
  const cleaned = (raw ?? 'brynetic-program')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'brynetic-program';
}

function buildRecordingFilename(prefix: string, format: 'mp4' | 'mkv'): string {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '_',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  return `${sanitizeFilePrefix(prefix)}_${stamp}.${format}`;
}

/**
 * Manages Program output recording with independent encoder configuration,
 * clean encoder flush, guaranteed FFmpeg process exit, and FFprobe verification.
 */
export class RecordingManager {
  private readonly encoderManager: EncoderManager;
  private readonly ffprobeBin: string;
  private readonly defaultOutputDir: string;
  private state: RecordingLifecycleState = 'idle';
  private sessionId: string | null = null;
  private outputPath: string | null = null;
  private fileName: string | null = null;
  private format: 'mp4' | 'mkv' = 'mkv';
  private startedAtMs = 0;
  private lastVerification: MediaVerificationReport | null = null;
  private lastError: StructuredRecordingError | null = null;
  private readonly onStateChange: (snapshot: RecordingStatusSnapshot) => void;

  constructor(options: {
    encoderManager: EncoderManager;
    ffprobeBin?: string;
    defaultOutputDir: string;
    onStateChange?: (snapshot: RecordingStatusSnapshot) => void;
  }) {
    this.encoderManager = options.encoderManager;
    this.ffprobeBin = options.ffprobeBin ?? 'ffprobe';
    this.defaultOutputDir = options.defaultOutputDir;
    this.onStateChange = options.onStateChange ?? (() => undefined);
  }

  getStatus(): RecordingStatusSnapshot {
    const enc = this.sessionId ? this.encoderManager.getSessionSnapshot(this.sessionId) : null;
    let diskBytes = enc?.stats.bytesWritten ?? 0;
    if (this.outputPath && (this.state === 'recording' || this.state === 'finalizing')) {
      try {
        diskBytes = fs.statSync(this.outputPath).size;
      } catch {}
    }

    return {
      state: this.state,
      sessionId: this.sessionId,
      outputPath: this.outputPath,
      fileName: this.fileName,
      format: this.format,
      encoder: enc?.encoderName ?? null,
      elapsedSeconds:
        this.state === 'recording' || this.state === 'finalizing'
          ? Math.max(0, Math.floor((Date.now() - this.startedAtMs) / 1000))
          : 0,
      bytesWritten: diskBytes,
      droppedFrames: enc?.stats.droppedFrames ?? 0,
      encodingFps: enc?.stats.fps ?? 0,
      encodingLag: enc?.stats.encodingLag ?? false,
      pid: enc?.pid ?? null,
      lastVerification: this.lastVerification,
      lastError: this.lastError,
    };
  }

  async startRecording(options: RecordingStartOptions = {}): Promise<RecordingStatusSnapshot> {
    if (this.state === 'recording' || this.state === 'starting' || this.state === 'finalizing') {
      throw new Error('A recording is already active.');
    }

    const format: 'mp4' | 'mkv' = options.format === 'mp4' ? 'mp4' : 'mkv';
    const outputDir = path.resolve(options.outputDir || this.defaultOutputDir);
    fs.mkdirSync(outputDir, { recursive: true });

    const fileName = buildRecordingFilename(options.filePrefix ?? '', format);
    const outputPath = path.join(outputDir, fileName);
    const sessionId = `rec-${crypto.randomUUID().slice(0, 8)}`;

    this.state = 'starting';
    this.sessionId = sessionId;
    this.outputPath = outputPath;
    this.fileName = fileName;
    this.format = format;
    this.startedAtMs = Date.now();
    this.lastVerification = null;
    this.lastError = null;
    this.emit();

    try {
      this.encoderManager.startSession({
        id: sessionId,
        purpose: 'recording',
        requestedEncoder: options.encoder ?? 'auto',
        codec: 'h264',
        width: Math.max(320, Math.round(options.width ?? 1920)),
        height: Math.max(180, Math.round(options.height ?? 1080)),
        fps: options.fps === 60 ? 60 : 30,
        rateControl: options.rateControl ?? 'crf',
        bitrateKbps: Math.max(250, Math.round(options.bitrateKbps ?? 6000)),
        qualityLevel: Math.max(1, Math.min(51, Math.round(options.qualityLevel ?? 20))),
        keyframeIntervalSeconds: Math.max(1, Math.round(options.keyframeIntervalSeconds ?? 2)),
        profile: 'high',
        targetUsage: 'tu4',
        latency: 'normal',
        bFrames: 2,
        presetMode: options.presetMode ?? 'automatic-performance',
        audioCodec: 'aac',
        audioBitrateKbps: Math.max(64, Math.min(320, Math.round(options.audioBitrateKbps ?? 160))),
        audioSampleRate: 48000,
        audioChannels: 2,
        container: format,
        outputTarget: outputPath,
        inputPath: options.inputPath,
      });
      this.state = 'recording';
      this.emit();
      return this.getStatus();
    } catch (err) {
      this.state = 'error';
      this.lastError = createStructuredRecordingError({
        category: 'ENCODER_INIT_FAILURE',
        message: err instanceof Error ? err.message : String(err),
        format,
        encoder: options.encoder ?? 'auto',
        resolution: `${options.width ?? 1920}x${options.height ?? 1080}`,
        fps: options.fps ?? 30,
        outputPath,
      });
      this.sessionId = null;
      this.emit();
      return this.getStatus();
    }
  }

  writeMediaChunk(chunk: Buffer | Uint8Array): boolean {
    if (this.state !== 'recording' || !this.sessionId) return false;
    return this.encoderManager.writeChunk(this.sessionId, chunk);
  }

  async stopRecording(): Promise<{
    ok: boolean;
    outputPath: string | null;
    verification: MediaVerificationReport | null;
    error: StructuredRecordingError | null;
    status: RecordingStatusSnapshot;
  }> {
    if (!this.sessionId) {
      return {
        ok: true,
        outputPath: this.outputPath,
        verification: this.lastVerification,
        error: this.lastError,
        status: this.getStatus(),
      };
    }

    const activeSessionId = this.sessionId;
    const outputPath = this.outputPath;
    this.state = 'finalizing';
    this.emit();

    const flush = await this.encoderManager.flushAndStop(activeSessionId, 10_000);
    let verification: MediaVerificationReport | null = null;
    let error: StructuredRecordingError | null = null;

    if (outputPath && fs.existsSync(outputPath)) {
      verification = await probeMediaFile(this.ffprobeBin, outputPath);
    }

    if (!flush.ok || !verification?.playable) {
      error = createStructuredRecordingError({
        category: flush.ok ? 'FINALIZATION_FAILURE' : classifyFfmpegError(flush.stderr),
        message:
          flush.stderr.trim().slice(-260) ||
          verification?.issues[0] ||
          'Recording did not finalize cleanly.',
        format: this.format,
        encoder: flush.snapshot?.encoderName ?? 'unknown',
        outputPath: outputPath ?? '',
        technicalDetail: flush.stderr,
      });
      this.state = 'error';
    } else {
      this.state = 'stopped';
    }

    this.lastVerification = verification;
    this.lastError = error;
    this.sessionId = null;
    this.emit();

    return {
      ok: !error,
      outputPath,
      verification,
      error,
      status: this.getStatus(),
    };
  }

  async waitForCompletion(): Promise<{ ok: boolean; verification: MediaVerificationReport | null }> {
    if (!this.sessionId) {
      return { ok: this.state === 'stopped', verification: this.lastVerification };
    }
    const activeId = this.sessionId;
    const res = await this.encoderManager.waitForExit(activeId);
    const verification =
      this.outputPath && fs.existsSync(this.outputPath)
        ? await probeMediaFile(this.ffprobeBin, this.outputPath)
        : null;
    this.lastVerification = verification;
    this.state = res.code === 0 && verification?.playable ? 'stopped' : 'error';
    this.sessionId = null;
    this.emit();
    return { ok: this.state === 'stopped', verification };
  }

  private emit(): void {
    this.onStateChange(this.getStatus());
  }
}
