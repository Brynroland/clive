import type {
  ObsLatency,
  ObsPresetMode,
  ObsProfile,
  ObsRateControl,
  ObsRecordingContainer,
  ObsRecordingEncoderName,
  ObsTargetUsage,
} from '../recordingEncoder.ts';
import type { MediaVerificationReport, StructuredRecordingError } from '../mediaEngine.ts';

export type CapturePlatform = 'win32' | 'linux' | 'darwin' | 'other';

export type CaptureBackend =
  | 'dshow'
  | 'mediafoundation'
  | 'v4l2'
  | 'avfoundation'
  | 'wasapi'
  | 'pulse'
  | 'alsa'
  | 'test-pattern';

export type MediaDeviceType =
  | 'webcam'
  | 'usb-camera'
  | 'hdmi-capture'
  | 'sdi-capture'
  | 'microphone'
  | 'audio-interface'
  | 'audio-output';

export type DeviceConnectionStatus =
  | 'available'
  | 'connecting'
  | 'connected'
  | 'busy'
  | 'disconnected'
  | 'error';

export type VideoPixelFormat = 'nv12' | 'yuv420p' | 'yuyv422' | 'mjpeg' | 'rgba' | 'bgra';

export interface VideoMode {
  width: number;
  height: number;
  fps: number;
  pixelFormat: string;
}

export interface MediaDeviceInfo {
  id: string;
  name: string;
  type: MediaDeviceType;
  kind: 'video' | 'audio-input' | 'audio-output';
  backend: CaptureBackend;
  supportedResolutions: Array<{ width: number; height: number }>;
  supportedFrameRates: number[];
  supportedPixelFormats: string[];
  modes: VideoMode[];
  status: DeviceConnectionStatus;
  error?: string;
}

export type InputLifecycleState = 'idle' | 'connecting' | 'live' | 'error' | 'disconnected';

export interface InputDeviceConfig {
  id: string;
  label: string;
  kind: 'video' | 'audio-input';
  deviceId: string;
  deviceName: string;
  backend: CaptureBackend;
  width?: number;
  height?: number;
  fps?: number;
  pixelFormat?: string;
  sampleRate?: number;
  channels?: number;
  properties?: Record<string, string | number | boolean>;
}

export interface ManagedInput {
  config: InputDeviceConfig;
  state: InputLifecycleState;
  connectedAt: string | null;
  lastError: string | null;
  errorCode: string | null;
  reconnectAttempts: number;
  stats: {
    framesReceived: number;
    framesDropped: number;
    lastFrameTimestampMs: number;
    measuredFps: number;
  };
}

export interface VideoFrame {
  sequence: number;
  sourceId: string;
  width: number;
  height: number;
  pixelFormat: VideoPixelFormat;
  /** Monotonic presentation timestamp in milliseconds. */
  ptsMs: number;
  /** Wall-clock acquisition time in milliseconds. */
  acquiredAtMs: number;
  /** Byte length of payload or estimated GPU texture footprint. */
  byteLength: number;
  /** True if backed by a native GPU texture handle rather than CPU memory. */
  gpuBacked: boolean;
  data: Uint8Array | null;
}

export interface PipelineStats {
  capacityFrames: number;
  maxMemoryBytes: number;
  bufferedFrames: number;
  bufferedBytes: number;
  totalPushed: number;
  totalConsumed: number;
  totalDropped: number;
  lastPtsMs: number;
  backpressureActive: boolean;
}

export interface LayerCrop {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface SceneLayer {
  id: string;
  sourceId: string;
  label: string;
  visible: boolean;
  locked: boolean;
  zIndex: number;
  /** Normalized destination position [0..1] on the base canvas. */
  x: number;
  y: number;
  /** Normalized destination size [0..1] on the base canvas. */
  width: number;
  height: number;
  fitMode: 'cover' | 'contain' | 'stretch';
  opacity: number;
  crop: LayerCrop;
}

export interface BroadcastScene {
  id: string;
  name: string;
  layers: SceneLayer[];
  updatedAt: string;
}

export interface CanvasConfig {
  canvasWidth: number;
  canvasHeight: number;
  outputWidth: number;
  outputHeight: number;
  fps: 30 | 60;
  pixelFormat: VideoPixelFormat;
}

export interface ResolvedLayerRect {
  layerId: string;
  sourceId: string;
  zIndex: number;
  opacity: number;
  srcX: number;
  srcY: number;
  srcWidth: number;
  srcHeight: number;
  dstX: number;
  dstY: number;
  dstWidth: number;
  dstHeight: number;
}

export interface ComposedFramePlan {
  sequence: number;
  timestampMs: number;
  canvasWidth: number;
  canvasHeight: number;
  outputWidth: number;
  outputHeight: number;
  pixelFormat: VideoPixelFormat;
  backgroundColor: string;
  layers: ResolvedLayerRect[];
  transitionBlend: {
    active: boolean;
    type: TransitionMode;
    progress: number;
    fromSceneId: string | null;
    toSceneId: string | null;
  };
}

export type TransitionMode = 'cut' | 'fade';

export interface ProductionTransitionState {
  active: boolean;
  type: TransitionMode;
  durationMs: number;
  startedAtMs: number;
  progress: number;
  fromSceneId: string | null;
  toSceneId: string | null;
}

export interface RendererCapabilities {
  backend: 'ffmpeg-pipeline' | 'software-compositor' | 'd3d11-gpu';
  gpuAccelerated: boolean;
  zeroCopySupported: boolean;
  supportedPixelFormats: VideoPixelFormat[];
  notes: string;
}

export type EncoderFamily = 'nvenc' | 'qsv' | 'amf' | 'x264';

export interface EncoderAvailability {
  ffmpegAvailable: boolean;
  ffmpegVersion: string;
  software: boolean;
  nvenc: boolean;
  qsv: boolean;
  amf: boolean;
  aac: boolean;
  opus: boolean;
  rtmp: boolean;
  srt: boolean;
  preferredHardware: EncoderFamily | null;
  checkedAt: string | null;
}

export interface EncoderSessionConfig {
  id: string;
  purpose: 'recording' | 'streaming' | 'probe';
  requestedEncoder: 'auto' | EncoderFamily;
  codec: 'h264';
  width: number;
  height: number;
  fps: 30 | 60;
  rateControl: ObsRateControl;
  bitrateKbps: number;
  qualityLevel: number;
  keyframeIntervalSeconds: number;
  profile: ObsProfile;
  targetUsage: ObsTargetUsage;
  latency: ObsLatency;
  bFrames: number;
  presetMode: ObsPresetMode;
  audioCodec: 'aac';
  audioBitrateKbps: number;
  audioSampleRate: 48000;
  audioChannels: 2;
  container: ObsRecordingContainer | 'flv' | 'mpegts';
  outputTarget: string;
  inputPath?: string;
}

export type EncoderSessionState = 'idle' | 'starting' | 'running' | 'flushing' | 'stopped' | 'error';

export interface EncoderSessionStats {
  framesEncoded: number;
  fps: number;
  bitrateKbps: number;
  droppedFrames: number;
  dupFrames: number;
  bytesWritten: number;
  encodingLag: boolean;
}

export interface EncoderSessionSnapshot {
  id: string;
  purpose: 'recording' | 'streaming' | 'probe';
  encoderName: ObsRecordingEncoderName;
  state: EncoderSessionState;
  outputTarget: string;
  startedAt: string | null;
  stoppedAt: string | null;
  stats: EncoderSessionStats;
  lastError: string | null;
  pid: number | null;
}

export type RecordingLifecycleState = 'idle' | 'starting' | 'recording' | 'finalizing' | 'stopped' | 'error';

export interface RecordingStartOptions {
  outputDir?: string;
  filePrefix?: string;
  format?: 'mp4' | 'mkv';
  encoder?: 'auto' | EncoderFamily;
  width?: number;
  height?: number;
  fps?: 30 | 60;
  bitrateKbps?: number;
  qualityLevel?: number;
  rateControl?: ObsRateControl;
  keyframeIntervalSeconds?: number;
  audioBitrateKbps?: number;
  presetMode?: ObsPresetMode;
  /** Optional raw/synthetic test input path (used strictly by automated verification tests). */
  inputPath?: string;
}

export interface RecordingStatusSnapshot {
  state: RecordingLifecycleState;
  sessionId: string | null;
  outputPath: string | null;
  fileName: string | null;
  format: 'mp4' | 'mkv';
  encoder: ObsRecordingEncoderName | null;
  elapsedSeconds: number;
  bytesWritten: number;
  droppedFrames: number;
  encodingFps: number;
  encodingLag: boolean;
  pid: number | null;
  lastVerification: MediaVerificationReport | null;
  lastError: StructuredRecordingError | null;
}

export type StreamingLifecycleState = 'idle' | 'connecting' | 'live' | 'stopping' | 'error';

export interface StreamingStartOptions {
  protocol: 'rtmp' | 'rtmps' | 'srt';
  targetUrl: string;
  encoder?: 'auto' | EncoderFamily;
  width?: number;
  height?: number;
  fps?: 30 | 60;
  bitrateKbps?: number;
  keyframeIntervalSeconds?: number;
  audioBitrateKbps?: number;
  inputPath?: string;
}

export interface StreamingStatusSnapshot {
  state: StreamingLifecycleState;
  sessionId: string | null;
  protocol: 'rtmp' | 'rtmps' | 'srt' | null;
  sanitizedTarget: string | null;
  encoder: ObsRecordingEncoderName | null;
  elapsedSeconds: number;
  fps: number;
  bitrateKbps: number;
  droppedFrames: number;
  pid: number | null;
  lastError: string | null;
}

export interface PerformanceSnapshot {
  timestamp: string;
  cpuPercent: number;
  cpuCores: number;
  ramTotalBytes: number;
  ramUsedBytes: number;
  ramFreeBytes: number;
  processRssBytes: number;
  processHeapUsedBytes: number;
  gpuPercent: number | null;
  gpuName: string | null;
  vramUsedBytes: number | null;
  vramTotalBytes: number | null;
  renderingFps: number;
  outputFps: number;
  encodingFps: number;
  droppedFrames: number;
  renderingLag: boolean;
  encodingLag: boolean;
  activeCameraCount: number;
  activeEncoder: string | null;
  recordingStatus: RecordingLifecycleState;
  streamingStatus: StreamingLifecycleState;
}

export interface MediaEngineStatusSnapshot {
  initialized: boolean;
  platform: CapturePlatform;
  canvas: CanvasConfig;
  renderer: RendererCapabilities;
  encoders: EncoderAvailability;
  devices: {
    videoCount: number;
    audioInputCount: number;
    audioOutputCount: number;
    lastScannedAt: string | null;
    scanning: boolean;
  };
  inputs: ManagedInput[];
  scenes: BroadcastScene[];
  previewSceneId: string | null;
  programSceneId: string | null;
  transition: ProductionTransitionState;
  recording: RecordingStatusSnapshot;
  streaming: StreamingStatusSnapshot;
  performance: PerformanceSnapshot;
  activeChildProcesses: number;
}

export interface MediaEngineEvent {
  type:
    | 'devices-updated'
    | 'input-state'
    | 'scene-updated'
    | 'preview-changed'
    | 'program-changed'
    | 'transition-updated'
    | 'recording-state'
    | 'streaming-state'
    | 'performance'
    | 'error';
  timestamp: string;
  payload: unknown;
}
