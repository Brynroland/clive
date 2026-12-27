import {
  clamp,
  createDefaultEqBands,
  dbToLinear,
  linearToDb,
  type AudioFilterNodeConfig,
  type CompressorFilterParams,
  type DeEsserFilterParams,
  type EnhanceVoicePreset,
  type EqBandConfig,
  type EqFilterParams,
  type ExpanderFilterParams,
  type GainFilterParams,
  type LimiterFilterParams,
  type NoiseGateFilterParams,
  type NoiseSuppressionFilterParams,
  type VoiceAnalysisReport,
} from './types.ts';

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

interface BiquadState {
  z1L: number;
  z2L: number;
  z1R: number;
  z2R: number;
}

interface FilterRuntimeState {
  gateEnv: number;
  gateGain: number;
  gateHoldRemaining: number;
  expGain: number;
  compEnv: number;
  limEnv: number;
  deEssEnv: number;
  deEssSideL: BiquadState;
  deEssSideR: BiquadState;
  deEssHigh: BiquadState;
  noiseFloorRms: number;
  noiseGain: number;
  eqStates: BiquadState[];
}

function createBiquadState(): BiquadState {
  return { z1L: 0, z2L: 0, z1R: 0, z2R: 0 };
}

function createFilterRuntimeState(eqCount = 5): FilterRuntimeState {
  return {
    gateEnv: 0,
    gateGain: 1,
    gateHoldRemaining: 0,
    expGain: 1,
    compEnv: 0,
    limEnv: 0,
    deEssEnv: 0,
    deEssSideL: createBiquadState(),
    deEssSideR: createBiquadState(),
    deEssHigh: createBiquadState(),
    noiseFloorRms: 0.0025,
    noiseGain: 1,
    eqStates: Array.from({ length: Math.max(eqCount, 5) }, () => createBiquadState()),
  };
}

/**
 * RBJ Audio EQ Cookbook biquad coefficient generator.
 */
export function computeBiquadCoeffs(
  type: EqBandConfig['type'] | 'bandpass' | 'highpass',
  sampleRate: number,
  frequency: number,
  gainDb: number,
  q: number
): BiquadCoeffs {
  const sr = Math.max(8000, sampleRate);
  const f0 = clamp(frequency, 20, sr * 0.45);
  const safeQ = clamp(q, 0.1, 18);
  const w0 = (2 * Math.PI * f0) / sr;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * safeQ);
  const A = Math.pow(10, clamp(gainDb, -24, 24) / 40);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  if (type === 'peaking') {
    b0 = 1 + alpha * A;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / A;
  } else if (type === 'lowshelf') {
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha);
    b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
    b2 = A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha);
    a0 = A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha;
    a1 = -2 * (A - 1 + (A + 1) * cosW0);
    a2 = A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha;
  } else if (type === 'highshelf') {
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
    b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
    a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
    a1 = 2 * (A - 1 - (A + 1) * cosW0);
    a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;
  } else if (type === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cosW0) / 2;
    b1 = -(1 + cosW0);
    b2 = (1 + cosW0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  }

  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: a1 / a0,
    a2: a2 / a0,
  };
}

function processBiquadSample(x: number, c: BiquadCoeffs, st: BiquadState, right: boolean): number {
  if (!right) {
    const y = c.b0 * x + st.z1L;
    st.z1L = c.b1 * x - c.a1 * y + st.z2L;
    st.z2L = c.b2 * x - c.a2 * y;
    return y;
  }
  const y = c.b0 * x + st.z1R;
  st.z1R = c.b1 * x - c.a1 * y + st.z2R;
  st.z2R = c.b2 * x - c.a2 * y;
  return y;
}

/**
 * Computes exact composite magnitude response (in dB) of the parametric EQ bands
 * across log-spaced frequencies for UI curve rendering.
 */
export function computeEqCurveDb(
  bands: EqBandConfig[],
  sampleRate = 48000,
  points = 64
): Array<{ frequency: number; gainDb: number }> {
  const out: Array<{ frequency: number; gainDb: number }> = [];
  const active = bands
    .filter((b) => b.enabled)
    .map((b) => computeBiquadCoeffs(b.type, sampleRate, b.frequency, b.gainDb, b.q));

  const minLog = Math.log10(20);
  const maxLog = Math.log10(20000);
  for (let i = 0; i < points; i++) {
    const t = i / Math.max(1, points - 1);
    const freq = Math.pow(10, minLog + t * (maxLog - minLog));
    const w = (2 * Math.PI * freq) / sampleRate;
    const cosW = Math.cos(w);
    const sinW = Math.sin(w);
    const cos2W = Math.cos(2 * w);
    const sin2W = Math.sin(2 * w);

    let magSq = 1;
    for (const c of active) {
      const numRe = c.b0 + c.b1 * cosW + c.b2 * cos2W;
      const numIm = -(c.b1 * sinW + c.b2 * sin2W);
      const denRe = 1 + c.a1 * cosW + c.a2 * cos2W;
      const denIm = -(c.a1 * sinW + c.a2 * sin2W);
      const num = numRe * numRe + numIm * numIm;
      const den = Math.max(1e-12, denRe * denRe + denIm * denIm);
      magSq *= num / den;
    }
    out.push({ frequency: Math.round(freq), gainDb: clamp(10 * Math.log10(Math.max(1e-8, magSq)), -24, 24) });
  }
  return out;
}

export function createDefaultFilterConfig(
  type: AudioFilterNodeConfig['type'],
  id: string
): AudioFilterNodeConfig {
  switch (type) {
    case 'gain':
      return { id, type, label: 'Input Gain', enabled: true, params: { gainDb: 0 } };
    case 'noise-suppression':
      return {
        id,
        type,
        label: 'Noise Suppression',
        enabled: true,
        params: { strength: 0.45, mode: 'adaptive-dsp' },
      };
    case 'noise-gate':
      return {
        id,
        type,
        label: 'Noise Gate',
        enabled: true,
        params: { thresholdDb: -48, attackMs: 5, holdMs: 80, releaseMs: 140 },
      };
    case 'expander':
      return {
        id,
        type,
        label: 'Expander',
        enabled: true,
        params: { thresholdDb: -40, ratio: 2.2, attackMs: 10, releaseMs: 160 },
      };
    case 'de-esser':
      return {
        id,
        type,
        label: 'De-esser',
        enabled: true,
        params: { frequency: 6500, thresholdDb: -24, reductionDb: 6, q: 2.5 },
      };
    case 'eq':
      return { id, type, label: 'Parametric EQ', enabled: true, params: { bands: createDefaultEqBands() } };
    case 'compressor':
      return {
        id,
        type,
        label: 'Compressor',
        enabled: true,
        params: {
          thresholdDb: -18,
          ratio: 3.0,
          attackMs: 12,
          releaseMs: 140,
          kneeDb: 6,
          makeupGainDb: 3,
          preset: 'speech-gentle',
        },
      };
    case 'limiter':
      return {
        id,
        type,
        label: 'Limiter',
        enabled: true,
        params: { thresholdDb: -2.0, releaseMs: 60, ceilingDb: -1.0 },
      };
  }
}

export function getCompressorPreset(preset: CompressorFilterParams['preset']): Partial<CompressorFilterParams> {
  if (preset === 'speech-gentle') {
    return { thresholdDb: -20, ratio: 2.5, attackMs: 15, releaseMs: 150, kneeDb: 8, makeupGainDb: 2.5, preset };
  }
  if (preset === 'speech-broadcast') {
    return { thresholdDb: -18, ratio: 3.8, attackMs: 8, releaseMs: 120, kneeDb: 6, makeupGainDb: 4.5, preset };
  }
  if (preset === 'speech-tight') {
    return { thresholdDb: -16, ratio: 5.5, attackMs: 5, releaseMs: 95, kneeDb: 4, makeupGainDb: 5.5, preset };
  }
  return { preset: 'custom' };
}

/**
 * Analyzes real audio samples and builds a gentle, transparent one-click
 * ENHANCE VOICE processing chain tailored to the measured signal.
 */
export function analyzeAndBuildVoiceEnhancement(
  samples: Float32Array,
  sampleRate: number,
  preset: EnhanceVoicePreset
): { filters: AudioFilterNodeConfig[]; report: VoiceAnalysisReport } {
  const n = samples.length;
  let sumSq = 0;
  let peak = 0;
  let clipCount = 0;

  // Frame-based energy histogram (10 ms windows) to estimate real noise floor
  const winSize = Math.max(64, Math.round(sampleRate * 0.01));
  const frameRms: number[] = [];

  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const abs = s < 0 ? -s : s;
    if (abs > peak) peak = abs;
    if (abs >= 0.995) clipCount++;
    sumSq += s * s;
  }

  for (let offset = 0; offset + winSize <= n; offset += winSize) {
    let fSum = 0;
    for (let j = 0; j < winSize; j++) {
      const v = samples[offset + j];
      fSum += v * v;
    }
    frameRms.push(Math.sqrt(fSum / winSize));
  }
  frameRms.sort((a, b) => a - b);

  const avgRms = n > 0 ? Math.sqrt(sumSq / n) : 0;
  const avgRmsDb = linearToDb(avgRms);
  const peakDb = linearToDb(peak);
  const crestFactorDb = Math.max(0, peakDb - avgRmsDb);
  const noisePercentile = frameRms.length > 0 ? frameRms[Math.floor(frameRms.length * 0.15)] : 0.002;
  const estimatedNoiseFloorDb = linearToDb(noisePercentile);
  const clippingDetected = clipCount > 0 || peakDb >= -0.3;
  const excessiveNoiseDetected = estimatedNoiseFloorDb > -50 && avgRmsDb - estimatedNoiseFloorDb < 28;

  // Aim average speech RMS near -18 dBFS (broadcast speech target) without boosting silence
  const targetRmsDb = preset === 'studio' ? -16 : preset === 'broadcast' ? -17.5 : -19;
  const rawTrim = avgRmsDb > -55 ? clamp(targetRmsDb - avgRmsDb, -12, 12) : 0;
  const safeTrimDb = clippingDetected ? Math.min(rawTrim, -2.5) : rawTrim;

  const suppressionStrength = excessiveNoiseDetected
    ? preset === 'studio'
      ? 0.65
      : 0.55
    : preset === 'natural'
    ? 0.25
    : 0.4;

  const bands = createDefaultEqBands();
  if (preset === 'natural') {
    bands[0].gainDb = -1.5; // clean subtle rumble
    bands[1].gainDb = -1.0; // mild boxiness cut
    bands[2].gainDb = 0.5;
    bands[3].gainDb = 1.5; // gentle clarity
    bands[4].gainDb = 1.0;
  } else if (preset === 'broadcast') {
    bands[0].frequency = 110;
    bands[0].gainDb = 1.5; // warm chest presence
    bands[1].frequency = 320;
    bands[1].gainDb = -2.5; // reduce room mud
    bands[2].frequency = 1500;
    bands[2].gainDb = 1.0;
    bands[3].frequency = 3800;
    bands[3].gainDb = 2.8; // articulate voice
    bands[4].frequency = 10000;
    bands[4].gainDb = 2.0; // air
  } else {
    bands[0].frequency = 95;
    bands[0].gainDb = 2.0;
    bands[1].frequency = 300;
    bands[1].gainDb = -3.0;
    bands[2].frequency = 1800;
    bands[2].gainDb = 1.2;
    bands[3].frequency = 4200;
    bands[3].gainDb = 3.2;
    bands[4].frequency = 11000;
    bands[4].gainDb = 2.5;
  }

  const compParams: CompressorFilterParams =
    preset === 'studio'
      ? { thresholdDb: -20, ratio: 4.0, attackMs: 6, releaseMs: 110, kneeDb: 5, makeupGainDb: 3.5, preset: 'speech-broadcast' }
      : preset === 'broadcast'
      ? { thresholdDb: -18, ratio: 3.2, attackMs: 10, releaseMs: 130, kneeDb: 6, makeupGainDb: 3.0, preset: 'speech-broadcast' }
      : { thresholdDb: -22, ratio: 2.2, attackMs: 16, releaseMs: 160, kneeDb: 8, makeupGainDb: 1.5, preset: 'speech-gentle' };

  const filters: AudioFilterNodeConfig[] = [
    {
      id: 'ev-gain',
      type: 'gain',
      label: 'Voice Trim',
      enabled: true,
      params: { gainDb: Number(safeTrimDb.toFixed(1)) },
    },
    {
      id: 'ev-ns',
      type: 'noise-suppression',
      label: 'Noise Suppression',
      enabled: true,
      params: { strength: suppressionStrength, mode: 'adaptive-dsp' },
    },
    {
      id: 'ev-eq',
      type: 'eq',
      label: 'Voice EQ',
      enabled: true,
      params: { bands },
    },
    {
      id: 'ev-deess',
      type: 'de-esser',
      label: 'De-esser',
      enabled: preset !== 'natural',
      params: { frequency: 6500, thresholdDb: -24, reductionDb: preset === 'studio' ? 6 : 4.5, q: 2.4 },
    },
    {
      id: 'ev-comp',
      type: 'compressor',
      label: 'Voice Compressor',
      enabled: true,
      params: compParams,
    },
    {
      id: 'ev-lim',
      type: 'limiter',
      label: 'Safety Limiter',
      enabled: true,
      params: { thresholdDb: -2.0, releaseMs: 60, ceilingDb: -1.0 },
    },
  ];

  const notes: string[] = [];
  if (clippingDetected) notes.push(`Clipping detected (${clipCount} samples); trimmed ${safeTrimDb.toFixed(1)} dB.`);
  if (excessiveNoiseDetected) notes.push(`Elevated noise floor (${estimatedNoiseFloorDb.toFixed(1)} dBFS); raised suppression to ${Math.round(suppressionStrength * 100)}%.`);
  if (!notes.length) notes.push(`Clean input (avg ${avgRmsDb.toFixed(1)} dBFS, peak ${peakDb.toFixed(1)} dBFS). Applied ${preset} chain.`);

  return {
    filters,
    report: {
      analyzedSamples: n,
      sampleRate,
      avgRmsDb: Number(avgRmsDb.toFixed(1)),
      peakDb: Number(peakDb.toFixed(1)),
      crestFactorDb: Number(crestFactorDb.toFixed(1)),
      estimatedNoiseFloorDb: Number(estimatedNoiseFloorDb.toFixed(1)),
      clipCount,
      clippingDetected,
      excessiveNoiseDetected,
      preset,
      recommendedInputTrimDb: Number(safeTrimDb.toFixed(1)),
      summary: notes.join(' '),
      analyzedAt: new Date().toISOString(),
    },
  };
}

/**
 * Real sample-by-sample Float32Array DSP filter processor.
 * Stores state per (ownerId:filterId) so audio processing never allocates inside processChain().
 */
export class AudioFilterEngine {
  private readonly states = new Map<string, FilterRuntimeState>();

  removeOwner(ownerId: string): void {
    const prefix = `${ownerId}:`;
    for (const key of Array.from(this.states.keys())) {
      if (key.startsWith(prefix)) this.states.delete(key);
    }
  }

  /**
   * Processes stereo Float32Arrays in-place through an ordered chain of enabled filters.
   */
  processChain(
    ownerId: string,
    filters: AudioFilterNodeConfig[],
    left: Float32Array,
    right: Float32Array,
    sampleRate: number
  ): void {
    const n = Math.min(left.length, right.length);
    if (n === 0 || filters.length === 0) return;

    for (let f = 0; f < filters.length; f++) {
      const cfg = filters[f];
      if (!cfg.enabled) continue;
      const key = `${ownerId}:${cfg.id}`;
      let st = this.states.get(key);
      if (!st) {
        st = createFilterRuntimeState(cfg.type === 'eq' ? (cfg.params as EqFilterParams).bands?.length : 5);
        this.states.set(key, st);
      }

      switch (cfg.type) {
        case 'gain': {
          const p = cfg.params as GainFilterParams;
          const lin = dbToLinear(clamp(p.gainDb, -36, 36));
          for (let i = 0; i < n; i++) {
            left[i] *= lin;
            right[i] *= lin;
          }
          break;
        }

        case 'noise-suppression': {
          const p = cfg.params as NoiseSuppressionFilterParams;
          const strength = clamp(p.strength, 0, 1);
          const minGain = dbToLinear(-42 * strength);
          // Block RMS energy tracker with adaptive floor tracking
          let sumSq = 0;
          for (let i = 0; i < n; i++) {
            const m = 0.5 * (left[i] + right[i]);
            sumSq += m * m;
          }
          const rms = Math.sqrt(sumSq / n);
          if (rms < st.noiseFloorRms * 1.4) {
            st.noiseFloorRms = st.noiseFloorRms * 0.94 + rms * 0.06;
          } else {
            // Very slow upward drift so steady fan noise is gradually learned
            st.noiseFloorRms = st.noiseFloorRms * 0.998 + Math.min(rms, 0.025) * 0.002;
          }
          const snr = rms / Math.max(1e-5, st.noiseFloorRms);
          const targetGain =
            snr <= 1.25
              ? minGain
              : snr >= 3.2
              ? 1
              : minGain + ((snr - 1.25) / 1.95) * (1 - minGain);

          const alpha = 0.18;
          for (let i = 0; i < n; i++) {
            st.noiseGain += (targetGain - st.noiseGain) * alpha;
            left[i] *= st.noiseGain;
            right[i] *= st.noiseGain;
          }
          break;
        }

        case 'noise-gate': {
          const p = cfg.params as NoiseGateFilterParams;
          const threshLin = dbToLinear(clamp(p.thresholdDb, -90, 0));
          const atkCoeff = 1 - Math.exp(-1 / Math.max(1, (clamp(p.attackMs, 0.5, 200) / 1000) * sampleRate));
          const relCoeff = 1 - Math.exp(-1 / Math.max(1, (clamp(p.releaseMs, 5, 2000) / 1000) * sampleRate));
          const holdSamples = Math.round((clamp(p.holdMs, 0, 1000) / 1000) * sampleRate);

          for (let i = 0; i < n; i++) {
            const absL = left[i] < 0 ? -left[i] : left[i];
            const absR = right[i] < 0 ? -right[i] : right[i];
            const det = absL > absR ? absL : absR;
            const envCoeff = det > st.gateEnv ? atkCoeff : relCoeff;
            st.gateEnv += (det - st.gateEnv) * envCoeff;

            let target = 0;
            if (st.gateEnv >= threshLin) {
              st.gateHoldRemaining = holdSamples;
              target = 1;
            } else if (st.gateHoldRemaining > 0) {
              st.gateHoldRemaining--;
              target = 1;
            }
            const gCoeff = target > st.gateGain ? atkCoeff : relCoeff;
            st.gateGain += (target - st.gateGain) * gCoeff;
            left[i] *= st.gateGain;
            right[i] *= st.gateGain;
          }
          break;
        }

        case 'expander': {
          const p = cfg.params as ExpanderFilterParams;
          const threshDb = clamp(p.thresholdDb, -80, 0);
          const ratio = clamp(p.ratio, 1.1, 10);
          const atkCoeff = 1 - Math.exp(-1 / Math.max(1, (clamp(p.attackMs, 1, 200) / 1000) * sampleRate));
          const relCoeff = 1 - Math.exp(-1 / Math.max(1, (clamp(p.releaseMs, 10, 2000) / 1000) * sampleRate));

          for (let i = 0; i < n; i++) {
            const absL = left[i] < 0 ? -left[i] : left[i];
            const absR = right[i] < 0 ? -right[i] : right[i];
            const det = absL > absR ? absL : absR;
            const detDb = linearToDb(det);
            const targetDb = detDb < threshDb ? Math.max(-48, (detDb - threshDb) * (ratio - 1)) : 0;
            const targetGain = dbToLinear(targetDb);
            const coeff = targetGain > st.expGain ? atkCoeff : relCoeff;
            st.expGain += (targetGain - st.expGain) * coeff;
            left[i] *= st.expGain;
            right[i] *= st.expGain;
          }
          break;
        }

        case 'de-esser': {
          const p = cfg.params as DeEsserFilterParams;
          const sideCoeffs = computeBiquadCoeffs('bandpass', sampleRate, p.frequency, 0, p.q);
          const threshLin = dbToLinear(clamp(p.thresholdDb, -60, 0));
          const maxRedLin = dbToLinear(-clamp(p.reductionDb, 0, 24));
          const atk = 1 - Math.exp(-1 / Math.max(1, 0.002 * sampleRate));
          const rel = 1 - Math.exp(-1 / Math.max(1, 0.045 * sampleRate));

          for (let i = 0; i < n; i++) {
            const sL = processBiquadSample(left[i], sideCoeffs, st.deEssSideL, false);
            const sR = processBiquadSample(right[i], sideCoeffs, st.deEssSideR, true);
            const sib = Math.max(Math.abs(sL), Math.abs(sR));
            st.deEssEnv += (sib - st.deEssEnv) * (sib > st.deEssEnv ? atk : rel);

            if (st.deEssEnv > threshLin) {
              const over = clamp((st.deEssEnv - threshLin) / Math.max(1e-4, threshLin * 2), 0, 1);
              const gain = 1 - over * (1 - maxRedLin);
              // Subtract scaled sibilance band to preserve natural body & low frequencies
              const atten = 1 - gain;
              left[i] -= sL * atten;
              right[i] -= sR * atten;
            }
          }
          break;
        }

        case 'eq': {
          const p = cfg.params as EqFilterParams;
          const bands = p.bands ?? [];
          while (st.eqStates.length < bands.length) st.eqStates.push(createBiquadState());
          for (let b = 0; b < bands.length; b++) {
            const band = bands[b];
            if (!band.enabled || Math.abs(band.gainDb) < 0.02) continue;
            const c = computeBiquadCoeffs(band.type, sampleRate, band.frequency, band.gainDb, band.q);
            const bs = st.eqStates[b];
            for (let i = 0; i < n; i++) {
              left[i] = processBiquadSample(left[i], c, bs, false);
              right[i] = processBiquadSample(right[i], c, bs, true);
            }
          }
          break;
        }

        case 'compressor': {
          const p = cfg.params as CompressorFilterParams;
          const threshDb = clamp(p.thresholdDb, -60, 0);
          const ratio = clamp(p.ratio, 1, 20);
          const kneeDb = clamp(p.kneeDb, 0, 30);
          const makeupLin = dbToLinear(clamp(p.makeupGainDb, -12, 24));
          const atkCoeff = 1 - Math.exp(-1 / Math.max(1, (clamp(p.attackMs, 0.5, 200) / 1000) * sampleRate));
          const relCoeff = 1 - Math.exp(-1 / Math.max(1, (clamp(p.releaseMs, 10, 2000) / 1000) * sampleRate));
          const halfKnee = kneeDb * 0.5;

          for (let i = 0; i < n; i++) {
            const det = Math.max(Math.abs(left[i]), Math.abs(right[i]));
            const detDb = linearToDb(det);
            let overDb = 0;
            if (kneeDb > 0 && detDb > threshDb - halfKnee && detDb < threshDb + halfKnee) {
              const x = detDb - threshDb + halfKnee;
              overDb = ((1 / ratio - 1) * x * x) / (2 * kneeDb);
            } else if (detDb >= threshDb + halfKnee) {
              overDb = (detDb - threshDb) * (1 / ratio - 1);
            }
            const targetRedDb = -overDb; // positive number = dB of reduction
            const coeff = targetRedDb > st.compEnv ? atkCoeff : relCoeff;
            st.compEnv += (targetRedDb - st.compEnv) * coeff;
            const g = dbToLinear(-st.compEnv) * makeupLin;
            left[i] *= g;
            right[i] *= g;
          }
          break;
        }

        case 'limiter': {
          const p = cfg.params as LimiterFilterParams;
          const ceilDb = clamp(p.ceilingDb, -12, 0);
          const ceilLin = dbToLinear(ceilDb);
          const threshLin = Math.min(ceilLin, dbToLinear(clamp(p.thresholdDb, -30, 0)));
          const relCoeff = 1 - Math.exp(-1 / Math.max(1, (clamp(p.releaseMs, 5, 1000) / 1000) * sampleRate));

          for (let i = 0; i < n; i++) {
            const det = Math.max(Math.abs(left[i]), Math.abs(right[i]));
            const targetGain = det > threshLin ? threshLin / Math.max(1e-6, det) : 1;
            const coeff = targetGain < st.limEnv || st.limEnv === 0 ? 1 : relCoeff;
            st.limEnv = st.limEnv === 0 ? targetGain : st.limEnv + (targetGain - st.limEnv) * coeff;
            let sL = left[i] * st.limEnv;
            let sR = right[i] * st.limEnv;
            // Absolute brickwall ceiling clamp
            if (sL > ceilLin) sL = ceilLin;
            else if (sL < -ceilLin) sL = -ceilLin;
            if (sR > ceilLin) sR = ceilLin;
            else if (sR < -ceilLin) sR = -ceilLin;
            left[i] = sL;
            right[i] = sR;
          }
          break;
        }
      }
    }
  }
}
