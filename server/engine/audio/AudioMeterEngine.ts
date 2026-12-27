import { FLOOR_DB, clamp, linearToDb, type AudioMeterSnapshot } from './types.ts';

interface MeterState {
  peakLeftDb: number;
  peakRightDb: number;
  rmsLeftDb: number;
  rmsRightDb: number;
  peakHoldLeftDb: number;
  peakHoldRightDb: number;
  holdLeftRemainingSec: number;
  holdRightRemainingSec: number;
  clipLeftRemainingSec: number;
  clipRightRemainingSec: number;
  clipCount: number;
}

/**
 * Allocation-free stereo Peak / RMS / Clip / Peak-Hold meter engine.
 * Calculates true sample-domain levels directly from Float32 PCM buffers.
 */
export class AudioMeterEngine {
  private readonly states = new Map<string, MeterState>();
  private decayDbPerSec: number;
  private peakHoldSec: number;
  private readonly clipHoldSec = 1.5;

  constructor(options?: { decayDbPerSec?: number; peakHoldMs?: number }) {
    this.decayDbPerSec = clamp(options?.decayDbPerSec ?? 24, 3, 96);
    this.peakHoldSec = clamp((options?.peakHoldMs ?? 1500) / 1000, 0.2, 10);
  }

  setDecayDbPerSec(dbPerSec: number): void {
    this.decayDbPerSec = clamp(dbPerSec, 3, 96);
  }

  getDecayDbPerSec(): number {
    return this.decayDbPerSec;
  }

  setPeakHoldMs(ms: number): void {
    this.peakHoldSec = clamp(ms / 1000, 0.2, 10);
  }

  getPeakHoldMs(): number {
    return Math.round(this.peakHoldSec * 1000);
  }

  ensure(id: string): void {
    if (!this.states.has(id)) {
      this.states.set(id, {
        peakLeftDb: FLOOR_DB,
        peakRightDb: FLOOR_DB,
        rmsLeftDb: FLOOR_DB,
        rmsRightDb: FLOOR_DB,
        peakHoldLeftDb: FLOOR_DB,
        peakHoldRightDb: FLOOR_DB,
        holdLeftRemainingSec: 0,
        holdRightRemainingSec: 0,
        clipLeftRemainingSec: 0,
        clipRightRemainingSec: 0,
        clipCount: 0,
      });
    }
  }

  remove(id: string): void {
    this.states.delete(id);
  }

  resetClip(id: string): void {
    const st = this.states.get(id);
    if (!st) return;
    st.clipLeftRemainingSec = 0;
    st.clipRightRemainingSec = 0;
    st.clipCount = 0;
  }

  /**
   * Real-time safe block meter update: zero heap allocation after ensure(id).
   */
  processBlock(id: string, left: Float32Array, right: Float32Array, sampleRate: number): void {
    let st = this.states.get(id);
    if (!st) {
      this.ensure(id);
      st = this.states.get(id)!;
    }

    const n = Math.min(left.length, right.length);
    if (n === 0 || sampleRate <= 0) return;

    let maxL = 0;
    let maxR = 0;
    let sumSqL = 0;
    let sumSqR = 0;
    let clippedL = false;
    let clippedR = false;

    for (let i = 0; i < n; i++) {
      const sL = left[i];
      const sR = right[i];
      const aL = sL < 0 ? -sL : sL;
      const aR = sR < 0 ? -sR : sR;
      if (aL > maxL) maxL = aL;
      if (aR > maxR) maxR = aR;
      sumSqL += sL * sL;
      sumSqR += sR * sR;
      if (aL >= 0.999) clippedL = true;
      if (aR >= 0.999) clippedR = true;
    }

    const dtSec = n / sampleRate;
    const decay = this.decayDbPerSec * dtSec;
    const blockPeakLDb = linearToDb(maxL);
    const blockPeakRDb = linearToDb(maxR);
    const blockRmsLDb = linearToDb(Math.sqrt(sumSqL / n));
    const blockRmsRDb = linearToDb(Math.sqrt(sumSqR / n));

    st.peakLeftDb = blockPeakLDb >= st.peakLeftDb ? blockPeakLDb : Math.max(FLOOR_DB, st.peakLeftDb - decay);
    st.peakRightDb = blockPeakRDb >= st.peakRightDb ? blockPeakRDb : Math.max(FLOOR_DB, st.peakRightDb - decay);
    st.rmsLeftDb = blockRmsLDb >= st.rmsLeftDb ? blockRmsLDb : Math.max(FLOOR_DB, st.rmsLeftDb - decay * 0.75);
    st.rmsRightDb = blockRmsRDb >= st.rmsRightDb ? blockRmsRDb : Math.max(FLOOR_DB, st.rmsRightDb - decay * 0.75);

    if (blockPeakLDb >= st.peakHoldLeftDb) {
      st.peakHoldLeftDb = blockPeakLDb;
      st.holdLeftRemainingSec = this.peakHoldSec;
    } else if (st.holdLeftRemainingSec > 0) {
      st.holdLeftRemainingSec -= dtSec;
    } else {
      st.peakHoldLeftDb = Math.max(st.peakLeftDb, st.peakHoldLeftDb - decay * 0.6);
    }

    if (blockPeakRDb >= st.peakHoldRightDb) {
      st.peakHoldRightDb = blockPeakRDb;
      st.holdRightRemainingSec = this.peakHoldSec;
    } else if (st.holdRightRemainingSec > 0) {
      st.holdRightRemainingSec -= dtSec;
    } else {
      st.peakHoldRightDb = Math.max(st.peakRightDb, st.peakHoldRightDb - decay * 0.6);
    }

    if (clippedL) {
      st.clipLeftRemainingSec = this.clipHoldSec;
      st.clipCount++;
    } else if (st.clipLeftRemainingSec > 0) {
      st.clipLeftRemainingSec = Math.max(0, st.clipLeftRemainingSec - dtSec);
    }

    if (clippedR) {
      st.clipRightRemainingSec = this.clipHoldSec;
      st.clipCount++;
    } else if (st.clipRightRemainingSec > 0) {
      st.clipRightRemainingSec = Math.max(0, st.clipRightRemainingSec - dtSec);
    }
  }

  getSnapshot(id: string): AudioMeterSnapshot {
    const st = this.states.get(id);
    if (!st) {
      return {
        peakLeftDb: FLOOR_DB,
        peakRightDb: FLOOR_DB,
        rmsLeftDb: FLOOR_DB,
        rmsRightDb: FLOOR_DB,
        peakHoldLeftDb: FLOOR_DB,
        peakHoldRightDb: FLOOR_DB,
        clipLeft: false,
        clipRight: false,
        clipCount: 0,
      };
    }
    return {
      peakLeftDb: st.peakLeftDb,
      peakRightDb: st.peakRightDb,
      rmsLeftDb: st.rmsLeftDb,
      rmsRightDb: st.rmsRightDb,
      peakHoldLeftDb: st.peakHoldLeftDb,
      peakHoldRightDb: st.peakHoldRightDb,
      clipLeft: st.clipLeftRemainingSec > 0,
      clipRight: st.clipRightRemainingSec > 0,
      clipCount: st.clipCount,
    };
  }
}
