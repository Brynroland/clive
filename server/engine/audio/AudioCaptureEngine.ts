import type { AudioCaptureManager } from '../AudioCaptureManager.ts';
import type { InputDeviceConfig } from '../types.ts';

interface ChannelRingBuffer {
  left: Float32Array;
  right: Float32Array;
  capacity: number;
  readIdx: number;
  writeIdx: number;
  count: number;
  underruns: number;
  overruns: number;
}

/**
 * Non-blocking per-channel Float32 stereo capture ring buffer engine.
 * Decouples OS/FFmpeg capture threads from the real-time mixer callback so
 * audio processing never blocks on I/O or allocation.
 */
export class AudioCaptureEngine {
  private readonly captureManager: AudioCaptureManager | null;
  private readonly buffers = new Map<string, ChannelRingBuffer>();
  private readonly defaultCapacity: number;
  private totalUnderruns = 0;
  private totalOverruns = 0;

  constructor(options?: { captureManager?: AudioCaptureManager | null; capacitySamples?: number }) {
    this.captureManager = options?.captureManager ?? null;
    this.defaultCapacity = Math.max(4096, options?.capacitySamples ?? 48000); // 1s @ 48 kHz
  }

  ensureBuffer(channelId: string): void {
    if (this.buffers.has(channelId)) return;
    this.buffers.set(channelId, {
      left: new Float32Array(this.defaultCapacity),
      right: new Float32Array(this.defaultCapacity),
      capacity: this.defaultCapacity,
      readIdx: 0,
      writeIdx: 0,
      count: 0,
      underruns: 0,
      overruns: 0,
    });
  }

  removeBuffer(channelId: string): void {
    this.buffers.delete(channelId);
  }

  /**
   * Pushes stereo Float32 samples into the channel's lock-free ring buffer.
   * On overflow, drops oldest samples (overrun counter incremented) rather than blocking.
   */
  pushStereoBlock(channelId: string, left: Float32Array, right: Float32Array): void {
    let rb = this.buffers.get(channelId);
    if (!rb) {
      this.ensureBuffer(channelId);
      rb = this.buffers.get(channelId)!;
    }
    const n = Math.min(left.length, right.length);
    for (let i = 0; i < n; i++) {
      if (rb.count === rb.capacity) {
        // Drop oldest sample to prevent unbounded latency growth
        rb.readIdx = (rb.readIdx + 1) % rb.capacity;
        rb.count--;
        rb.overruns++;
        this.totalOverruns++;
      }
      rb.left[rb.writeIdx] = left[i];
      rb.right[rb.writeIdx] = right[i];
      rb.writeIdx = (rb.writeIdx + 1) % rb.capacity;
      rb.count++;
    }
  }

  /**
   * Pulls exactly outLeft.length frames into pre-allocated output arrays.
   * Zero-fills on underrun (counter incremented) without blocking.
   */
  pullStereoBlock(channelId: string, outLeft: Float32Array, outRight: Float32Array): boolean {
    const rb = this.buffers.get(channelId);
    const n = Math.min(outLeft.length, outRight.length);
    if (!rb || rb.count < n) {
      if (rb) {
        let i = 0;
        while (i < rb.count && i < n) {
          outLeft[i] = rb.left[rb.readIdx];
          outRight[i] = rb.right[rb.readIdx];
          rb.readIdx = (rb.readIdx + 1) % rb.capacity;
          i++;
        }
        rb.count = 0;
        if (i < n) {
          for (let j = i; j < n; j++) {
            outLeft[j] = 0;
            outRight[j] = 0;
          }
          rb.underruns++;
          this.totalUnderruns++;
        }
      } else {
        outLeft.fill(0);
        outRight.fill(0);
      }
      return false;
    }
    for (let i = 0; i < n; i++) {
      outLeft[i] = rb.left[rb.readIdx];
      outRight[i] = rb.right[rb.readIdx];
      rb.readIdx = (rb.readIdx + 1) % rb.capacity;
    }
    rb.count -= n;
    return true;
  }

  getBufferedSamples(channelId: string): number {
    return this.buffers.get(channelId)?.count ?? 0;
  }

  getStats(): { totalUnderruns: number; totalOverruns: number; activeBuffers: number } {
    return {
      totalUnderruns: this.totalUnderruns,
      totalOverruns: this.totalOverruns,
      activeBuffers: this.buffers.size,
    };
  }

  async startHardwareCapture(config: InputDeviceConfig): Promise<void> {
    if (!this.captureManager) {
      throw new Error('AudioCaptureManager is not attached.');
    }
    this.ensureBuffer(config.id);
    await this.captureManager.startCapture(config);
  }

  async stopHardwareCapture(inputId: string): Promise<void> {
    this.removeBuffer(inputId);
    if (this.captureManager) {
      await this.captureManager.stopCapture(inputId);
    }
  }
}
