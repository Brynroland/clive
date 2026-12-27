export type StreamPlatformId =
  | 'youtube'
  | 'facebook'
  | 'tiktok'
  | 'twitch'
  | 'custom-rtmp'
  | 'custom-rtmps';

export type StreamProtocol = 'rtmp' | 'rtmps';

export type StreamConnectionState =
  | 'idle'
  | 'preparing'
  | 'connecting'
  | 'connected'
  | 'live'
  | 'reconnecting'
  | 'stopping'
  | 'stopped'
  | 'failed';

export type StreamProfilePresetId =
  | '720p30'
  | '720p60'
  | '1080p30'
  | '1080p60'
  | '1440p60'
  | '4k60'
  | 'custom';

export interface StreamProfile {
  id: StreamProfilePresetId;
  label: string;
  description: string;
  videoCodec: 'h264' | 'hevc' | 'av1';
  width: number;
  height: number;
  fps: 30 | 60;
  videoBitrateKbps: number;
  rateControl: 'cbr' | 'vbr';
  keyframeIntervalSeconds: number;
  profile: 'baseline' | 'main' | 'high';
  preset: 'performance' | 'balanced' | 'quality';
  audioCodec: 'aac';
  audioBitrateKbps: number;
  audioSampleRate: 44100 | 48000;
  audioChannels: 1 | 2;
}

export interface PlatformLimits {
  platform: StreamPlatformId;
  label: string;
  defaultProtocol: StreamProtocol;
  defaultServerUrl: string;
  ingestServers: Array<{ label: string; url: string; protocol: StreamProtocol }>;
  maxWidth: number;
  maxHeight: number;
  maxFps: 30 | 60;
  minVideoBitrateKbps: number;
  maxVideoBitrateKbps: number;
  recommendedKeyframeSeconds: number;
  recommendedPreset: StreamProfilePresetId;
  requiresTls: boolean;
  supportedCodecs: Array<'h264' | 'hevc' | 'av1'>;
  officialOAuthSupported: boolean;
  oauthNote: string;
  apiCapabilities: string[];
}

export interface ReconnectionConfig {
  enabled: boolean;
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  connectionTimeoutMs: number;
}

export interface StreamDestinationRecord {
  id: string;
  name: string;
  platform: StreamPlatformId;
  protocol: StreamProtocol;
  serverUrl: string;
  enabled: boolean;
  hasStreamKey: boolean;
  maskedStreamKey: string;
  requestedEncoder: string; // 'auto' or FFmpeg encoder id
  profileId: StreamProfilePresetId;
  profile: StreamProfile;
  reconnection: ReconnectionConfig;
  createdAt: string;
  updatedAt: string;
}

export type StreamHealthWarningCode =
  | 'low-bitrate'
  | 'unstable-network'
  | 'dropped-frames'
  | 'encoder-overload'
  | 'connection-loss';

export interface StreamHealthWarning {
  code: StreamHealthWarningCode;
  severity: 'warn' | 'critical';
  message: string;
  detectedAt: string;
}

export interface StreamStatisticsSnapshot {
  framesEncoded: number;
  encodedFps: number;
  targetBitrateKbps: number;
  actualBitrateKbps: number;
  networkThroughputBps: number;
  bytesSent: number;
  droppedFrames: number;
  dupFrames: number;
  encodingLatencyMs: number;
  encodingLag: boolean;
  networkLatencyMs: number | null;
  durationSeconds: number;
}

export interface DestinationRuntimeStatus {
  destinationId: string;
  name: string;
  platform: StreamPlatformId;
  protocol: StreamProtocol;
  sanitizedServerUrl: string;
  state: StreamConnectionState;
  serverConnected: boolean;
  platformConfirmedLive: boolean;
  platformConfirmationNote: string;
  encoderUsed: string | null;
  encoderFallbackNotice: string | null;
  sharedEncoderWithId: string | null;
  packetFanOutMode: 'independent' | 'shared-tee';
  resolution: string;
  fps: number;
  reconnectionCount: number;
  reconnectAttempt: number;
  maxReconnectAttempts: number;
  nextRetryAt: string | null;
  pid: number | null;
  startedAt: string | null;
  connectedAt: string | null;
  lastError: string | null;
  tlsVerified: boolean | null;
  tlsDetail: string | null;
  stats: StreamStatisticsSnapshot;
  warnings: StreamHealthWarning[];
}

export interface StreamEventRecord {
  id: string;
  timestamp: string;
  destinationId: string | null;
  level: 'info' | 'warn' | 'error';
  event: string;
  message: string;
}

export interface StreamConnectionProbeResult {
  ok: boolean;
  protocol: StreamProtocol;
  sanitizedUrl: string;
  host: string;
  port: number;
  latencyMs: number | null;
  tlsVerified: boolean | null;
  tlsProtocol: string | null;
  tlsCipher: string | null;
  certExpiresAt: string | null;
  error: string | null;
}

export interface StreamValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  protocol: StreamProtocol | null;
  sanitizedUrl: string;
}

export interface StreamingEngineSnapshot {
  destinations: StreamDestinationRecord[];
  activeStatuses: DestinationRuntimeStatus[];
  profiles: StreamProfile[];
  platforms: PlatformLimits[];
  recentEvents: StreamEventRecord[];
  anyLive: boolean;
  liveCount: number;
  connectingCount: number;
  totalBitrateKbps: number;
  totalDroppedFrames: number;
}
