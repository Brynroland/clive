import { clamp } from './types.ts';

interface DelayLineState {
  left: Float32Array;
  right: Float32Array;
  writeIdx: number;
  capacity: number;
  delayMs: number;
  sampleRate: number;
}

/**
 * Timestamp-based audio sync delay and long-duration drift tracker/compensator.
 * Supports positive sample delays (0..1000 ms) directly inside the audio path
 * and tracks negative offsets (-500..0 ms) so video composition can delay video
 * to match audio cleanly.
 */
export class AudioSyncManager {
  private readonly lines = new Map<string, DelayLineState>();
  private readonly sampleRate: number;
  private readonly maxDelaySamples: number;
  private startTimestampMs: number | null = null;
  private totalSamplesProcessed = 0;
  private measuredDriftMs = 0;
  private measuredDriftPpm = 0;

  constructor(sampleRate = 48000, maxDelayMs = 1000) {
    this.sampleRate = sampleRate;
    this.maxDelaySamples = Math.max(1024, Math.ceil((maxDelayMs / 1000) * sampleRate));
  }

  ensureChannel(id: string, delayMs = 0): void {
    const existing = this.lines.get(id);
    if (existing) {
      existing.delayMs = clamp(delayMs, -500, 1000);
      return;
    }
    this.lines.set(id, {
      left: new Float32Array(this.maxDelaySamples),
      right: new Float32Array(this.maxDelaySamples),
      writeIdx: 0,
      capacity: this.maxDelaySamples,
      delayMs: clamp(delayMs, -500, 1000),
      sampleRate: this.sampleRate,
    });
  }

  setChannelOffsetMs(id: string, offsetMs: number): number {
    const clamped = clamp(offsetMs, -500, 1000);
    this.ensureChannel(id, clamped);
    return clamped;
  }

  getRecommendedVideoDelayMs(channelOffsetsMs: number[]): number {
    let minNegative = 0;
    for (const ms of channelOffsetsMs) {
      if (ms < minNegative) minNegative = ms;
    }
    return Math.abs(minNegative);
  }

  removeChannel(id: string): void {
    this.lines.delete(id);
  }

  /**
   * Applies real sample-domain delay in-place with zero heap allocation.
   * For negative offsets, audio passes immediately and getRecommendedVideoDelayMs()
   * reports the matching video alignment delay.
   */
  processDelayInPlace(id: string, left: Float32Array, right: Float32Array): void {
    const st = this.lines.get(id);
    if (!st || st.delayMs <= 0.1) return;

    const delaySamples = Math.min(
      st.capacity - 1,
      Math.max(0, Math.round((st.delayMs / 1000) * st.sampleRate))
    );
    if (delaySamples === 0) return;

    const n = Math.min(left.length, right.length);
    for (let i = 0; i < n; i++) {
      const readIdx = (st.writeIdx - delaySamples + st.capacity) % st.capacity;
      const outL = st.left[readIdx];
      const outR = st.right[readIdx];
      st.left[st.writeIdx] = left[i];
      st.right[st.writeIdx] = right[i];
      left[i] = outL;
      right[i] = outR;
      st.writeIdx = (st.writeIdx + 1) % st.capacity;
    }
  }

  /**
   * Records monotonic wall-clock vs sample-clock position to compute real drift (ms & ppm).
   */
  recordClockTick(samplesInBlock: number, wallNowMs: number): void {
    if (this.startTimestampMs === null) {
      this.startTimestampMs = wallNowMs;
      this.totalSamplesProcessed = 0;
      this.measuredDriftMs = 0;
      this.measuredDriftPpm = 0;
    }
    this.totalSamplesProcessed += samplesInBlock;
    const elapsedWallMs = wallNowMs - this.startTimestampMs;
    if (elapsedWallMs >= 1000) {
      const expectedSamples = (elapsedWallMs / 1000) * this.sampleRate;
      const sampleDiff = this.totalSamplesProcessed - expectedSamples;
      this.measuredDriftMs = (sampleDiff / this.sampleRate) * 1000;
      this.measuredDriftPpm = (sampleDiff / Math.max(1, expectedSamples)) * 1_000_000;
    }
  }

  resetClock(): void {
    this.startTimestampMs = null;
    this.totalSamplesProcessed = 0;
    this.measuredDriftMs = 0;
    this.measuredDriftPpm = 0;
  }

  getDriftStats(): { driftMs: number; driftPpm: number; totalSamplesProcessed: number } {
    return {
      driftMs: Number(this.measuredDriftMs.toFixed(2)),
      driftPpm: Number(this.measuredDriftPpm.toFixed(1)),
      totalSamplesProcessed: this.totalSamplesProcessed,
    };
  }
}
