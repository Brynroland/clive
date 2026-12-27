/**
 * Phase 7: AudioActivityDetector
 *
 * Separate from the main audio mixer — performs real RMS and Peak dBFS
 * measurement directly on actual Float32Array / Int16Array PCM microphone
 * sample buffers, with per-mic sensitivity, noise-floor rejection, hysteresis
 * (activation vs release threshold), and signal-loss detection. Works offline
 * with zero speech-recognition dependency.
 */

import type { MicActivityState, MicChannelConfig } from './../scenes/types.ts';

const MIN_DB = -96;

export function linearToDbfs(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 0.000015849) return MIN_DB;
  return Math.max(MIN_DB, Math.round(20 * Math.log10(linear) * 100) / 100);
}

export function measurePcmBuffer(samples: Float32Array | Int16Array): { rmsDb: number; peakDb: number } {
  const len = samples.length;
  if (len === 0) return { rmsDb: MIN_DB, peakDb: MIN_DB };
  const isInt16 = samples instanceof Int16Array;
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const norm = isInt16 ? samples[i] / 32768 : samples[i];
    const abs = Math.abs(norm);
    if (abs > peak) peak = abs;
    sumSq += norm * norm;
  }
  const rms = Math.sqrt(sumSq / len);
  return { rmsDb: linearToDbfs(rms), peakDb: linearToDbfs(peak) };
}

export class AudioActivityDetector {
  private readonly states = new Map<string, MicActivityState>();
  private readonly smoothedRms = new Map<string, number>();

  /**
   * Ingests a real PCM microphone buffer and returns updated activity state.
   */
  ingestSamples(
    config: MicChannelConfig,
    samples: Float32Array | Int16Array,
    nowMs: number = Date.now()
  ): MicActivityState {
    const { rmsDb, peakDb } = measurePcmBuffer(samples);
    return this.ingestLevels(config, rmsDb, peakDb, nowMs);
  }

  /**
   * Ingests measured dBFS levels (RMS + Peak) with smoothing, sensitivity offset,
   * noise rejection, and hysteresis evaluation.
   */
  ingestLevels(
    config: MicChannelConfig,
    rawRmsDb: number,
    rawPeakDb: number,
    nowMs: number = Date.now()
  ): MicActivityState {
    const adjustedRms = Math.max(MIN_DB, Math.min(0, rawRmsDb + (config.sensitivityGainDb || 0)));
    const adjustedPeak = Math.max(MIN_DB, Math.min(0, rawPeakDb + (config.sensitivityGainDb || 0)));

    // Simple exponential smoothing based on configured detection window
    const prevSmooth = this.smoothedRms.get(config.micId);
    const alpha = config.detectionWindowMs <= 50 ? 1 : Math.min(1, 50 / config.detectionWindowMs);
    const smoothRms = prevSmooth === undefined ? adjustedRms : prevSmooth + alpha * (adjustedRms - prevSmooth);
    this.smoothedRms.set(config.micId, Math.round(smoothRms * 100) / 100);

    const state = this.getOrCreateState(config.micId, nowMs);
    state.rmsDb = Math.round(smoothRms * 100) / 100;
    state.peakDb = Math.round(adjustedPeak * 100) / 100;
    state.lastSampleAt = nowMs;
    state.signalLost = false;

    // Enforce hysteresis invariant: release threshold must never exceed activation threshold
    const activateAt = config.activationThresholdDb;
    const releaseAt = Math.min(config.releaseThresholdDb, activateAt - 1);

    if (!config.enabled) {
      state.active = false;
      state.aboveThresholdSince = null;
      state.belowReleaseSince = null;
      return { ...state };
    }

    if (smoothRms >= activateAt) {
      state.aboveThresholdSince = state.aboveThresholdSince ?? nowMs;
      state.belowReleaseSince = null;
      state.active = true;
    } else if (smoothRms <= releaseAt) {
      state.belowReleaseSince = state.belowReleaseSince ?? nowMs;
      state.aboveThresholdSince = null;
      state.active = false;
    }
    // Between releaseAt and activateAt -> keep previous `state.active` (hysteresis band!)

    return { ...state };
  }

  /**
   * Detects microphones whose audio stream has gone silent/disconnected beyond `signalLossTimeoutMs`.
   */
  checkSignalLoss(configs: MicChannelConfig[], nowMs: number = Date.now()): MicActivityState[] {
    const out: MicActivityState[] = [];
    for (const cfg of configs) {
      const state = this.getOrCreateState(cfg.micId, nowMs);
      if (state.lastSampleAt > 0 && nowMs - state.lastSampleAt > cfg.signalLossTimeoutMs) {
        state.signalLost = true;
        state.active = false;
        state.rmsDb = MIN_DB;
        state.peakDb = MIN_DB;
      }
      out.push({ ...state });
    }
    return out;
  }

  getStates(configs: MicChannelConfig[]): MicActivityState[] {
    return configs.map((c) => {
      const st = this.states.get(c.micId);
      return st
        ? { ...st }
        : {
            micId: c.micId,
            rmsDb: MIN_DB,
            peakDb: MIN_DB,
            active: false,
            signalLost: false,
            lastSampleAt: 0,
            aboveThresholdSince: null,
            belowReleaseSince: null,
          };
    });
  }

  reset(): void {
    this.states.clear();
    this.smoothedRms.clear();
  }

  private getOrCreateState(micId: string, nowMs: number): MicActivityState {
    let st = this.states.get(micId);
    if (!st) {
      st = {
        micId,
        rmsDb: MIN_DB,
        peakDb: MIN_DB,
        active: false,
        signalLost: false,
        lastSampleAt: nowMs,
        aboveThresholdSince: null,
        belowReleaseSince: null,
      };
      this.states.set(micId, st);
    }
    return st;
  }
}
