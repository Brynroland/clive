/**
 * Non-blocking stereo playback/monitoring ring buffer decoupling real-time
 * mix output from OS audio output devices.
 */
export class AudioPlaybackEngine {
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  private readonly capacity: number;
  private readIdx = 0;
  private writeIdx = 0;
  private count = 0;
  private underruns = 0;
  private overruns = 0;

  constructor(capacitySamples = 16384) {
    this.capacity = Math.max(1024, capacitySamples);
    this.left = new Float32Array(this.capacity);
    this.right = new Float32Array(this.capacity);
  }

  pushBlock(srcLeft: Float32Array, srcRight: Float32Array): void {
    const n = Math.min(srcLeft.length, srcRight.length);
    for (let i = 0; i < n; i++) {
      if (this.count === this.capacity) {
        this.readIdx = (this.readIdx + 1) % this.capacity;
        this.count--;
        this.overruns++;
      }
      this.left[this.writeIdx] = srcLeft[i];
      this.right[this.writeIdx] = srcRight[i];
      this.writeIdx = (this.writeIdx + 1) % this.capacity;
      this.count++;
    }
  }

  pullBlock(dstLeft: Float32Array, dstRight: Float32Array): boolean {
    const n = Math.min(dstLeft.length, dstRight.length);
    if (this.count < n) {
      let i = 0;
      while (i < this.count && i < n) {
        dstLeft[i] = this.left[this.readIdx];
        dstRight[i] = this.right[this.readIdx];
        this.readIdx = (this.readIdx + 1) % this.capacity;
        i++;
      }
      this.count = 0;
      for (let j = i; j < n; j++) {
        dstLeft[j] = 0;
        dstRight[j] = 0;
      }
      this.underruns++;
      return false;
    }
    for (let i = 0; i < n; i++) {
      dstLeft[i] = this.left[this.readIdx];
      dstRight[i] = this.right[this.readIdx];
      this.readIdx = (this.readIdx + 1) % this.capacity;
    }
    this.count -= n;
    return true;
  }

  clear(): void {
    this.readIdx = 0;
    this.writeIdx = 0;
    this.count = 0;
  }

  getStats(): { bufferedSamples: number; underruns: number; overruns: number } {
    return {
      bufferedSamples: this.count,
      underruns: this.underruns,
      overruns: this.overruns,
    };
  }
}
