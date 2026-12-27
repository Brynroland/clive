/**
 * Phase 6: Graphics, Overlay, Transitions & Chroma Key Engine — Shared Types
 *
 * Pure TypeScript (no enums, no Node constructor parameter properties) so Node
 * native type-stripping and esbuild/tsc both compile cleanly.
 */

export type GraphicsSourceType =
  | 'text'
  | 'image'
  | 'png'
  | 'gif'
  | 'video-alpha'
  | 'browser'
  | 'lower-third'
  | 'logo'
  | 'ticker'
  | 'scoreboard'
  | 'clock'
  | 'template';

export type GraphicsBus = 'preview' | 'program';

export type GraphicsAnimationType =
  | 'none'
  | 'fade'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down'
  | 'zoom';

export type GraphicsTextAlign = 'left' | 'center' | 'right';

export type TransitionKind = 'cut' | 'fade' | 'dissolve' | 'wipe' | 'stinger';

export type WipeDirection = 'left' | 'right' | 'up' | 'down';

export type LowerThirdPresetKind =
  | 'presenter'
  | 'guest'
  | 'programme'
  | 'location'
  | 'breaking-news'
  | 'custom';

export interface GraphicsCrop {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface GraphicsTransform {
  x: number; // 0..1 normalized (or px inside 1920x1080 space via canvas helpers)
  y: number;
  width: number;
  height: number;
  rotation: number; // degrees
  opacity: number; // 0..1
  crop: GraphicsCrop;
}

export interface GraphicsAnimationConfig {
  inType: GraphicsAnimationType;
  outType: GraphicsAnimationType;
  durationMs: number;
  holdDurationMs: number; // 0 = manual clear
}

export interface GraphicsTextStyle {
  content: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: '400' | '600' | '700' | '800';
  color: string;
  backgroundColor: string;
  backgroundOpacity: number;
  align: GraphicsTextAlign;
  paddingX: number;
  paddingY: number;
  borderRadius: number;
  shadow: boolean;
}

export interface ClockConfig {
  mode: 'clock' | 'countdown';
  format: 'HH:mm:ss' | 'HH:mm' | 'h:mm a';
  countdownTargetMs: number | null;
  prefix: string;
}

export interface ChromaKeyConfig {
  id: string;
  targetId: string;
  enabled: boolean;
  keyColor: string; // hex #RRGGBB
  similarity: number; // 0..1
  smoothness: number; // 0..1
  spillSuppression: number; // 0..1
  edgeRefine: number; // 0..1
  minAlpha: number; // 0..1
  maxAlpha: number; // 0..1
  updatedAt: number;
}

export interface LumaKeyConfig {
  id: string;
  targetId: string;
  enabled: boolean;
  threshold: number; // 0..1
  contrast: number; // 0..2
  softness: number; // 0..1
  transparency: number; // 0..1 (global opacity multiplier on remaining pixels)
  invert: boolean;
  updatedAt: number;
}

export interface KeyProcessingStats {
  totalPixels: number;
  keyedOutPixels: number;
  semiTransparentPixels: number;
  opaquePixels: number;
  spillAdjustedPixels: number;
  durationMs: number;
}

export interface GraphicsSource {
  id: string;
  name: string;
  type: GraphicsSourceType;
  enabled: boolean;
  locked: boolean;
  zIndex: number;
  previewVisible: boolean;
  programVisible: boolean;
  transform: GraphicsTransform;
  animation: GraphicsAnimationConfig;
  textStyle?: GraphicsTextStyle;
  assetId?: string;
  assetPath?: string;
  hasAlpha: boolean;
  lowerThirdId?: string;
  tickerId?: string;
  scoreboardId?: string;
  browserSourceId?: string;
  clock?: ClockConfig;
  templateId?: string;
  chromaKeyId?: string;
  lumaKeyId?: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt: number;
  updatedAt: number;
}

export interface GraphicsAsset {
  id: string;
  name: string;
  filePath: string;
  mimeType: string;
  kind: 'image' | 'png' | 'gif' | 'video-alpha' | 'html' | 'stinger';
  sizeBytes: number;
  width?: number;
  height?: number;
  pixelFormat?: string;
  hasAlpha: boolean;
  cachedAt: number;
}

export interface GraphicsTemplate {
  id: string;
  name: string;
  category: 'overlay' | 'lower-third' | 'ticker' | 'scoreboard' | 'logo';
  description: string;
  accentColor: string;
  primaryColor: string;
  secondaryColor: string;
  fontFamily: string;
  transform: GraphicsTransform;
  animation: GraphicsAnimationConfig;
  builtIn: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface LowerThirdItem {
  id: string;
  name: string;
  preset: LowerThirdPresetKind;
  lines: 2 | 3;
  line1: string;
  line2: string;
  line3: string;
  logoAssetId?: string;
  templateId?: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  fontFamily: string;
  animation: GraphicsAnimationConfig;
  hotkeySlot: number | null; // 1..6
  previewActive: boolean;
  programActive: boolean;
  autoHideAt: number | null;
  updatedAt: number;
}

export interface TickerMessage {
  id: string;
  text: string;
  tag?: string;
  enabled: boolean;
}

export interface TickerState {
  id: string;
  name: string;
  messages: TickerMessage[];
  direction: 'left' | 'right';
  speedPxPerSec: number;
  fontFamily: string;
  fontSize: number;
  textColor: string;
  backgroundColor: string;
  backgroundOpacity: number;
  spacingPx: number;
  loop: boolean;
  running: boolean;
  paused: boolean;
  previewVisible: boolean;
  programVisible: boolean;
  scrollOffsetPx: number;
  lastTickAt: number;
  updatedAt: number;
}

export interface ScoreboardData {
  homeName: string;
  awayName: string;
  homeLogoAssetId?: string;
  awayLogoAssetId?: string;
  homeScore: number;
  awayScore: number;
  periodLabel: string;
  addedTimeLabel: string;
  customLabel: string;
  timerRunning: boolean;
  timerDirection: 'up' | 'down';
  timerBaseMs: number;
  timerStartedAt: number | null;
}

export interface ScoreboardState {
  id: string;
  name: string;
  templateId: string; // decoupled visual design template
  data: ScoreboardData;
  previewVisible: boolean;
  programVisible: boolean;
  updatedAt: number;
}

export interface BrowserSourceConfig {
  id: string;
  name: string;
  mode: 'url' | 'local-html';
  url?: string;
  localFilePath?: string;
  width: number;
  height: number;
  visible: boolean;
  previewVisible: boolean;
  programVisible: boolean;
  sandboxPolicy: 'allow-scripts';
  allowNavigation: boolean;
  lastRefreshAt: number;
  status: 'ready' | 'loading' | 'error' | 'disposed';
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PlaylistItem {
  id: string;
  label: string;
  sourceId?: string;
  lowerThirdId?: string;
  kind: 'source' | 'lower-third';
  order: number;
  hotkeySlot: number | null;
  durationMs: number;
  notes: string;
}

export interface StingerConfig {
  assetId: string | null;
  filePath: string | null;
  transitionPointMs: number;
  durationMs: number;
  audioMix: boolean;
  hasAlpha: boolean;
  compatible: boolean;
  warning: string | null;
}

export interface TransitionState {
  selectedKind: TransitionKind;
  durationMs: number;
  wipeDirection: WipeDirection;
  stinger: StingerConfig;
  active: boolean;
  activeKind: TransitionKind;
  progress: number; // 0..1
  startedAt: number | null;
  fromSceneId: string | null;
  toSceneId: string | null;
  fallbackNotice: string | null;
}

export interface RenderedLayerInstruction {
  id: string;
  sourceId: string;
  name: string;
  type: GraphicsSourceType;
  bus: GraphicsBus;
  zIndex: number;
  transform: GraphicsTransform;
  hasAlpha: boolean;
  alphaPreserved: boolean;
  payload: Record<string, unknown>;
  chromaKey?: {
    enabled: boolean;
    keyColor: string;
    ffmpegFilter: string;
  };
  lumaKey?: {
    enabled: boolean;
    threshold: number;
    ffmpegFilter: string;
  };
}

export interface GraphicsCompositeFrame {
  bus: GraphicsBus;
  timestampMs: number;
  canvasWidth: number;
  canvasHeight: number;
  layers: RenderedLayerInstruction[];
  transition: {
    active: boolean;
    kind: TransitionKind;
    progress: number;
    wipeDirection: WipeDirection;
    fallbackNotice: string | null;
  };
  alphaPreserved: boolean;
}

export interface GraphicsPerformanceMetrics {
  activeSourceCount: number;
  previewLayerCount: number;
  programLayerCount: number;
  cachedAssetCount: number;
  browserSourceCount: number;
  lastRenderTimeMs: number;
  avgRenderTimeMs: number;
  maxRenderTimeMs: number;
  droppedFrames: number;
  totalFramesComposed: number;
  estimatedMemoryBytes: number;
  idle: boolean;
  updatedAt: number;
}

export interface GraphicsEngineSnapshot {
  canvasWidth: number;
  canvasHeight: number;
  sources: GraphicsSource[];
  playlist: PlaylistItem[];
  assets: GraphicsAsset[];
  templates: GraphicsTemplate[];
  lowerThirds: LowerThirdItem[];
  ticker: TickerState;
  scoreboard: ScoreboardState;
  browserSources: BrowserSourceConfig[];
  chromaKeys: ChromaKeyConfig[];
  lumaKeys: LumaKeyConfig[];
  transition: TransitionState;
  previewComposite: GraphicsCompositeFrame;
  programComposite: GraphicsCompositeFrame;
  performance: GraphicsPerformanceMetrics;
  updatedAt: number;
}

export const GRAPHICS_SOURCE_TYPES: readonly GraphicsSourceType[] = [
  'text',
  'image',
  'png',
  'gif',
  'video-alpha',
  'browser',
  'lower-third',
  'logo',
  'ticker',
  'scoreboard',
  'clock',
  'template',
] as const;

export const TRANSITION_KINDS: readonly TransitionKind[] = [
  'cut',
  'fade',
  'dissolve',
  'wipe',
  'stinger',
] as const;

export function defaultTransform(partial?: Partial<GraphicsTransform>): GraphicsTransform {
  return {
    x: partial?.x ?? 0.1,
    y: partial?.y ?? 0.1,
    width: partial?.width ?? 0.35,
    height: partial?.height ?? 0.16,
    rotation: partial?.rotation ?? 0,
    opacity: partial?.opacity ?? 1,
    crop: {
      top: partial?.crop?.top ?? 0,
      right: partial?.crop?.right ?? 0,
      bottom: partial?.crop?.bottom ?? 0,
      left: partial?.crop?.left ?? 0,
    },
  };
}

export function defaultAnimation(partial?: Partial<GraphicsAnimationConfig>): GraphicsAnimationConfig {
  return {
    inType: partial?.inType ?? 'fade',
    outType: partial?.outType ?? 'fade',
    durationMs: partial?.durationMs ?? 350,
    holdDurationMs: partial?.holdDurationMs ?? 0,
  };
}
