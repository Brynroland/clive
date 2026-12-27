import crypto from 'node:crypto';
import type { EncoderManager } from './EncoderManager.ts';
import type {
  StreamingLifecycleState,
  StreamingStartOptions,
  StreamingStatusSnapshot,
} from './types.ts';

function sanitizeStreamTarget(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname ? '/[stream]' : ''}`;
  } catch {
    return '[invalid-url]';
  }
}

/**
 * Manages live streaming output independently from RecordingManager.
 * Always enforces CBR and a 2-second keyframe interval by default.
 */
export class StreamingManager {
  private readonly encoderManager: EncoderManager;
  private state: StreamingLifecycleState = 'idle';
  private sessionId: string | null = null;
  private protocol: 'rtmp' | 'rtmps' | 'srt' | null = null;
  private sanitizedTarget: string | null = null;
  private startedAtMs = 0;
  private lastError: string | null = null;
  private readonly onStateChange: (snapshot: StreamingStatusSnapshot) => void;

  constructor(options: {
    encoderManager: EncoderManager;
    onStateChange?: (snapshot: StreamingStatusSnapshot) => void;
  }) {
    this.encoderManager = options.encoderManager;
    this.onStateChange = options.onStateChange ?? (() => undefined);
  }

  getStatus(): StreamingStatusSnapshot {
    const enc = this.sessionId ? this.encoderManager.getSessionSnapshot(this.sessionId) : null;
    return {
      state: this.state,
      sessionId: this.sessionId,
      protocol: this.protocol,
      sanitizedTarget: this.sanitizedTarget,
      encoder: enc?.encoderName ?? null,
      elapsedSeconds:
        this.state === 'live' || this.state === 'connecting'
          ? Math.max(0, Math.floor((Date.now() - this.startedAtMs) / 1000))
          : 0,
      fps: enc?.stats.fps ?? 0,
      bitrateKbps: enc?.stats.bitrateKbps ?? 0,
      droppedFrames: enc?.stats.droppedFrames ?? 0,
      pid: enc?.pid ?? null,
      lastError: this.lastError,
    };
  }

  startStream(options: StreamingStartOptions): StreamingStatusSnapshot {
    if (this.state === 'live' || this.state === 'connecting') {
      throw new Error('A stream is already active.');
    }
    const targetUrl = options.targetUrl.trim();
    if (!/^(rtmps?|srt):\/\//i.test(targetUrl)) {
      throw new Error('Stream target must use rtmp://, rtmps://, or srt://.');
    }

    const sessionId = `str-${crypto.randomUUID().slice(0, 8)}`;
    this.sessionId = sessionId;
    this.protocol = options.protocol;
    this.sanitizedTarget = sanitizeStreamTarget(targetUrl);
    this.startedAtMs = Date.now();
    this.lastError = null;
    this.state = 'connecting';
    this.emit();

    try {
      this.encoderManager.startSession({
        id: sessionId,
        purpose: 'streaming',
        requestedEncoder: options.encoder ?? 'auto',
        codec: 'h264',
        width: Math.max(320, Math.round(options.width ?? 1920)),
        height: Math.max(180, Math.round(options.height ?? 1080)),
        fps: options.fps === 60 ? 60 : 30,
        rateControl: 'cbr',
        bitrateKbps: Math.max(500, Math.min(25_000, Math.round(options.bitrateKbps ?? 4500))),
        qualityLevel: 20,
        keyframeIntervalSeconds: Math.max(1, Math.min(4, Math.round(options.keyframeIntervalSeconds ?? 2))),
        profile: 'high',
        targetUsage: 'tu4',
        latency: 'low',
        bFrames: 2,
        presetMode: 'automatic-performance',
        audioCodec: 'aac',
        audioBitrateKbps: Math.max(64, Math.min(320, Math.round(options.audioBitrateKbps ?? 160))),
        audioSampleRate: 48000,
        audioChannels: 2,
        container: options.protocol === 'srt' ? 'mpegts' : 'flv',
        outputTarget: targetUrl,
        inputPath: options.inputPath,
      });
      this.state = 'live';
      this.emit();
    } catch (err) {
      this.state = 'error';
      this.lastError = err instanceof Error ? err.message : String(err);
      this.sessionId = null;
      this.emit();
    }

    return this.getStatus();
  }

  writeMediaChunk(chunk: Buffer | Uint8Array): boolean {
    if (this.state !== 'live' || !this.sessionId) return false;
    return this.encoderManager.writeChunk(this.sessionId, chunk);
  }

  async stopStream(): Promise<StreamingStatusSnapshot> {
    if (!this.sessionId) return this.getStatus();
    const id = this.sessionId;
    this.state = 'stopping';
    this.emit();
    await this.encoderManager.flushAndStop(id, 5000);
    this.sessionId = null;
    this.state = 'idle';
    this.emit();
    return this.getStatus();
  }

  private emit(): void {
    this.onStateChange(this.getStatus());
  }
}
