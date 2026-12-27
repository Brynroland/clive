import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { InputManager } from './InputManager.ts';
import type { SceneManager } from './SceneManager.ts';
import type {
  CaptureBackend,
  LayerCrop,
  ManagedInput,
} from './types.ts';

export type SourceCategory = 'video' | 'audio' | 'graphics';

export type SourceType =
  | 'camera'
  | 'capture-card'
  | 'ndi'
  | 'network-video'
  | 'screen-capture'
  | 'window-capture'
  | 'video-file'
  | 'image'
  | 'browser-source'
  | 'microphone'
  | 'audio-interface'
  | 'desktop-audio'
  | 'capture-card-audio'
  | 'media-audio'
  | 'network-audio'
  | 'image-sequence'
  | 'text'
  | 'browser-graphics'
  | 'transparent-video';

export type SourceConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'live'
  | 'signal-loss'
  | 'busy'
  | 'disconnected'
  | 'unavailable'
  | 'error';

export type SourceOrientation = '0' | '90' | '180' | '270';

export interface SourceAudioConfig {
  enabled: boolean;
  useEmbeddedAudio: boolean;
  separateDeviceId: string | null;
  sampleRate: 44100 | 48000;
  channels: 1 | 2;
  gain: number;
  muted: boolean;
  monitoring: 'off' | 'monitor-only' | 'monitor-and-output';
}

export interface SourceVideoProperties {
  exposure: number | null;
  focus: number | null;
  whiteBalance: number | null;
  brightness: number | null;
  contrast: number | null;
  autoReconnect: boolean;
  connectTimeoutMs: number;
}

export interface SourceTransform {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  fitMode: 'cover' | 'contain' | 'stretch';
  crop: LayerCrop;
}

export interface SourceFilterConfig {
  id: string;
  type: 'color-grade' | 'gain' | 'crop-pad' | 'noise-gate' | 'compressor';
  label: string;
  enabled: boolean;
  params: Record<string, number | string | boolean>;
}

export interface SourceMediaConfig {
  filePath?: string;
  url?: string;
  loop?: boolean;
  playbackRate?: number;
  textContent?: string;
  fontSize?: number;
  textColor?: string;
  hdmiOrSdiInput?: 'auto' | 'hdmi' | 'sdi';
}

export interface SourceRecord {
  id: string;
  name: string;
  sourceType: SourceType;
  category: SourceCategory;
  group: string;
  enabled: boolean;
  locked: boolean;
  order: number;
  deviceId: string | null;
  deviceName: string | null;
  backend: CaptureBackend | null;
  resolution: { width: number; height: number };
  fps: number;
  pixelFormat: string;
  aspectRatio: '16:9' | '9:16' | '4:3' | '1:1' | 'auto';
  orientation: SourceOrientation;
  connectionStatus: SourceConnectionStatus;
  audio: SourceAudioConfig;
  videoProperties: SourceVideoProperties;
  transform: SourceTransform;
  filters: SourceFilterConfig[];
  media: SourceMediaConfig;
  sceneIds: string[];
  sharedSessionKey: string | null;
  lastError: string | null;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InputTypeCatalogItem {
  type: SourceType;
  category: SourceCategory;
  label: string;
  description: string;
  availability: 'supported' | 'browser-only' | 'requires-addon';
  availabilityNote: string;
}

export const INPUT_TYPE_CATALOG: InputTypeCatalogItem[] = [
  // Video
  { type: 'camera', category: 'video', label: 'Camera', description: 'Internal webcams and USB cameras', availability: 'supported', availabilityNote: 'Supported via OS capture (dshow/v4l2/avfoundation) and browser media devices.' },
  { type: 'capture-card', category: 'video', label: 'Capture Card', description: 'HDMI / SDI capture devices', availability: 'supported', availabilityNote: 'Uses DirectShow/V4L2 where exposed; vendor SDK/Media Foundation requires native Windows addon.' },
  { type: 'ndi', category: 'video', label: 'NDI', description: 'Network Device Interface video streams', availability: 'requires-addon', availabilityNote: 'Requires NDI SDK native runtime addon.' },
  { type: 'network-video', category: 'video', label: 'Network Video', description: 'RTSP / SRT / RTMP IP cameras', availability: 'supported', availabilityNote: 'Ingest supported through FFmpeg URL input validation.' },
  { type: 'screen-capture', category: 'video', label: 'Screen Capture', description: 'Full monitor or display output', availability: 'browser-only', availabilityNote: 'Handled via Electron desktopCapturer / getDisplayMedia.' },
  { type: 'window-capture', category: 'video', label: 'Window Capture', description: 'Single application window', availability: 'browser-only', availabilityNote: 'Handled via Electron desktopCapturer / getDisplayMedia.' },
  { type: 'video-file', category: 'video', label: 'Video File', description: 'MP4, MOV, MKV, AVI, WebM media files', availability: 'supported', availabilityNote: 'Supported via local media player and FFmpeg normalization.' },
  { type: 'image', category: 'video', label: 'Image', description: 'PNG, JPG, BMP, WebP, GIF still image', availability: 'supported', availabilityNote: 'Alpha transparency preserved for PNG/WebP.' },
  { type: 'browser-source', category: 'video', label: 'Browser Source', description: 'Embedded web page or overlay URL', availability: 'requires-addon', availabilityNote: 'Dedicated offscreen Chromium source scheduled for a later phase.' },
  // Audio
  { type: 'microphone', category: 'audio', label: 'Microphone', description: 'Internal or USB microphones', availability: 'supported', availabilityNote: '48 kHz stereo capture via OS backend or Web Audio.' },
  { type: 'audio-interface', category: 'audio', label: 'Audio Interface', description: 'USB/XLR studio interfaces', availability: 'supported', availabilityNote: '48 kHz stereo capture via OS backend or Web Audio.' },
  { type: 'desktop-audio', category: 'audio', label: 'Desktop Audio', description: 'System loopback audio', availability: 'browser-only', availabilityNote: 'Supported on Windows via display loopback; native WASAPI requires Windows addon.' },
  { type: 'capture-card-audio', category: 'audio', label: 'Capture Card Audio', description: 'Embedded HDMI/SDI audio stream', availability: 'supported', availabilityNote: 'Available when exposed as a paired OS audio device.' },
  { type: 'media-audio', category: 'audio', label: 'Media Audio', description: 'Audio track from video/playlist inputs', availability: 'supported', availabilityNote: 'Routed through the 48 kHz Audio Mixer.' },
  { type: 'network-audio', category: 'audio', label: 'Network Audio', description: 'AES67 / SRT / RTSP audio feeds', availability: 'requires-addon', availabilityNote: 'Requires dedicated network audio receiver addon.' },
  // Graphics
  { type: 'image-sequence', category: 'graphics', label: 'Image Sequence', description: 'Timed slideshow of still images', availability: 'supported', availabilityNote: 'Supported with crossfade transitions and zoom.' },
  { type: 'text', category: 'graphics', label: 'Text', description: 'Dynamic broadcast text layer', availability: 'supported', availabilityNote: 'Rendered directly onto the canvas compositor.' },
  { type: 'browser-graphics', category: 'graphics', label: 'Browser Graphics', description: 'HTML/CSS animated lower thirds', availability: 'requires-addon', availabilityNote: 'Dedicated offscreen Chromium graphics source scheduled for a later phase.' },
  { type: 'transparent-video', category: 'graphics', label: 'Transparent Video', description: 'Alpha-channel stingers and overlays', availability: 'supported', availabilityNote: 'Supports WebM VP8/VP9 alpha playback.' },
];

const SOURCE_CATEGORY_MAP = new Map<SourceType, SourceCategory>(
  INPUT_TYPE_CATALOG.map((item) => [item.type, item.category])
);

const DEFAULT_AUDIO: SourceAudioConfig = {
  enabled: true,
  useEmbeddedAudio: true,
  separateDeviceId: null,
  sampleRate: 48000,
  channels: 2,
  gain: 1,
  muted: false,
  monitoring: 'off',
};

const DEFAULT_VIDEO_PROPS: SourceVideoProperties = {
  exposure: null,
  focus: null,
  whiteBalance: null,
  brightness: null,
  contrast: null,
  autoReconnect: true,
  connectTimeoutMs: 15_000,
};

const DEFAULT_TRANSFORM: SourceTransform = {
  x: 0,
  y: 0,
  width: 1,
  height: 1,
  rotation: 0,
  opacity: 1,
  fitMode: 'cover',
  crop: { top: 0, right: 0, bottom: 0, left: 0 },
};

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function isSafeUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return ['http:', 'https:', 'rtsp:', 'rtmp:', 'rtmps:', 'srt:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

function computeSharedSessionKey(source: Pick<SourceRecord, 'sourceType' | 'deviceId' | 'backend'>): string | null {
  if (!source.deviceId) return null;
  if (
    source.sourceType === 'camera' ||
    source.sourceType === 'capture-card' ||
    source.sourceType === 'microphone' ||
    source.sourceType === 'audio-interface' ||
    source.sourceType === 'capture-card-audio'
  ) {
    return `${source.backend ?? 'default'}:${source.deviceId}`;
  }
  return null;
}

function cloneSource(record: SourceRecord): SourceRecord {
  return {
    ...record,
    resolution: { ...record.resolution },
    audio: { ...record.audio },
    videoProperties: { ...record.videoProperties },
    transform: {
      ...record.transform,
      crop: { ...record.transform.crop },
    },
    filters: record.filters.map((f) => ({ ...f, params: { ...f.params } })),
    media: { ...record.media },
    sceneIds: [...record.sceneIds],
  };
}

export interface CreateSourceInput {
  id?: string;
  name: string;
  sourceType: SourceType;
  group?: string;
  deviceId?: string | null;
  deviceName?: string | null;
  backend?: CaptureBackend | null;
  resolution?: { width: number; height: number };
  fps?: number;
  pixelFormat?: string;
  aspectRatio?: SourceRecord['aspectRatio'];
  orientation?: SourceOrientation;
  audio?: Partial<SourceAudioConfig>;
  videoProperties?: Partial<SourceVideoProperties>;
  transform?: Partial<SourceTransform>;
  filters?: SourceFilterConfig[];
  media?: SourceMediaConfig;
  enabled?: boolean;
  locked?: boolean;
}

export class SourceRegistry {
  private readonly storagePath: string | null;
  private readonly inputManager: InputManager;
  private readonly sceneManager: SceneManager;
  private readonly sources = new Map<string, SourceRecord>();
  /** Maps sharedSessionKey -> Set of sourceIds actively holding the capture session. */
  private readonly sessionOwners = new Map<string, Set<string>>();
  private readonly onChange: (sources: SourceRecord[]) => void;

  constructor(options: {
    storagePath?: string | null;
    inputManager: InputManager;
    sceneManager: SceneManager;
    onChange?: (sources: SourceRecord[]) => void;
  }) {
    this.storagePath = options.storagePath ?? null;
    this.inputManager = options.inputManager;
    this.sceneManager = options.sceneManager;
    this.onChange = options.onChange ?? (() => undefined);
    this.loadFromDisk();
  }

  getCatalog(): InputTypeCatalogItem[] {
    return INPUT_TYPE_CATALOG.map((item) => ({ ...item }));
  }

  list(): SourceRecord[] {
    return Array.from(this.sources.values())
      .sort((a, b) => a.order - b.order)
      .map(cloneSource);
  }

  get(id: string): SourceRecord | null {
    const found = this.sources.get(id);
    return found ? cloneSource(found) : null;
  }

  getSharedSessionOwnerCount(sharedSessionKey: string): number {
    return this.sessionOwners.get(sharedSessionKey)?.size ?? 0;
  }

  create(input: CreateSourceInput): SourceRecord {
    const category = SOURCE_CATEGORY_MAP.get(input.sourceType);
    if (!category) {
      throw new Error(`Unsupported source type: ${input.sourceType}`);
    }
    const cleanName = input.name.trim().slice(0, 80);
    if (!cleanName) {
      throw new Error('Source name is required.');
    }
    if (input.media?.url && !isSafeUrl(input.media.url)) {
      throw new Error('Media URL must use http, https, rtsp, rtmp, rtmps, or srt.');
    }

    const now = new Date().toISOString();
    const id = input.id?.trim() || `src-${crypto.randomUUID().slice(0, 8)}`;
    const width = clamp(Math.round(input.resolution?.width ?? 1920), 160, 3840);
    const height = clamp(Math.round(input.resolution?.height ?? 1080), 90, 2160);
    const fps = clamp(Math.round(input.fps ?? 30), 1, 120);

    const record: SourceRecord = {
      id,
      name: cleanName,
      sourceType: input.sourceType,
      category,
      group: (input.group ?? '').trim().slice(0, 40),
      enabled: input.enabled ?? true,
      locked: input.locked ?? false,
      order: this.sources.size,
      deviceId: input.deviceId?.trim() || null,
      deviceName: input.deviceName?.trim() || null,
      backend: input.backend ?? null,
      resolution: { width, height },
      fps,
      pixelFormat: (input.pixelFormat ?? 'yuv420p').trim().slice(0, 24) || 'yuv420p',
      aspectRatio: input.aspectRatio ?? '16:9',
      orientation: input.orientation ?? '0',
      connectionStatus: 'idle',
      audio: {
        ...DEFAULT_AUDIO,
        ...(input.audio ?? {}),
        sampleRate: input.audio?.sampleRate === 44100 ? 44100 : 48000,
        channels: input.audio?.channels === 1 ? 1 : 2,
        gain: clamp(input.audio?.gain ?? 1, 0, 2),
      },
      videoProperties: {
        ...DEFAULT_VIDEO_PROPS,
        ...(input.videoProperties ?? {}),
        connectTimeoutMs: clamp(
          Math.round(input.videoProperties?.connectTimeoutMs ?? 15_000),
          2000,
          60_000
        ),
      },
      transform: {
        ...DEFAULT_TRANSFORM,
        ...(input.transform ?? {}),
        opacity: clamp(input.transform?.opacity ?? 1, 0, 1),
        rotation: clamp(input.transform?.rotation ?? 0, -360, 360),
        crop: {
          top: clamp(input.transform?.crop?.top ?? 0, 0, 0.9),
          right: clamp(input.transform?.crop?.right ?? 0, 0, 0.9),
          bottom: clamp(input.transform?.crop?.bottom ?? 0, 0, 0.9),
          left: clamp(input.transform?.crop?.left ?? 0, 0, 0.9),
        },
      },
      filters: (input.filters ?? []).map((f) => ({
        ...f,
        params: { ...(f.params ?? {}) },
      })),
      media: { ...(input.media ?? {}) },
      sceneIds: [],
      sharedSessionKey: null,
      lastError: null,
      errorCode: null,
      createdAt: now,
      updatedAt: now,
    };
    record.sharedSessionKey = computeSharedSessionKey(record);

    this.sources.set(id, record);
    this.persistToDisk();
    this.emitChange();
    return cloneSource(record);
  }

  update(id: string, patch: Partial<Omit<SourceRecord, 'id' | 'createdAt' | 'sourceType' | 'category'>>): SourceRecord {
    const existing = this.sources.get(id);
    if (!existing) throw new Error(`Source not found: ${id}`);

    if (patch.name !== undefined) {
      const cleanName = patch.name.trim().slice(0, 80);
      if (!cleanName) throw new Error('Source name cannot be empty.');
      existing.name = cleanName;
    }
    if (patch.media?.url && !isSafeUrl(patch.media.url)) {
      throw new Error('Media URL must use http, https, rtsp, rtmp, rtmps, or srt.');
    }
    if (patch.group !== undefined) existing.group = patch.group.trim().slice(0, 40);
    if (patch.enabled !== undefined) existing.enabled = Boolean(patch.enabled);
    if (patch.locked !== undefined) existing.locked = Boolean(patch.locked);
    if (patch.deviceId !== undefined) existing.deviceId = patch.deviceId?.trim() || null;
    if (patch.deviceName !== undefined) existing.deviceName = patch.deviceName?.trim() || null;
    if (patch.backend !== undefined) existing.backend = patch.backend ?? null;
    if (patch.resolution) {
      existing.resolution = {
        width: clamp(Math.round(patch.resolution.width), 160, 3840),
        height: clamp(Math.round(patch.resolution.height), 90, 2160),
      };
    }
    if (patch.fps !== undefined) existing.fps = clamp(Math.round(patch.fps), 1, 120);
    if (patch.pixelFormat !== undefined) {
      existing.pixelFormat = patch.pixelFormat.trim().slice(0, 24) || 'yuv420p';
    }
    if (patch.aspectRatio !== undefined) existing.aspectRatio = patch.aspectRatio;
    if (patch.orientation !== undefined) existing.orientation = patch.orientation;
    if (patch.audio) {
      existing.audio = {
        ...existing.audio,
        ...patch.audio,
        sampleRate: patch.audio.sampleRate === 44100 ? 44100 : patch.audio.sampleRate === 48000 ? 48000 : existing.audio.sampleRate,
        channels: patch.audio.channels === 1 ? 1 : patch.audio.channels === 2 ? 2 : existing.audio.channels,
        gain: clamp(patch.audio.gain ?? existing.audio.gain, 0, 2),
      };
    }
    if (patch.videoProperties) {
      existing.videoProperties = {
        ...existing.videoProperties,
        ...patch.videoProperties,
        connectTimeoutMs: clamp(
          Math.round(patch.videoProperties.connectTimeoutMs ?? existing.videoProperties.connectTimeoutMs),
          2000,
          60_000
        ),
      };
    }
    if (patch.transform) {
      existing.transform = {
        ...existing.transform,
        ...patch.transform,
        opacity: clamp(patch.transform.opacity ?? existing.transform.opacity, 0, 1),
        rotation: clamp(patch.transform.rotation ?? existing.transform.rotation, -360, 360),
        crop: {
          top: clamp(patch.transform.crop?.top ?? existing.transform.crop.top, 0, 0.9),
          right: clamp(patch.transform.crop?.right ?? existing.transform.crop.right, 0, 0.9),
          bottom: clamp(patch.transform.crop?.bottom ?? existing.transform.crop.bottom, 0, 0.9),
          left: clamp(patch.transform.crop?.left ?? existing.transform.crop.left, 0, 0.9),
        },
      };
    }
    if (patch.filters) {
      existing.filters = patch.filters.map((f) => ({ ...f, params: { ...(f.params ?? {}) } }));
    }
    if (patch.media) {
      existing.media = { ...existing.media, ...patch.media };
    }
    existing.sharedSessionKey = computeSharedSessionKey(existing);
    existing.updatedAt = new Date().toISOString();

    this.persistToDisk();
    this.emitChange();
    return cloneSource(existing);
  }

  duplicate(id: string): SourceRecord {
    const existing = this.sources.get(id);
    if (!existing) throw new Error(`Source not found: ${id}`);
    return this.create({
      name: `${existing.name} (Copy)`.slice(0, 80),
      sourceType: existing.sourceType,
      group: existing.group,
      deviceId: existing.deviceId,
      deviceName: existing.deviceName,
      backend: existing.backend,
      resolution: { ...existing.resolution },
      fps: existing.fps,
      pixelFormat: existing.pixelFormat,
      aspectRatio: existing.aspectRatio,
      orientation: existing.orientation,
      audio: { ...existing.audio },
      videoProperties: { ...existing.videoProperties },
      transform: { ...existing.transform, crop: { ...existing.transform.crop } },
      filters: existing.filters.map((f) => ({ ...f, params: { ...f.params } })),
      media: { ...existing.media },
      enabled: existing.enabled,
      locked: false,
    });
  }

  reorder(orderedIds: string[]): SourceRecord[] {
    let idx = 0;
    const seen = new Set<string>();
    for (const id of orderedIds) {
      const src = this.sources.get(id);
      if (src && !seen.has(id)) {
        src.order = idx++;
        seen.add(id);
      }
    }
    for (const src of this.sources.values()) {
      if (!seen.has(src.id)) {
        src.order = idx++;
      }
    }
    this.persistToDisk();
    this.emitChange();
    return this.list();
  }

  attachToScene(
    sourceId: string,
    sceneId: string,
    overrides?: { visible?: boolean; transform?: Partial<SourceTransform> }
  ): SourceRecord {
    const source = this.sources.get(sourceId);
    if (!source) throw new Error(`Source not found: ${sourceId}`);
    const scene = this.sceneManager.getScene(sceneId);
    if (!scene) throw new Error(`Scene not found: ${sceneId}`);

    if (!source.sceneIds.includes(sceneId)) {
      source.sceneIds.push(sceneId);
      source.updatedAt = new Date().toISOString();
    }

    const t = overrides?.transform ?? source.transform;
    this.sceneManager.upsertLayer(sceneId, {
      id: `layer-${source.id}`,
      sourceId: source.id,
      label: source.name,
      visible: overrides?.visible ?? source.enabled,
      locked: source.locked,
      x: t.x ?? source.transform.x,
      y: t.y ?? source.transform.y,
      width: t.width ?? source.transform.width,
      height: t.height ?? source.transform.height,
      fitMode: t.fitMode ?? source.transform.fitMode,
      opacity: t.opacity ?? source.transform.opacity,
      crop: t.crop ?? source.transform.crop,
    });

    this.persistToDisk();
    this.emitChange();
    return cloneSource(source);
  }

  detachFromScene(sourceId: string, sceneId: string): SourceRecord {
    const source = this.sources.get(sourceId);
    if (!source) throw new Error(`Source not found: ${sourceId}`);
    source.sceneIds = source.sceneIds.filter((id) => id !== sceneId);
    source.updatedAt = new Date().toISOString();
    this.sceneManager.removeLayer(sceneId, `layer-${source.id}`);
    this.persistToDisk();
    this.emitChange();
    return cloneSource(source);
  }

  /**
   * Connects a source lazily using shared capture session reference counting.
   * Multiple sources referencing the same device reuse ONE capture session.
   */
  async connect(id: string): Promise<SourceRecord> {
    const source = this.sources.get(id);
    if (!source) throw new Error(`Source not found: ${id}`);

    const sessionKey = source.sharedSessionKey ?? source.id;
    const isAudio = source.category === 'audio';

    if (!source.deviceId || !source.backend) {
      source.connectionStatus = 'live';
      source.lastError = null;
      source.errorCode = null;
      source.updatedAt = new Date().toISOString();
      this.persistToDisk();
      this.emitChange();
      return cloneSource(source);
    }

    let owners = this.sessionOwners.get(sessionKey);
    const alreadyOpen = owners && owners.size > 0;
    if (!owners) {
      owners = new Set<string>();
      this.sessionOwners.set(sessionKey, owners);
    }
    owners.add(source.id);

    if (alreadyOpen) {
      // Reuse the existing capture session instead of opening a duplicate device handle!
      const existingInput = this.inputManager.getInput(sessionKey);
      source.connectionStatus =
        existingInput?.state === 'error'
          ? 'error'
          : existingInput?.state === 'connecting'
          ? 'connecting'
          : 'live';
      source.lastError = existingInput?.lastError ?? null;
      source.errorCode = existingInput?.errorCode ?? null;
      source.updatedAt = new Date().toISOString();
      this.persistToDisk();
      this.emitChange();
      return cloneSource(source);
    }

    source.connectionStatus = 'connecting';
    source.lastError = null;
    source.errorCode = null;
    this.emitChange();

    const managed = await this.inputManager.connectInput({
      id: sessionKey,
      label: source.name,
      kind: isAudio ? 'audio-input' : 'video',
      deviceId: source.deviceId,
      deviceName: source.deviceName || source.deviceId,
      backend: source.backend,
      width: source.resolution.width,
      height: source.resolution.height,
      fps: source.fps,
      pixelFormat: source.pixelFormat,
      sampleRate: source.audio.sampleRate,
      channels: source.audio.channels,
    });

    this.syncFromManagedInput(managed);
    if (managed.state === 'error') {
      owners.delete(source.id);
      if (owners.size === 0) this.sessionOwners.delete(sessionKey);
    }
    return cloneSource(source);
  }

  async disconnect(id: string): Promise<SourceRecord> {
    const source = this.sources.get(id);
    if (!source) throw new Error(`Source not found: ${id}`);

    const sessionKey = source.sharedSessionKey ?? source.id;
    const owners = this.sessionOwners.get(sessionKey);
    if (owners) {
      owners.delete(source.id);
      if (owners.size === 0) {
        this.sessionOwners.delete(sessionKey);
        await this.inputManager.disconnectInput(sessionKey);
      }
    }

    source.connectionStatus = 'disconnected';
    source.updatedAt = new Date().toISOString();
    this.persistToDisk();
    this.emitChange();
    return cloneSource(source);
  }

  async reconnect(id: string): Promise<SourceRecord> {
    await this.disconnect(id);
    return this.connect(id);
  }

  async remove(id: string): Promise<boolean> {
    const source = this.sources.get(id);
    if (!source) return false;
    await this.disconnect(id);
    for (const sceneId of [...source.sceneIds]) {
      this.sceneManager.removeLayer(sceneId, `layer-${source.id}`);
    }
    this.sources.delete(id);
    this.persistToDisk();
    this.emitChange();
    return true;
  }

  /**
   * Mirrors real capture-session lifecycle updates back to every source
   * sharing that physical device session.
   */
  syncFromManagedInput(input: ManagedInput): void {
    const owners = this.sessionOwners.get(input.config.id);
    let changed = false;
    for (const source of this.sources.values()) {
      const key = source.sharedSessionKey ?? source.id;
      if (key !== input.config.id && !owners?.has(source.id)) continue;
      let nextStatus: SourceConnectionStatus = 'idle';
      if (input.state === 'live') nextStatus = 'live';
      else if (input.state === 'connecting') nextStatus = 'connecting';
      else if (input.state === 'disconnected') nextStatus = 'disconnected';
      else if (input.state === 'error') {
        nextStatus =
          input.errorCode === 'CAPTURE_DEVICE_BUSY'
            ? 'busy'
            : input.errorCode === 'CAPTURE_DEVICE_NOT_FOUND'
            ? 'signal-loss'
            : 'error';
      }
      if (source.connectionStatus !== nextStatus || source.lastError !== input.lastError) {
        source.connectionStatus = nextStatus;
        source.lastError = input.lastError;
        source.errorCode = input.errorCode;
        source.updatedAt = new Date().toISOString();
        changed = true;
      }
    }
    if (changed) {
      this.persistToDisk();
      this.emitChange();
    }
  }

  private loadFromDisk(): void {
    if (!this.storagePath || !fs.existsSync(this.storagePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.storagePath, 'utf8'));
      if (!Array.isArray(raw)) return;
      for (const item of raw) {
        if (item && typeof item.id === 'string' && typeof item.name === 'string') {
          this.sources.set(item.id, {
            ...item,
            // Never auto-open hardware devices on restart (lazy initialization).
            connectionStatus: 'idle',
            lastError: null,
            errorCode: null,
          });
        }
      }
    } catch {
      // Ignore malformed registry file rather than crashing engine startup.
    }
  }

  private persistToDisk(): void {
    if (!this.storagePath) return;
    try {
      fs.mkdirSync(path.dirname(this.storagePath), { recursive: true });
      const tmpPath = `${this.storagePath}.${process.pid}.tmp`;
      const serialized = JSON.stringify(this.list(), null, 2);
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, this.storagePath);
    } catch {
      // Non-fatal persistence error; in-memory state stays authoritative.
    }
  }

  private emitChange(): void {
    this.onChange(this.list());
  }
}
