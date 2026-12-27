export type WorkspaceView = 'switcher' | 'graphics' | 'recordings' | 'stream' | 'output';

export type DockTab =
  | 'lyrics'
  | 'bible'
  | 'lower-thirds'
  | 'countdown'
  | 'split-screen'
  | 'audio'
  | 'recording'
  | 'graphics'
  | 'recordings'
  | 'stream'
  | 'output';

export type TransitionType =
  | 'cut'
  | 'dissolve'
  | 'dip'
  | 'dip-white'
  | 'slide-left'
  | 'slide-right'
  | 'push-left'
  | 'push-right'
  | 'push-up'
  | 'wipe-left'
  | 'wipe-right'
  | 'wipe-up'
  | 'wipe-radial'
  | 'zoom-in'
  | 'barn-door';

export type SplitLayoutId =
  | 'split-2h'
  | 'split-2v'
  | 'split-2-main-side'
  | 'split-2-pip'
  | 'split-3-main-right'
  | 'split-3-main-bottom'
  | 'split-3-cols'
  | 'split-4-grid'
  | 'split-4-main-strip'
  | 'split-4-top-bottom'
  | 'split-4-cols';

export type SplitBorderStyle = 'dark' | 'blue' | 'white' | 'none';

export interface SplitScreenState {
  visible: boolean;
  layout: SplitLayoutId;
  slots: string[];
  gap: number;
  borderStyle: SplitBorderStyle;
  showLabels: boolean;
  fitMode: FitMode;
}

export type CameraSourceKind =
  | 'image'
  | 'webcam'
  | 'screen'
  | 'video'
  | 'playlist'
  | 'slideshow'
  | 'color';

export type FitMode = 'cover' | 'contain' | 'fill';
export type PortraitFitMode = 'cover' | 'blur-fit' | 'contain';
export type RecordingMode = 'single-landscape' | 'single-portrait' | 'dual';
export type RecordingFormat = 'webm' | 'mp4' | 'mkv';
export type RecordingResolution = '1920x1080' | '1280x720' | '854x480' | '640x360';
export type RecordingDestination = 'download' | 'folder' | 'server' | 'archive';
export type RecordingPresetMode = 'obs-reference' | 'intelligent-quality' | 'automatic-performance';
export type RecordingEncoder = 'auto' | 'qsv' | 'nvenc' | 'amf' | 'x264';
export type RecordingRateControl = 'cbr' | 'icq' | 'cqp' | 'crf';
export type RecordingProfile = 'baseline' | 'main' | 'high';
export type RecordingTargetUsage = 'tu1' | 'tu2' | 'tu3' | 'tu4' | 'tu5' | 'tu6' | 'tu7';
export type RecordingLatency = 'normal' | 'low';
export type RecordingFrameRate = 30 | 60;

export interface RecordingConfiguration {
  presetMode: RecordingPresetMode;
  encoder: RecordingEncoder;
  rateControl: RecordingRateControl;
  bitrateKbps: number;
  qualityLevel: number;
  targetUsage: RecordingTargetUsage;
  profile: RecordingProfile;
  keyframeIntervalSeconds: number;
  latency: RecordingLatency;
  bFrames: number;
  format: RecordingFormat;
  audioTrack: 1;
  audioEncoder: 'ffmpeg-aac';
  audioBitrateKbps: number;
  resolution: RecordingResolution;
  fps: RecordingFrameRate;
  automaticFileSplitting: false;
  previewQuality: 'high' | 'balanced' | 'performance';
  encodingWorkload: 'quality' | 'balanced' | 'low';
}

export interface RecordingErrorInfo {
  code: string;
  category: string;
  message: string;
  timestamp: string;
  format: string;
  encoder: string;
  resolution: string;
  fps: number;
  outputPath: string;
  technicalDetail: string;
  recommendedAction: string;
}

export interface MediaVerificationInfo {
  ok: boolean;
  fileName: string;
  formatName: string;
  sizeBytes: number;
  durationSeconds: number;
  bitrateKbps: number;
  playable: boolean;
  video: {
    present: boolean;
    codec: string;
    profile: string;
    width: number;
    height: number;
    fps: number;
    pixFmt: string;
    colorSpace: string;
    colorRange: string;
  };
  audio: {
    present: boolean;
    codec: string;
    sampleRate: number;
    channels: number;
    bitrateKbps: number;
  };
  issues: string[];
  checkedAt: string;
}

export interface RecordingLiveMetrics {
  encodedFrames: number;
  fps: number;
  bitrateKbps: number;
  droppedFrames: number;
  dupFrames: number;
  fileSizeBytes: number;
  writeSpeedBps: number;
  elapsedSeconds: number;
  encodingLag: boolean;
  encoderName?: string;
}

export type AudioChannelKind = 'mic' | 'line' | 'video' | 'webcam' | 'screen';

export interface AudioChannelState {
  id: string;
  label: string;
  kind: AudioChannelKind;
  cameraId?: string;
  deviceId?: string;
  gain: number; // 0..1.5 linear multiplier
  volumeDb?: number; // logarithmic dB representation (-96..+12)
  pan: number; // -1..1
  muted: boolean;
  solo: boolean;
  playInProgram: boolean;
  audioFollowVideo: boolean;
  monitorLocal: boolean;
  monitorMode?: 'off' | 'monitor-only' | 'monitor-and-output' | 'output-only';
  syncOffsetMs?: number;
  busSends?: Array<'master' | 'mic' | 'music' | 'media' | 'aux1' | 'aux2'>;
  recordingTracks?: number[];
  dsp?: import('../utils/audioDsp').ChannelDspState;
  levelLeft: number; // 0..1
  levelRight: number; // 0..1
  peakLeftDb?: number;
  peakRightDb?: number;
  rmsLeftDb?: number;
  rmsRightDb?: number;
  peakHoldLeftDb?: number;
  peakHoldRightDb?: number;
  clipLeft?: boolean;
  clipRight?: boolean;
  isActiveOnProgram?: boolean;
  removable?: boolean;
}

export interface SlideshowSlide {
  id: string;
  src: string;
  name: string;
  assetStorageId?: string;
}

export interface SlideshowConfig {
  slides: SlideshowSlide[];
  durationSeconds: number;
  transitionSeconds: number;
  zoomEnabled: boolean;
  zoomIntensity: number; // 0.04 to 0.28
  playing: boolean;
  startedAtMs: number;
  manualSlideIndex?: number | null;
}

export interface VideoSourceConfig {
  loop: boolean;
  muted: boolean;
  volume?: number;
  playbackRate?: number;
}

export interface VideoPlaylistItem {
  id: string;
  name: string;
  src?: string;
  storageId?: string;
}

export interface VideoPlaylistConfig {
  items: VideoPlaylistItem[];
  currentIndex: number;
  playing: boolean;
  loop: boolean;
  muted: boolean;
  volume: number;
  playbackRate: number;
}

export interface CameraColorGrade {
  enabled: boolean;
  lutStorageId?: string;
  lutName?: string;
  lutIntensity: number;
  temperature: number;
  tint: number;
  exposure: number;
  contrast: number;
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  saturation: number;
  vibrance: number;
  creativeFade: number;
  creativeSharpen: number;
  creativeHue: number;
  masterCurveShadows: number;
  masterCurveMidtones: number;
  masterCurveHighlights: number;
  redCurveShadows: number;
  redCurveMidtones: number;
  redCurveHighlights: number;
  greenCurveShadows: number;
  greenCurveMidtones: number;
  greenCurveHighlights: number;
  blueCurveShadows: number;
  blueCurveMidtones: number;
  blueCurveHighlights: number;
  shadowsWheelColor: string;
  shadowsWheelLuma: number;
  midtonesWheelColor: string;
  midtonesWheelLuma: number;
  highlightsWheelColor: string;
  highlightsWheelLuma: number;
  hslEnabled: boolean;
  hslKeyColor: string;
  hslHueRange: number;
  hslSoftness: number;
  hslDenoise: number;
  hslBlur: number;
  hslSaturationMin: number;
  hslSaturationMax: number;
  hslLuminanceMin: number;
  hslLuminanceMax: number;
  hslHueShift: number;
  hslSaturation: number;
  hslTemperature: number;
  hslTint: number;
  vignetteAmount: number;
  vignetteMidpoint: number;
  vignetteRoundness: number;
  vignetteFeather: number;
}

export interface CameraSource {
  id: string;
  label: string;
  shortLabel: string;
  kind: CameraSourceKind;
  group?: string;
  locked?: boolean;
  audioEnabled?: boolean;
  src?: string;
  color?: string;
  stream?: MediaStream;
  isLiveDevice?: boolean;
  deviceId?: string;
  assetStorageId?: string;
  fitMode?: FitMode;
  overlayScale?: number;
  overlayX?: number;
  overlayY?: number;
  mirrored?: boolean;
  slideshow?: SlideshowConfig;
  videoConfig?: VideoSourceConfig;
  playlist?: VideoPlaylistConfig;
  colorGrade?: CameraColorGrade;
}

export interface LyricSlide {
  id: string;
  section: string;
  lines: string;
}

export interface Song {
  id: string;
  title: string;
  author: string;
  keySignature?: string;
  slides: LyricSlide[];
}

export type BibleTranslation =
  | 'MSG'
  | 'KJV'
  | 'NKJV'
  | 'LUG'
  | 'ASV'
  | 'AMP'
  | 'ESV'
  | 'NLT'
  | 'CSB'
  | 'NASB'
  | 'WEB'
  | 'GNT'
  | 'BSB'
  | 'BBE';

export interface BibleVerse {
  id: string;
  reference: string;
  book: string;
  chapter: number;
  verse: string;
  text: string;
  translation: BibleTranslation;
  category: string;
}

export interface BibleBookmark {
  id: string;
  reference: string;
  text: string;
  translation: string;
  bookId?: number;
  chapter?: number;
  savedAt: string;
}

export type LowerThirdStyle = 'slate' | 'minimal' | 'amber' | 'blue';
export type LowerThirdPosition = 'bottom-left' | 'bottom-center';

export interface LowerThirdPreset {
  id: string;
  name: string;
  title: string;
  subtitle: string;
  style: LowerThirdStyle;
  position: LowerThirdPosition;
}

export type OverlayButtonAssignment =
  | { kind: 'image'; id: string }
  | { kind: 'lower-third'; id: string };

export type GraphicLayout = 'lower-third' | 'fullscreen';

export interface ActiveLyricsOverlay {
  visible: boolean;
  songTitle: string;
  section: string;
  text: string;
  layout: GraphicLayout;
  fontSize: number;
}

export interface ActiveBibleOverlay {
  visible: boolean;
  reference: string;
  text: string;
  translation: string;
  layout: GraphicLayout;
}

export interface ActiveLowerThirdOverlay {
  visible: boolean;
  title: string;
  subtitle: string;
  style: LowerThirdStyle;
  position: LowerThirdPosition;
}

export type CountdownLayout = 'fullscreen' | 'corner';

export interface CountdownState {
  visible: boolean;
  running: boolean;
  remainingSeconds: number;
  initialSeconds: number;
  title: string;
  subtitle: string;
  layout: CountdownLayout;
  autoSwitchCameraId: string | null;
}

export interface RecordingItem {
  id: string;
  title: string;
  speaker: string;
  createdAt: string;
  durationSeconds: number;
  sizeBytes: number;
  mimeType: string;
  blobUrl?: string;
  hasLiveBlob: boolean;
  aspectRatio?: '16:9' | '9:16';
  resolution?: RecordingResolution;
  format?: RecordingFormat;
  fileName?: string;
  archiveStorageId?: string;
  destination?: RecordingDestination;
  savedToLabel?: string;
}

export type StreamResolution = '1280x720' | '1920x1080';
export type StreamFrameRate = 25 | 30 | 50 | 60;
export type StreamEncoder = 'auto' | 'software' | 'nvenc' | 'qsv' | 'amf';
export type StreamRetryLimit = 0 | 1 | 3 | 5;
export type StreamEncoderPreset = 'fast' | 'balanced' | 'quality';
export type StreamPrivacy = 'public' | 'unlisted' | 'private';
export type StreamPlatform = 'youtube' | 'tiktok';
export type PgmOutputId = 'rtmp' | 'srt';
export type PgmOutputResolution = '1280x720' | '1920x1080';
export type PgmSrtMode = 'caller' | 'listener' | 'rendezvous';

export interface PgmOutputSettings {
  rtmpUrl: string;
  rtmpStreamKey: string;
  srtAddress: string;
  srtPort: number;
  srtMode: PgmSrtMode;
  srtLatencyMs: number;
  srtStreamId: string;
  srtPassphrase: string;
  resolution: PgmOutputResolution;
  fps: StreamFrameRate;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  encoder: StreamEncoder;
  encoderPreset: StreamEncoderPreset;
}

export interface StreamSettings {
  youtubeEnabled: boolean;
  rtmpUrl: string;
  streamKey: string;
  backupUrl: string;
  tiktokEnabled: boolean;
  tiktokRtmpUrl: string;
  tiktokStreamKey: string;
  broadcastTitle: string;
  broadcastDescription: string;
  privacy: StreamPrivacy;
  resolution: StreamResolution;
  fps: StreamFrameRate;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  encoder: StreamEncoder;
  encoderPreset: StreamEncoderPreset;
  reconnectLimit: StreamRetryLimit;
  recordBitrateKbps: number;
  recordResolution: RecordingResolution;
  youtubeChannelName: string;
  recordWhileStreaming: boolean;
}

export interface HardwareScanResult {
  cpuCores: number;
  ramGb: number | null;
  gpuVendor: string;
  gpuRenderer: string;
  networkType: string;
  downlinkMbps: number | null;
  benchmarkFps: number;
  tier: 'Performance' | 'Balanced' | 'Studio HD' | 'Pro FHD';
  summary: string;
  recommended: {
    resolution: StreamResolution;
    fps: 30 | 60;
    videoBitrateKbps: number;
    audioBitrateKbps: number;
    recordResolution: StreamResolution;
    recordBitrateKbps: number;
  };
  scannedAt: string;
}
