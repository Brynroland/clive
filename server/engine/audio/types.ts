export type AudioInputCategory =
  | 'internal-mic'
  | 'usb-mic'
  | 'wireless-mic'
  | 'audio-interface'
  | 'capture-card-audio'
  | 'desktop-audio'
  | 'media-audio'
  | 'network-audio';

export type AudioMonitorMode =
  | 'off'
  | 'monitor-only'
  | 'monitor-and-output'
  | 'output-only';

export type AudioBusId = 'master' | 'mic' | 'music' | 'media' | 'aux1' | 'aux2';

export type AudioOutputTarget =
  | 'program'
  | 'recording'
  | 'streaming'
  | 'monitoring'
  | 'aux1'
  | 'aux2';

export type AudioBackendId = 'wasapi-shared' | 'wasapi-exclusive' | 'asio' | 'dshow' | 'alsa' | 'pulse' | 'avfoundation' | 'browser-webaudio' | 'synthetic';

export type AudioFilterType =
  | 'gain'
  | 'noise-suppression'
  | 'noise-gate'
  | 'expander'
  | 'de-esser'
  | 'eq'
  | 'compressor'
  | 'limiter';

export type EqBandType = 'lowshelf' | 'peaking' | 'highshelf';

export interface EqBandConfig {
  id: string;
  type: EqBandType;
  frequency: number; // Hz (20..20000)
  gainDb: number; // dB (-24..+24)
  q: number; // 0.1..18
  enabled: boolean;
}

export interface GainFilterParams {
  gainDb: number; // -36..+36
}

export interface NoiseSuppressionFilterParams {
  strength: number; // 0..1
  mode: 'adaptive-dsp' | 'rnnoise-addon';
}

export interface NoiseGateFilterParams {
  thresholdDb: number; // -90..0
  attackMs: number; // 0.5..200
  holdMs: number; // 0..1000
  releaseMs: number; // 5..2000
}

export interface ExpanderFilterParams {
  thresholdDb: number; // -80..0
  ratio: number; // 1.1..10
  attackMs: number; // 1..200
  releaseMs: number; // 10..2000
}

export interface DeEsserFilterParams {
  frequency: number; // 3000..11000
  thresholdDb: number; // -60..0
  reductionDb: number; // 0..24
  q: number; // 0.5..10
}

export interface EqFilterParams {
  bands: EqBandConfig[];
}

export interface CompressorFilterParams {
  thresholdDb: number; // -60..0
  ratio: number; // 1..20
  attackMs: number; // 0.5..200
  releaseMs: number; // 10..2000
  kneeDb: number; // 0..30
  makeupGainDb: number; // -12..24
  preset: 'custom' | 'speech-gentle' | 'speech-broadcast' | 'speech-tight';
}

export interface LimiterFilterParams {
  thresholdDb: number; // -30..0
  releaseMs: number; // 5..1000
  ceilingDb: number; // -12..0
}

export type AudioFilterParams =
  | GainFilterParams
  | NoiseSuppressionFilterParams
  | NoiseGateFilterParams
  | ExpanderFilterParams
  | DeEsserFilterParams
  | EqFilterParams
  | CompressorFilterParams
  | LimiterFilterParams;

export interface AudioFilterNodeConfig {
  id: string;
  type: AudioFilterType;
  label: string;
  enabled: boolean;
  params: AudioFilterParams;
}

export type EnhanceVoicePreset = 'natural' | 'broadcast' | 'studio';

export interface VoiceAnalysisReport {
  analyzedSamples: number;
  sampleRate: number;
  avgRmsDb: number;
  peakDb: number;
  crestFactorDb: number;
  estimatedNoiseFloorDb: number;
  clipCount: number;
  clippingDetected: boolean;
  excessiveNoiseDetected: boolean;
  preset: EnhanceVoicePreset;
  recommendedInputTrimDb: number;
  summary: string;
  analyzedAt: string;
}

export interface AudioMeterSnapshot {
  peakLeftDb: number;
  peakRightDb: number;
  rmsLeftDb: number;
  rmsRightDb: number;
  peakHoldLeftDb: number;
  peakHoldRightDb: number;
  clipLeft: boolean;
  clipRight: boolean;
  clipCount: number;
}

export type AudioConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'live'
  | 'disconnected'
  | 'error'
  | 'unavailable';

export interface AudioChannelConfig {
  id: string;
  name: string;
  deviceId: string | null;
  inputType: AudioInputCategory;
  backend: AudioBackendId;
  sampleRate: 44100 | 48000;
  channels: 1 | 2;
  inputGainDb: number; // -36..+36
  volumeDb: number; // -96..+12 (<= -95.5 treated as -inf)
  pan: number; // -1..1
  muted: boolean;
  solo: boolean;
  monitorMode: AudioMonitorMode;
  syncOffsetMs: number; // -500..+1000
  audioFollowVideo: boolean;
  filters: AudioFilterNodeConfig[];
  busSends: AudioBusId[];
  recordingTracks: number[]; // 1..6
  enhancementPreset: EnhanceVoicePreset | null;
  enhancementBypassed: boolean;
  connectionStatus: AudioConnectionStatus;
  lastError: string | null;
  meter: AudioMeterSnapshot;
}

export interface AudioBusConfig {
  id: AudioBusId;
  label: string;
  volumeDb: number; // -96..+12
  muted: boolean;
  filters: AudioFilterNodeConfig[];
  outputTargets: AudioOutputTarget[];
  feedsBuses: AudioBusId[];
  meter: AudioMeterSnapshot;
}

export interface AudioOutputProfile {
  layout: 'mono' | 'stereo' | 'multichannel';
  channels: 1 | 2 | 4 | 6;
  sampleRate: 44100 | 48000;
  codec: 'aac' | 'pcm_s16le' | 'pcm_s24le' | 'pcm_f32le' | 'opus';
  bitrateKbps: number;
}

export interface AudioRoutingMatrix {
  channelOutputs: Record<string, AudioOutputTarget[]>;
  channelTracks: Record<string, number[]>;
  busOutputs: Record<AudioBusId, AudioOutputTarget[]>;
}

export interface AudioEnginePerformance {
  sampleRate: number;
  bufferSize: number;
  blockDurationMs: number;
  estimatedLatencyMs: number;
  monitoringLatencyMs: number;
  processTimeMs: number;
  cpuLoadPercent: number;
  bufferUnderruns: number;
  bufferOverruns: number;
  activeChannels: number;
  activeBuses: number;
  driftPpm: number;
  driftMs: number;
  peakMasterDb: number;
  rmsMasterDb: number;
}

export interface AudioBackendInfo {
  id: AudioBackendId;
  label: string;
  supported: boolean;
  exclusiveModeSupported: boolean;
  availability: 'available' | 'browser-only' | 'requires-addon';
  notes: string;
}

export interface AudioMixerSnapshot {
  sampleRate: 44100 | 48000;
  bufferSize: number;
  meterDecayDbPerSec: number;
  peakHoldMs: number;
  channels: AudioChannelConfig[];
  buses: AudioBusConfig[];
  routing: AudioRoutingMatrix;
  recordingOutput: AudioOutputProfile;
  streamingOutput: AudioOutputProfile;
  performance: AudioEnginePerformance;
  backends: AudioBackendInfo[];
  feedbackWarnings: string[];
}

export const FLOOR_DB = -96;
export const MAX_DB = 12;

export function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function dbToLinear(db: number): number {
  if (!Number.isFinite(db) || db <= FLOOR_DB + 0.01) return 0;
  return Math.pow(10, clamp(db, FLOOR_DB, 36) / 20);
}

export function linearToDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 1e-5) return FLOOR_DB;
  return Math.max(FLOOR_DB, 20 * Math.log10(linear));
}

/**
 * Logarithmic-feel broadcast fader curve:
 *  pos 0.00 -> -96 dB (-inf)
 *  pos 0.75 -> 0.0 dB (unity)
 *  pos 1.00 -> +12.0 dB
 */
export function faderPosToDb(pos: number): number {
  const p = clamp(pos, 0, 1);
  if (p <= 0.001) return FLOOR_DB;
  if (p >= 0.75) {
    return ((p - 0.75) / 0.25) * MAX_DB;
  }
  const norm = p / 0.75; // 0..1
  return 20 * Math.log10(Math.pow(norm, 2.2));
}

export function dbToFaderPos(db: number): number {
  if (!Number.isFinite(db) || db <= FLOOR_DB + 0.5) return 0;
  if (db >= 0) {
    return clamp(0.75 + (db / MAX_DB) * 0.25, 0.75, 1);
  }
  const lin = Math.pow(10, db / 20);
  return clamp(Math.pow(lin, 1 / 2.2) * 0.75, 0, 0.75);
}

export function formatDbValue(db: number, muted = false): string {
  if (muted || !Number.isFinite(db) || db <= FLOOR_DB + 0.5) return '-∞ dB';
  const sign = db > 0.05 ? '+' : '';
  return `${sign}${db.toFixed(1)} dB`;
}

export function createEmptyMeter(): AudioMeterSnapshot {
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

export function createDefaultEqBands(): EqBandConfig[] {
  return [
    { id: 'eq-low', type: 'lowshelf', frequency: 100, gainDb: 0, q: 0.707, enabled: true },
    { id: 'eq-mid1', type: 'peaking', frequency: 280, gainDb: 0, q: 1.4, enabled: true },
    { id: 'eq-mid2', type: 'peaking', frequency: 1200, gainDb: 0, q: 1.2, enabled: true },
    { id: 'eq-mid3', type: 'peaking', frequency: 3500, gainDb: 0, q: 1.1, enabled: true },
    { id: 'eq-high', type: 'highshelf', frequency: 9000, gainDb: 0, q: 0.707, enabled: true },
  ];
}
