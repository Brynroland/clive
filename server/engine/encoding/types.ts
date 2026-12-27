export type VideoCodec = 'h264' | 'hevc' | 'av1';
export type AudioCodec = 'aac' | 'opus' | 'pcm_s16le';
export type EncoderVendor = 'nvidia' | 'intel' | 'amd' | 'software';
export type EncoderPresetId = 'performance' | 'balanced' | 'quality' | 'max-quality' | 'custom';
export type RateControlMode = 'cbr' | 'vbr' | 'cqp' | 'crf';
export type OutputContainer = 'mkv' | 'mp4' | 'mov' | 'flv';
export type ColorSpace = 'bt709' | 'bt601' | 'bt2020nc';
export type ColorRange = 'tv' | 'pc';
export type PixelFormat = 'yuv420p' | 'nv12' | 'p010le';

export interface DetectedEncoderInfo {
  id: string; // e.g. 'libx264', 'h264_nvenc', 'hevc_qsv', 'av1_nvenc'
  name: string;
  vendor: EncoderVendor;
  codec: VideoCodec;
  hardwareAccelerated: boolean;
  compiled: boolean;
  initSucceeded: boolean;
  initError: string | null;
  profiles: string[];
  maxResolution: string;
  recommendedPriority: number; // higher = preferred
}

export interface EncoderPresetDefinition {
  id: EncoderPresetId;
  label: string;
  description: string;
  x264Preset: string;
  nvencPreset: string;
  qsvPreset: string;
  amfQuality: 'speed' | 'balanced' | 'quality';
  rateControl: RateControlMode;
  crfOrQp: number;
  bitrateKbps1080p: number;
  bFrames: number;
  lookaheadFrames: number;
  profile: 'baseline' | 'main' | 'high';
  multipass: boolean;
}

export interface VideoEncodingConfig {
  codec: VideoCodec;
  requestedEncoder: string; // 'auto' or specific FFmpeg encoder id
  preset: EncoderPresetId;
  width: number;
  height: number;
  fps: 30 | 60;
  rateControl: RateControlMode;
  bitrateKbps: number;
  maxBitrateKbps?: number;
  qualityLevel: number; // CRF/CQP/CQ 1..51
  keyframeIntervalSeconds: number;
  profile: 'baseline' | 'main' | 'high' | 'main10';
  bFrames: number;
  lookahead: boolean;
  lookaheadFrames: number;
  multipass: boolean;
  pixelFormat: PixelFormat;
  colorSpace: ColorSpace;
  colorRange: ColorRange;
  customX264Preset?: string;
}

export interface AudioTrackAssignment {
  trackIndex: number; // 1..6
  label: string;
  sourceBus: 'master' | 'mic' | 'music' | 'media' | 'aux1' | 'aux2';
  codec: AudioCodec;
  sampleRate: 44100 | 48000;
  channels: 1 | 2;
  bitrateKbps: number;
}

export interface OutputPipelineConfig {
  id: 'program-recording' | 'streaming' | 'secondary-recording';
  label: string;
  kind: 'recording' | 'streaming';
  container: OutputContainer;
  outputTarget: string;
  filenamePattern?: string;
  video: VideoEncodingConfig;
  audioTracks: AudioTrackAssignment[];
  safeMkvFirst?: boolean;
  autoRemuxToMp4?: boolean;
}

export type OutputPipelineLifecycle =
  | 'idle'
  | 'starting'
  | 'running'
  | 'paused'
  | 'flushing'
  | 'stopped'
  | 'error';

export interface EncoderStatsSnapshot {
  framesEncoded: number;
  fps: number;
  bitrateKbps: number;
  droppedFrames: number;
  dupFrames: number;
  bytesWritten: number;
  encodingLag: boolean;
  encodingLatencyMs: number;
  queueDepth: number;
  maxQueueDepth: number;
}

export interface OutputPipelineStatus {
  id: OutputPipelineConfig['id'];
  label: string;
  kind: OutputPipelineConfig['kind'];
  state: OutputPipelineLifecycle;
  encoderUsed: string | null;
  encoderFallbackNotice: string | null;
  sharedWithPipelineId: string | null;
  container: OutputContainer;
  outputTarget: string;
  startedAt: string | null;
  elapsedSeconds: number;
  pausedSeconds: number;
  pid: number | null;
  stats: EncoderStatsSnapshot;
  lastError: string | null;
}

export interface DiskSpaceInfo {
  directory: string;
  writable: boolean;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  lowSpaceWarning: boolean;
  permissionError: string | null;
}

export interface RecordingLibraryEntry {
  fileName: string;
  filePath: string;
  format: string;
  sizeBytes: number;
  durationSeconds: number;
  createdAt: string;
  videoCodec: string | null;
  audioCodec: string | null;
  resolution: string | null;
  playable: boolean;
}

export interface EncoderSelectionResult {
  encoderId: string;
  vendor: EncoderVendor;
  hardwareAccelerated: boolean;
  usedFallback: boolean;
  notice: string | null;
}
