export interface EnginePerformanceStats {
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
  recordingStatus: string;
  streamingStatus: string;
}

export interface EngineEncoderAvailability {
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
  preferredHardware: 'nvenc' | 'qsv' | 'amf' | 'x264' | null;
  checkedAt: string | null;
}

export interface EngineDeviceDescriptor {
  id: string;
  name: string;
  type: string;
  kind: 'video' | 'audio-input' | 'audio-output';
  backend: string;
  supportedResolutions: Array<{ width: number; height: number }>;
  supportedFrameRates: number[];
  supportedPixelFormats: string[];
  status: string;
}

export interface EngineStatusResponse {
  initialized: boolean;
  platform: string;
  canvas: {
    canvasWidth: number;
    canvasHeight: number;
    outputWidth: number;
    outputHeight: number;
    fps: 30 | 60;
    pixelFormat: string;
  };
  renderer: {
    backend: string;
    gpuAccelerated: boolean;
    zeroCopySupported: boolean;
    notes: string;
  };
  encoders: EngineEncoderAvailability;
  devices: {
    videoCount: number;
    audioInputCount: number;
    audioOutputCount: number;
    lastScannedAt: string | null;
    scanning: boolean;
  };
  performance: EnginePerformanceStats;
  activeChildProcesses: number;
}

export interface EngineSourceCatalogItem {
  type: string;
  category: 'video' | 'audio' | 'graphics';
  label: string;
  description: string;
  availability: 'supported' | 'browser-only' | 'requires-addon';
  availabilityNote: string;
}

export interface EngineSourceRecord {
  id: string;
  name: string;
  sourceType: string;
  category: 'video' | 'audio' | 'graphics';
  group: string;
  enabled: boolean;
  locked: boolean;
  order: number;
  deviceId: string | null;
  deviceName: string | null;
  backend: string | null;
  resolution: { width: number; height: number };
  fps: number;
  pixelFormat: string;
  aspectRatio: '16:9' | '9:16' | '4:3' | '1:1' | 'auto';
  orientation: '0' | '90' | '180' | '270';
  connectionStatus:
    | 'idle'
    | 'connecting'
    | 'live'
    | 'signal-loss'
    | 'busy'
    | 'disconnected'
    | 'unavailable'
    | 'error';
  audio: {
    enabled: boolean;
    useEmbeddedAudio: boolean;
    separateDeviceId: string | null;
    sampleRate: 44100 | 48000;
    channels: 1 | 2;
    gain: number;
    muted: boolean;
    monitoring: 'off' | 'monitor-only' | 'monitor-and-output';
  };
  videoProperties: {
    exposure: number | null;
    focus: number | null;
    whiteBalance: number | null;
    brightness: number | null;
    contrast: number | null;
    autoReconnect: boolean;
    connectTimeoutMs: number;
  };
  transform: {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    opacity: number;
    fitMode: 'cover' | 'contain' | 'stretch';
    crop: { top: number; right: number; bottom: number; left: number };
  };
  filters: Array<{
    id: string;
    type: string;
    label: string;
    enabled: boolean;
    params: Record<string, number | string | boolean>;
  }>;
  media: {
    filePath?: string;
    url?: string;
    loop?: boolean;
    playbackRate?: number;
    textContent?: string;
    fontSize?: number;
    textColor?: string;
    hdmiOrSdiInput?: 'auto' | 'hdmi' | 'sdi';
  };
  sceneIds: string[];
  sharedSessionKey: string | null;
  lastError: string | null;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export type EngineIpcAction =
  | 'status'
  | 'performance'
  | 'devices'
  | 'devices:refresh'
  | 'encoders'
  | 'encoders:refresh'
  | 'program:cut'
  | 'program:transition'
  | 'catalog'
  | 'sources'
  | 'sources:create'
  | 'sources:update'
  | 'sources:delete'
  | 'sources:duplicate'
  | 'sources:connect'
  | 'sources:disconnect'
  | 'sources:reconnect'
  | 'sources:reorder';

async function invokeEngine<T>(
  action: EngineIpcAction,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  payload?: Record<string, unknown>
): Promise<T> {
  if (typeof window !== 'undefined' && window.bryneticDesktop?.engineInvoke) {
    return (await window.bryneticDesktop.engineInvoke(action, payload)) as T;
  }

  const response = await fetch(path, {
    method,
    headers: payload && method !== 'DELETE' ? { 'Content-Type': 'application/json' } : undefined,
    body: payload && method !== 'DELETE' ? JSON.stringify(payload) : undefined,
    cache: 'no-store',
  });
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(errText || `Media engine request failed (${response.status}).`);
  }
  return (await response.json()) as T;
}

export const mediaEngineClient = {
  getStatus: () => invokeEngine<EngineStatusResponse>('status', 'GET', '/api/engine/status'),
  getPerformance: () =>
    invokeEngine<EnginePerformanceStats>('performance', 'GET', '/api/engine/performance'),
  getDevices: () =>
    invokeEngine<{
      devices: EngineDeviceDescriptor[];
      scanning: boolean;
      lastScannedAt: string | null;
    }>('devices', 'GET', '/api/engine/devices'),
  refreshDevices: () =>
    invokeEngine<{
      devices: EngineDeviceDescriptor[];
      lastScannedAt: string | null;
    }>('devices:refresh', 'POST', '/api/engine/devices/refresh'),
  getEncoders: () =>
    invokeEngine<{ availability: EngineEncoderAvailability }>(
      'encoders',
      'GET',
      '/api/engine/encoders'
    ),
  refreshEncoders: () =>
    invokeEngine<{ availability: EngineEncoderAvailability }>(
      'encoders:refresh',
      'POST',
      '/api/engine/encoders/refresh'
    ),
  cut: () =>
    invokeEngine<{ previewSceneId: string | null; programSceneId: string | null }>(
      'program:cut',
      'POST',
      '/api/engine/program/cut'
    ),
  transition: (type: 'cut' | 'fade', durationMs: number) =>
    invokeEngine('program:transition', 'POST', '/api/engine/program/transition', {
      type,
      durationMs,
    }),
  getCatalog: () =>
    invokeEngine<{ catalog: EngineSourceCatalogItem[] }>('catalog', 'GET', '/api/engine/catalog'),
  listSources: () =>
    invokeEngine<{ sources: EngineSourceRecord[] }>('sources', 'GET', '/api/engine/sources'),
  createSource: (payload: Record<string, unknown>) =>
    invokeEngine<{ source: EngineSourceRecord }>('sources:create', 'POST', '/api/engine/sources', payload),
  updateSource: (id: string, patch: Record<string, unknown>) =>
    invokeEngine<{ source: EngineSourceRecord }>(
      'sources:update',
      'PATCH',
      `/api/engine/sources/${encodeURIComponent(id)}`,
      { ...patch, id }
    ),
  deleteSource: (id: string) =>
    invokeEngine<{ ok: boolean }>('sources:delete', 'DELETE', `/api/engine/sources/${encodeURIComponent(id)}`, { id }),
  duplicateSource: (id: string) =>
    invokeEngine<{ source: EngineSourceRecord }>(
      'sources:duplicate',
      'POST',
      `/api/engine/sources/${encodeURIComponent(id)}/duplicate`,
      { id }
    ),
  connectSource: (id: string) =>
    invokeEngine<{ source: EngineSourceRecord }>(
      'sources:connect',
      'POST',
      `/api/engine/sources/${encodeURIComponent(id)}/connect`,
      { id }
    ),
  disconnectSource: (id: string) =>
    invokeEngine<{ source: EngineSourceRecord }>(
      'sources:disconnect',
      'POST',
      `/api/engine/sources/${encodeURIComponent(id)}/disconnect`,
      { id }
    ),
  reconnectSource: (id: string) =>
    invokeEngine<{ source: EngineSourceRecord }>(
      'sources:reconnect',
      'POST',
      `/api/engine/sources/${encodeURIComponent(id)}/reconnect`,
      { id }
    ),
  reorderSources: (orderedIds: string[]) =>
    invokeEngine<{ sources: EngineSourceRecord[] }>(
      'sources:reorder',
      'POST',
      '/api/engine/sources/reorder',
      { orderedIds }
    ),
};
