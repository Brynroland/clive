import type { PipelineStats, VideoFrame, VideoPixelFormat } from './types.ts';

export interface VideoFramePipelineOptions {
  capacityFrames?: number;
  maxMemoryBytes?: number;
  targetFps?: number;
}

/**
 * Bounded frame ring buffer with monotonic timestamp validation and
 * drop-oldest backpressure so slow downstream consumers never exhaust memory.
 */
export class VideoFramePipeline {
  private readonly capacityFrames: number;
  private readonly maxMemoryBytes: number;
  private targetFps: number;
  private readonly buffer: VideoFrame[] = [];
  private readonly listeners = new Set<(frame: VideoFrame) => void>();
  private bufferedBytes = 0;
  private nextSequence = 1;
  private lastPtsMs = -1;
  private totalPushed = 0;
  private totalConsumed = 0;
  private totalDropped = 0;
  private backpressureActive = false;

  constructor(options: VideoFramePipelineOptions = {}) {
    this.capacityFrames = Math.max(2, Math.min(60, Math.round(options.capacityFrames ?? 6)));
    this.maxMemoryBytes = Math.max(
      1024 * 1024,
      Math.round(options.maxMemoryBytes ?? 64 * 1024 * 1024)
    );
    this.targetFps = Math.max(1, Math.min(120, Math.round(options.targetFps ?? 30)));
  }

  setTargetFps(fps: number): void {
    this.targetFps = Math.max(1, Math.min(120, Math.round(fps)));
  }

  getTargetFps(): number {
    return this.targetFps;
  }

  acquireAndPush(input: {
    sourceId: string;
    width: number;
    height: number;
    pixelFormat: VideoPixelFormat;
    ptsMs?: number;
    data?: Uint8Array | null;
    gpuBacked?: boolean;
  }): VideoFrame {
    const acquiredAtMs = Date.now();
    const rawPts =
      typeof input.ptsMs === 'number' && Number.isFinite(input.ptsMs) ? input.ptsMs : acquiredAtMs;
    const minStepMs = 1000 / this.targetFps;
    // Enforce strictly monotonic presentation timestamps.
    const ptsMs =
      this.lastPtsMs >= 0 && rawPts <= this.lastPtsMs
        ? this.lastPtsMs + Math.max(0.5, minStepMs * 0.25)
        : rawPts;
    this.lastPtsMs = ptsMs;

    const data = input.data ?? null;
    const byteLength = data ? data.byteLength : 0;

    const frame: VideoFrame = {
      sequence: this.nextSequence++,
      sourceId: input.sourceId,
      width: Math.max(1, Math.round(input.width)),
      height: Math.max(1, Math.round(input.height)),
      pixelFormat: input.pixelFormat,
      ptsMs,
      acquiredAtMs,
      byteLength,
      gpuBacked: Boolean(input.gpuBacked),
      data,
    };

    // Drop oldest buffered frames when capacity or memory budget would be exceeded.
    let droppedForSpace = false;
    while (
      this.buffer.length > 0 &&
      (this.buffer.length >= this.capacityFrames ||
        (byteLength > 0 && this.bufferedBytes + byteLength > this.maxMemoryBytes))
    ) {
      const evicted = this.buffer.shift();
      if (evicted) {
        this.bufferedBytes = Math.max(0, this.bufferedBytes - evicted.byteLength);
        this.totalDropped += 1;
        droppedForSpace = true;
      }
    }
    this.backpressureActive = droppedForSpace;

    // Single oversized frame larger than total budget is dropped immediately to prevent OOM.
    if (byteLength > this.maxMemoryBytes) {
      this.totalDropped += 1;
      this.backpressureActive = true;
      return frame;
    }

    this.buffer.push(frame);
    this.bufferedBytes += byteLength;
    this.totalPushed += 1;

    for (const listener of this.listeners) {
      listener(frame);
    }
    return frame;
  }

  popOldest(): VideoFrame | null {
    const frame = this.buffer.shift() ?? null;
    if (frame) {
      this.bufferedBytes = Math.max(0, this.bufferedBytes - frame.byteLength);
      this.totalConsumed += 1;
    }
    if (this.buffer.length < Math.floor(this.capacityFrames * 0.75)) {
      this.backpressureActive = false;
    }
    return frame;
  }

  /**
   * Returns the latest frame whose PTS is <= targetPtsMs (frame synchronization).
   * Older superseded frames are released promptly.
   */
  getFrameAtOrBefore(targetPtsMs: number): VideoFrame | null {
    let chosenIdx = -1;
    for (let i = 0; i < this.buffer.length; i++) {
      if (this.buffer[i].ptsMs <= targetPtsMs) chosenIdx = i;
      else break;
    }
    if (chosenIdx < 0) return null;
    const chosen = this.buffer[chosenIdx];
    if (chosenIdx > 0) {
      const removed = this.buffer.splice(0, chosenIdx);
      for (const old of removed) {
        this.bufferedBytes = Math.max(0, this.bufferedBytes - old.byteLength);
        this.totalDropped += 1;
      }
    }
    return chosen;
  }

  peekLatest(): VideoFrame | null {
    return this.buffer.length > 0 ? this.buffer[this.buffer.length - 1] : null;
  }

  subscribe(listener: (frame: VideoFrame) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  clear(): void {
    this.buffer.length = 0;
    this.bufferedBytes = 0;
    this.backpressureActive = false;
  }

  getStats(): PipelineStats {
    return {
      capacityFrames: this.capacityFrames,
      maxMemoryBytes: this.maxMemoryBytes,
      bufferedFrames: this.buffer.length,
      bufferedBytes: this.bufferedBytes,
      totalPushed: this.totalPushed,
      totalConsumed: this.totalConsumed,
      totalDropped: this.totalDropped,
      lastPtsMs: this.lastPtsMs,
      backpressureActive: this.backpressureActive,
    };
  }
}
