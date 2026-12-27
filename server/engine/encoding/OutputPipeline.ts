import { spawn, type ChildProcessByStdio } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { AudioEncoder } from './AudioEncoder.ts';
import { EncoderDetector } from './EncoderDetector.ts';
import { EncoderPresetManager } from './EncoderPresetManager.ts';
import { EncoderStatistics } from './EncoderStatistics.ts';
import { HardwareEncoderManager } from './HardwareEncoderManager.ts';
import { MuxerManager } from './MuxerManager.ts';
import { OutputRecoveryManager } from './OutputRecoveryManager.ts';
import { RecordingFileManager } from './RecordingFileManager.ts';
import { SoftwareEncoderManager } from './SoftwareEncoderManager.ts';
import { VideoEncoder } from './VideoEncoder.ts';
import type {
  EncoderSelectionResult,
  OutputPipelineConfig,
  OutputPipelineLifecycle,
  OutputPipelineStatus,
  VideoEncodingConfig,
} from './types.ts';

interface ActivePipeline {
  config: OutputPipelineConfig;
  state: OutputPipelineLifecycle;
  encoderUsed: string | null;
  fallbackNotice: string | null;
  sharedWithPipelineId: string | null;
  encodingSignature: string;
  stats: EncoderStatistics;
  proc: ChildProcessByStdio<Writable, null, Readable> | null;
  startedAt: string | null;
  startedAtMs: number;
  pausedAtMs: number | null;
  totalPausedMs: number;
  lastError: string | null;
  exitPromise: Promise<{ code: number | null; stderr: string }> | null;
  stderrTail: string;
}

function computeEncodingSignature(cfg: VideoEncodingConfig): string {
  return [
    cfg.codec,
    cfg.requestedEncoder,
    cfg.preset,
    cfg.width,
    cfg.height,
    cfg.fps,
    cfg.rateControl,
    cfg.bitrateKbps,
    cfg.qualityLevel,
    cfg.keyframeIntervalSeconds,
    cfg.profile,
    cfg.bFrames,
    cfg.pixelFormat,
    cfg.colorSpace,
    cfg.colorRange,
  ].join('|');
}

/**
 * Coordinates independent Phase 4 output pipelines (`program-recording`,
 * `streaming`, `secondary-recording`) with hardware-first encoder selection,
 * transparent fallback notices, pause/resume, bounded queue backpressure,
 * packet-sharing eligibility detection, clean encoder flush, and recovery.
 */
export class OutputPipeline {
  readonly ffmpegBin: string;
  readonly ffprobeBin: string;
  readonly detector: EncoderDetector;
  readonly presets: EncoderPresetManager;
  readonly hardware: HardwareEncoderManager;
  readonly software: SoftwareEncoderManager;
  readonly videoEncoder: VideoEncoder;
  readonly audioEncoder: AudioEncoder;
  readonly muxer: MuxerManager;
  readonly files: RecordingFileManager;
  readonly recovery: OutputRecoveryManager;

  private readonly pipelines = new Map<OutputPipelineConfig['id'], ActivePipeline>();

  constructor(options: { ffmpegBin?: string; ffprobeBin?: string; recordingsDir: string }) {
    this.ffmpegBin = options.ffmpegBin ?? 'ffmpeg';
    this.ffprobeBin = options.ffprobeBin ?? 'ffprobe';
    this.detector = new EncoderDetector(this.ffmpegBin);
    this.presets = new EncoderPresetManager();
    this.hardware = new HardwareEncoderManager();
    this.software = new SoftwareEncoderManager();
    this.videoEncoder = new VideoEncoder(this.hardware, this.software);
    this.audioEncoder = new AudioEncoder();
    this.muxer = new MuxerManager(this.ffmpegBin);
    this.files = new RecordingFileManager(options.recordingsDir, this.ffprobeBin);
    this.recovery = new OutputRecoveryManager(this.ffmpegBin, this.ffprobeBin);
  }

  /**
   * Intelligent selection: Hardware matching codec -> Software fallback.
   * Never silently switches when explicit manual selection fails — always returns `notice`.
   */
  selectEncoder(video: VideoEncodingConfig): EncoderSelectionResult {
    const detected = this.detector.getCached().encoders;
    const hw = this.hardware.selectEncoder(video.codec, video.requestedEncoder, detected);
    if (hw) return hw;

    const failedExplicit =
      video.requestedEncoder !== 'auto'
        ? detected.find((e) => e.id === video.requestedEncoder)
        : undefined;
    const reason = failedExplicit
      ? `Encoder "${failedExplicit.name}" failed initialization (${failedExplicit.initError ?? 'unavailable'}).`
      : null;

    const sw = this.software.selectFallback(video.codec, video.requestedEncoder, detected, reason);
    if (sw) return sw;

    // Last-resort explicit libx264 descriptor if detection has not been run yet
    return {
      encoderId: 'libx264',
      vendor: 'software',
      hardwareAccelerated: false,
      usedFallback: video.requestedEncoder !== 'libx264',
      notice: reason ?? 'Using software libx264 (encoder detection not yet completed).',
    };
  }

  canShareEncodedPackets(a: OutputPipelineConfig, b: OutputPipelineConfig): boolean {
    return computeEncodingSignature(a.video) === computeEncodingSignature(b.video);
  }

  async startPipeline(
    config: OutputPipelineConfig,
    options?: { inputPath?: string }
  ): Promise<OutputPipelineStatus> {
    const existing = this.pipelines.get(config.id);
    if (existing && (existing.state === 'running' || existing.state === 'paused' || existing.state === 'starting')) {
      throw new Error(`Output pipeline "${config.id}" is already active.`);
    }

    // Validate container & codec compatibility
    const compat = this.muxer.validateCompatibility(
      config.container,
      config.video.codec,
      config.audioTracks.map((t) => t.codec)
    );
    if (!compat.ok) {
      throw new Error(compat.reason ?? 'Incompatible container/codec configuration.');
    }

    // Check disk writability & space for recording pipelines
    if (config.kind === 'recording') {
      const disk = this.files.checkDiskSpace();
      if (!disk.writable) {
        throw new Error(disk.permissionError ?? 'Recording directory is not writable.');
      }
      if (disk.totalBytes > 0 && disk.freeBytes < 100 * 1024 * 1024) {
        throw new Error('Insufficient disk space (< 100 MB free) to start recording.');
      }
      fs.mkdirSync(path.dirname(config.outputTarget), { recursive: true });
    }

    // Run detection lazily if never run before
    if (this.detector.getCached().encoders.length === 0) {
      await this.detector.detectAll();
    }

    const selection = this.selectEncoder(config.video);
    const sig = computeEncodingSignature(config.video);
    let sharedWithPipelineId: string | null = null;
    for (const [id, active] of this.pipelines.entries()) {
      if (id !== config.id && (active.state === 'running' || active.state === 'paused') && active.encodingSignature === sig) {
        sharedWithPipelineId = id;
        break;
      }
    }

    const inputPath = options?.inputPath ?? 'pipe:0';
    const args: string[] = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-stats',
      '-fflags',
      '+genpts+discardcorrupt',
      ...(inputPath === 'pipe:0' ? ['-probesize', '128k', '-analyzeduration', '1000000', '-thread_queue_size', '1024'] : []),
      '-i',
      inputPath,
      '-map',
      '0:v:0',
      ...this.videoEncoder.buildArgs(selection.encoderId, selection.hardwareAccelerated, config.video),
      ...this.audioEncoder.buildArgs(config.audioTracks),
      ...this.muxer.buildMuxerFlags(config.container),
      config.outputTarget,
    ];

    const stats = new EncoderStatistics(config.video.fps, 64);
    const entry: ActivePipeline = {
      config,
      state: 'starting',
      encoderUsed: selection.encoderId,
      fallbackNotice: selection.notice,
      sharedWithPipelineId,
      encodingSignature: sig,
      stats,
      proc: null,
      startedAt: new Date().toISOString(),
      startedAtMs: Date.now(),
      pausedAtMs: null,
      totalPausedMs: 0,
      lastError: null,
      exitPromise: null,
      stderrTail: '',
    };

    const proc = spawn(this.ffmpegBin, args, {
      shell: false,
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    entry.proc = proc;
    entry.state = 'running';

    proc.stdin.on('error', () => {
      // Ignore EPIPE during flush/shutdown.
    });
    proc.stderr.on('data', (chunk: Buffer) => {
      const txt = chunk.toString('utf8');
      entry.stderrTail = (entry.stderrTail + txt).slice(-4096);
      stats.ingestStderrChunk(txt);
    });

    entry.exitPromise = new Promise((resolve) => {
      proc.on('error', (err) => {
        entry.state = 'error';
        entry.lastError = err.message;
        resolve({ code: -1, stderr: err.message });
      });
      proc.on('close', (code) => {
        if (entry.state !== 'flushing' && code !== 0) {
          entry.state = 'error';
          entry.lastError = entry.stderrTail.trim().slice(-300) || `FFmpeg exited with code ${code}.`;
        } else {
          entry.state = 'stopped';
        }
        resolve({ code, stderr: entry.stderrTail });
      });
    });

    this.pipelines.set(config.id, entry);
    return this.toStatus(entry);
  }

  pausePipeline(id: OutputPipelineConfig['id']): OutputPipelineStatus {
    const entry = this.pipelines.get(id);
    if (!entry) throw new Error(`Pipeline not found: ${id}`);
    if (entry.state === 'running') {
      entry.state = 'paused';
      entry.pausedAtMs = Date.now();
    }
    return this.toStatus(entry);
  }

  resumePipeline(id: OutputPipelineConfig['id']): OutputPipelineStatus {
    const entry = this.pipelines.get(id);
    if (!entry) throw new Error(`Pipeline not found: ${id}`);
    if (entry.state === 'paused') {
      if (entry.pausedAtMs !== null) {
        entry.totalPausedMs += Date.now() - entry.pausedAtMs;
        entry.pausedAtMs = null;
      }
      entry.state = 'running';
    }
    return this.toStatus(entry);
  }

  writeChunk(id: OutputPipelineConfig['id'], chunk: Buffer | Uint8Array): boolean {
    const entry = this.pipelines.get(id);
    if (!entry || !entry.proc || entry.state !== 'running') return false;
    if (entry.proc.stdin.destroyed || !entry.proc.stdin.writable) return false;
    // Bounded queue backpressure (16 MB cap) prevents unbounded RAM growth on slow disks.
    entry.stats.recordQueueDepth(Math.ceil(entry.proc.stdin.writableLength / (256 * 1024)));
    if (entry.proc.stdin.writableLength > 16 * 1024 * 1024) {
      entry.stats.recordDroppedFrame();
      return false;
    }
    entry.proc.stdin.write(chunk);
    return true;
  }

  async stopPipeline(id: OutputPipelineConfig['id'], timeoutMs = 10_000): Promise<{
    ok: boolean;
    status: OutputPipelineStatus | null;
    stderr: string;
  }> {
    const entry = this.pipelines.get(id);
    if (!entry) return { ok: true, status: null, stderr: '' };

    entry.state = 'flushing';
    const proc = entry.proc;
    if (proc && !proc.stdin.destroyed) {
      try {
        proc.stdin.end();
      } catch {}
    }

    const waitExit = entry.exitPromise ?? Promise.resolve({ code: 0, stderr: '' });
    let timer: ReturnType<typeof setTimeout> | null = null;
    const outcome = await Promise.race([
      waitExit,
      new Promise<{ code: number | null; stderr: string }>((resolve) => {
        timer = setTimeout(() => {
          if (proc && proc.exitCode === null && proc.signalCode === null) {
            try {
              proc.kill('SIGTERM');
            } catch {}
            const hard = setTimeout(() => {
              if (proc.exitCode === null && proc.signalCode === null) {
                try {
                  proc.kill('SIGKILL');
                } catch {}
              }
            }, 2000);
            if (typeof hard.unref === 'function') hard.unref();
          }
          resolve({ code: -1, stderr: 'Pipeline flush timed out.' });
        }, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
    if (timer) clearTimeout(timer);

    const status = this.toStatus(entry);
    return {
      ok: outcome.code === 0,
      status,
      stderr: outcome.stderr,
    };
  }

  async waitForExit(id: OutputPipelineConfig['id']): Promise<{ code: number | null; stderr: string; status: OutputPipelineStatus | null }> {
    const entry = this.pipelines.get(id);
    if (!entry?.exitPromise) return { code: 0, stderr: '', status: entry ? this.toStatus(entry) : null };
    const res = await entry.exitPromise;
    return { ...res, status: this.toStatus(entry) };
  }

  listStatuses(): OutputPipelineStatus[] {
    return Array.from(this.pipelines.values()).map((e) => this.toStatus(e));
  }

  getActivePids(): number[] {
    const pids: number[] = [];
    for (const e of this.pipelines.values()) {
      if (e.proc && e.proc.exitCode === null && e.proc.signalCode === null && e.proc.pid) {
        pids.push(e.proc.pid);
      }
    }
    return pids;
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.pipelines.keys());
    await Promise.all(ids.map((id) => this.stopPipeline(id, 4000)));
  }

  private toStatus(entry: ActivePipeline): OutputPipelineStatus {
    const now = Date.now();
    const currentPause = entry.pausedAtMs !== null ? now - entry.pausedAtMs : 0;
    const totalPaused = entry.totalPausedMs + currentPause;
    const elapsed =
      entry.state === 'running' || entry.state === 'paused' || entry.state === 'flushing'
        ? Math.max(0, Math.floor((now - entry.startedAtMs - totalPaused) / 1000))
        : 0;
    const stats = entry.stats.getSnapshot();
    if (entry.config.kind === 'recording' && entry.config.outputTarget) {
      try {
        stats.bytesWritten = fs.statSync(entry.config.outputTarget).size;
      } catch {}
    }

    return {
      id: entry.config.id,
      label: entry.config.label,
      kind: entry.config.kind,
      state: entry.state,
      encoderUsed: entry.encoderUsed,
      encoderFallbackNotice: entry.fallbackNotice,
      sharedWithPipelineId: entry.sharedWithPipelineId,
      container: entry.config.container,
      outputTarget: entry.config.outputTarget,
      startedAt: entry.startedAt,
      elapsedSeconds: elapsed,
      pausedSeconds: Math.floor(totalPaused / 1000),
      pid: entry.proc?.pid ?? null,
      stats,
      lastError: entry.lastError,
    };
  }
}
