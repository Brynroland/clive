export type AudioBusId = 'master' | 'mic' | 'music' | 'media' | 'aux1' | 'aux2';
export type AudioMonitorMode = 'off' | 'monitor-only' | 'monitor-and-output' | 'output-only';
export type EnhanceVoicePreset = 'natural' | 'broadcast' | 'studio';

export interface EqBandUi {
  id: string;
  type: 'lowshelf' | 'peaking' | 'highshelf';
  frequency: number;
  gainDb: number;
  q: number;
  enabled: boolean;
}

export interface ChannelDspState {
  inputGainDb: number; // -24..+24
  syncOffsetMs: number; // -500..+1000
  noiseSuppression: { enabled: boolean; strength: number };
  noiseGate: { enabled: boolean; thresholdDb: number; attackMs: number; holdMs: number; releaseMs: number };
  expander: { enabled: boolean; thresholdDb: number; ratio: number; attackMs: number; releaseMs: number };
  deEsser: { enabled: boolean; frequency: number; thresholdDb: number; reductionDb: number; q: number };
  eq: { enabled: boolean; bands: EqBandUi[] };
  compressor: {
    enabled: boolean;
    thresholdDb: number;
    ratio: number;
    attackMs: number;
    releaseMs: number;
    kneeDb: number;
    makeupGainDb: number;
  };
  limiter: { enabled: boolean; thresholdDb: number; releaseMs: number; ceilingDb: number };
  enhancementPreset: EnhanceVoicePreset | null;
  enhancementBypassed: boolean;
  lastAnalysisSummary: string | null;
}

export const FLOOR_DB = -96;
export const MAX_DB = 12;

export function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function dbToLinear(db: number): number {
  if (!Number.isFinite(db) || db <= FLOOR_DB + 0.1) return 0;
  return Math.pow(10, clampNum(db, FLOOR_DB, 36) / 20);
}

export function linearToDb(lin: number): number {
  if (!Number.isFinite(lin) || lin <= 1e-5) return FLOOR_DB;
  return Math.max(FLOOR_DB, 20 * Math.log10(lin));
}

export function faderPosToDb(pos: number): number {
  const p = clampNum(pos, 0, 1);
  if (p <= 0.001) return FLOOR_DB;
  if (p >= 0.75) return ((p - 0.75) / 0.25) * MAX_DB;
  const norm = p / 0.75;
  return 20 * Math.log10(Math.pow(norm, 2.2));
}

export function dbToFaderPos(db: number): number {
  if (!Number.isFinite(db) || db <= FLOOR_DB + 0.5) return 0;
  if (db >= 0) return clampNum(0.75 + (db / MAX_DB) * 0.25, 0.75, 1);
  return clampNum(Math.pow(Math.pow(10, db / 20), 1 / 2.2) * 0.75, 0, 0.75);
}

export function formatDb(db: number, muted = false): string {
  if (muted || !Number.isFinite(db) || db <= FLOOR_DB + 0.5) return '-∞ dB';
  const sign = db > 0.05 ? '+' : '';
  return `${sign}${db.toFixed(1)} dB`;
}

export function dbToMeterPercent(db: number): number {
  if (!Number.isFinite(db) || db <= -60) return 0;
  if (db >= 0) return 100;
  return clampNum(((db + 60) / 60) * 100, 0, 100);
}

export function createDefaultEqBandsUi(): EqBandUi[] {
  return [
    { id: 'low', type: 'lowshelf', frequency: 100, gainDb: 0, q: 0.707, enabled: true },
    { id: 'mid1', type: 'peaking', frequency: 280, gainDb: 0, q: 1.4, enabled: true },
    { id: 'mid2', type: 'peaking', frequency: 1200, gainDb: 0, q: 1.2, enabled: true },
    { id: 'mid3', type: 'peaking', frequency: 3500, gainDb: 0, q: 1.1, enabled: true },
    { id: 'high', type: 'highshelf', frequency: 9000, gainDb: 0, q: 0.707, enabled: true },
  ];
}

export function createDefaultChannelDsp(): ChannelDspState {
  return {
    inputGainDb: 0,
    syncOffsetMs: 0,
    noiseSuppression: { enabled: false, strength: 0.4 },
    noiseGate: { enabled: false, thresholdDb: -48, attackMs: 5, holdMs: 80, releaseMs: 140 },
    expander: { enabled: false, thresholdDb: -40, ratio: 2.2, attackMs: 10, releaseMs: 160 },
    deEsser: { enabled: false, frequency: 6500, thresholdDb: -24, reductionDb: 5, q: 2.4 },
    eq: { enabled: false, bands: createDefaultEqBandsUi() },
    compressor: {
      enabled: false,
      thresholdDb: -18,
      ratio: 3,
      attackMs: 10,
      releaseMs: 130,
      kneeDb: 6,
      makeupGainDb: 2.5,
    },
    limiter: { enabled: true, thresholdDb: -2, releaseMs: 60, ceilingDb: -1 },
    enhancementPreset: null,
    enhancementBypassed: false,
    lastAnalysisSummary: null,
  };
}

/**
 * Exact RBJ biquad composite frequency response for the interactive SVG EQ curve.
 */
export function computeEqCurvePoints(
  bands: EqBandUi[],
  sampleRate = 48000,
  points = 64
): Array<{ frequency: number; gainDb: number }> {
  const sr = Math.max(8000, sampleRate);
  const coeffs = bands
    .filter((b) => b.enabled && Math.abs(b.gainDb) > 0.01)
    .map((b) => {
      const f0 = clampNum(b.frequency, 20, sr * 0.45);
      const q = clampNum(b.q, 0.1, 18);
      const w0 = (2 * Math.PI * f0) / sr;
      const cosW0 = Math.cos(w0);
      const sinW0 = Math.sin(w0);
      const alpha = sinW0 / (2 * q);
      const A = Math.pow(10, clampNum(b.gainDb, -24, 24) / 40);
      let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
      if (b.type === 'peaking') {
        b0 = 1 + alpha * A; b1 = -2 * cosW0; b2 = 1 - alpha * A;
        a0 = 1 + alpha / A; a1 = -2 * cosW0; a2 = 1 - alpha / A;
      } else if (b.type === 'lowshelf') {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 - (A - 1) * cosW0 + s);
        b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
        b2 = A * (A + 1 - (A - 1) * cosW0 - s);
        a0 = A + 1 + (A - 1) * cosW0 + s;
        a1 = -2 * (A - 1 + (A + 1) * cosW0);
        a2 = A + 1 + (A - 1) * cosW0 - s;
      } else {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 + (A - 1) * cosW0 + s);
        b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
        b2 = A * (A + 1 + (A - 1) * cosW0 - s);
        a0 = A + 1 - (A - 1) * cosW0 + s;
        a1 = 2 * (A - 1 - (A + 1) * cosW0);
        a2 = A + 1 - (A - 1) * cosW0 - s;
      }
      return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
    });

  const out: Array<{ frequency: number; gainDb: number }> = [];
  const minLog = Math.log10(20);
  const maxLog = Math.log10(20000);
  for (let i = 0; i < points; i++) {
    const freq = Math.pow(10, minLog + (i / Math.max(1, points - 1)) * (maxLog - minLog));
    const w = (2 * Math.PI * freq) / sr;
    const cw = Math.cos(w);
    const sw = Math.sin(w);
    const c2 = Math.cos(2 * w);
    const s2 = Math.sin(2 * w);
    let magSq = 1;
    for (const c of coeffs) {
      const nr = c.b0 + c.b1 * cw + c.b2 * c2;
      const ni = -(c.b1 * sw + c.b2 * s2);
      const dr = 1 + c.a1 * cw + c.a2 * c2;
      const di = -(c.a1 * sw + c.a2 * s2);
      magSq *= (nr * nr + ni * ni) / Math.max(1e-12, dr * dr + di * di);
    }
    out.push({ frequency: Math.round(freq), gainDb: clampNum(10 * Math.log10(Math.max(1e-8, magSq)), -24, 24) });
  }
  return out;
}

export function buildVoiceEnhancementDsp(
  samples: Float32Array,
  current: ChannelDspState,
  preset: EnhanceVoicePreset
): ChannelDspState {
  let sumSq = 0;
  let peak = 0;
  let clips = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
    if (abs >= 0.995) clips++;
    sumSq += v * v;
  }
  const avgRms = samples.length > 0 ? Math.sqrt(sumSq / samples.length) : 0;
  const avgRmsDb = linearToDb(avgRms);
  const peakDb = linearToDb(peak);
  const clipping = clips > 0 || peakDb >= -0.3;
  const targetDb = preset === 'studio' ? -16 : preset === 'broadcast' ? -17.5 : -19;
  const trimDb = avgRmsDb > -55 ? clampNum(targetDb - avgRmsDb, -10, 10) : 0;
  const safeTrimDb = clipping ? Math.min(trimDb, -2.5) : trimDb;

  const bands = createDefaultEqBandsUi();
  if (preset === 'natural') {
    bands[0].gainDb = -1.5;
    bands[1].gainDb = -1.0;
    bands[2].gainDb = 0.5;
    bands[3].gainDb = 1.5;
    bands[4].gainDb = 1.0;
  } else if (preset === 'broadcast') {
    bands[0].gainDb = 1.5;
    bands[1].gainDb = -2.5;
    bands[2].gainDb = 1.0;
    bands[3].gainDb = 2.8;
    bands[4].gainDb = 2.0;
  } else {
    bands[0].gainDb = 2.0;
    bands[1].gainDb = -3.0;
    bands[2].gainDb = 1.2;
    bands[3].gainDb = 3.2;
    bands[4].gainDb = 2.5;
  }

  const label = preset === 'natural' ? 'Natural Voice' : preset === 'broadcast' ? 'Broadcast Voice' : 'Studio Voice';
  const summary =
    samples.length > 0 && avgRmsDb > -75
      ? `${label}: avg ${avgRmsDb.toFixed(1)} dBFS, peak ${peakDb.toFixed(1)} dBFS${clipping ? ' (clipping trimmed)' : ''}, trim ${safeTrimDb >= 0 ? '+' : ''}${safeTrimDb.toFixed(1)} dB.`
      : `${label} applied (ready for live speech input).`;

  return {
    ...current,
    inputGainDb: Number(safeTrimDb.toFixed(1)),
    noiseSuppression: { enabled: true, strength: preset === 'natural' ? 0.3 : preset === 'broadcast' ? 0.45 : 0.6 },
    noiseGate: { ...current.noiseGate, enabled: false },
    deEsser: { ...current.deEsser, enabled: preset !== 'natural', reductionDb: preset === 'studio' ? 6 : 4.5 },
    eq: { enabled: true, bands },
    compressor: {
      enabled: true,
      thresholdDb: preset === 'studio' ? -20 : preset === 'broadcast' ? -18 : -22,
      ratio: preset === 'studio' ? 4.0 : preset === 'broadcast' ? 3.2 : 2.2,
      attackMs: preset === 'studio' ? 6 : preset === 'broadcast' ? 10 : 16,
      releaseMs: preset === 'studio' ? 110 : preset === 'broadcast' ? 130 : 160,
      kneeDb: preset === 'studio' ? 5 : 7,
      makeupGainDb: preset === 'studio' ? 3.5 : preset === 'broadcast' ? 2.5 : 1.5,
    },
    limiter: { enabled: true, thresholdDb: -2, releaseMs: 60, ceilingDb: -1 },
    enhancementPreset: preset,
    enhancementBypassed: false,
    lastAnalysisSummary: summary,
  };
}
