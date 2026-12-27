import crypto from 'node:crypto';
import {
  FLOOR_DB,
  MAX_DB,
  clamp,
  createEmptyMeter,
  type AudioBackendId,
  type AudioBusId,
  type AudioChannelConfig,
  type AudioFilterNodeConfig,
  type AudioInputCategory,
  type AudioMeterSnapshot,
  type AudioMonitorMode,
  type EnhanceVoicePreset,
} from './types.ts';

export interface CreateAudioChannelInput {
  id?: string;
  name: string;
  deviceId?: string | null;
  inputType: AudioInputCategory;
  backend?: AudioBackendId;
  sampleRate?: 44100 | 48000;
  channels?: 1 | 2;
  inputGainDb?: number;
  volumeDb?: number;
  pan?: number;
  muted?: boolean;
  solo?: boolean;
  monitorMode?: AudioMonitorMode;
  syncOffsetMs?: number;
  audioFollowVideo?: boolean;
  busSends?: AudioBusId[];
  recordingTracks?: number[];
  filters?: AudioFilterNodeConfig[];
}

function defaultBusForCategory(inputType: AudioInputCategory): AudioBusId {
  if (inputType === 'internal-mic' || inputType === 'usb-mic' || inputType === 'wireless-mic' || inputType === 'audio-interface') {
    return 'mic';
  }
  if (inputType === 'media-audio' || inputType === 'capture-card-audio') {
    return 'media';
  }
  if (inputType === 'desktop-audio' || inputType === 'network-audio') {
    return 'music';
  }
  return 'master';
}

export class AudioChannelManager {
  private readonly channels = new Map<string, AudioChannelConfig>();

  list(): AudioChannelConfig[] {
    return Array.from(this.channels.values()).map((c) => this.clone(c));
  }

  get(id: string): AudioChannelConfig | null {
    const ch = this.channels.get(id);
    return ch ? this.clone(ch) : null;
  }

  getInternal(id: string): AudioChannelConfig | undefined {
    return this.channels.get(id);
  }

  values(): IterableIterator<AudioChannelConfig> {
    return this.channels.values();
  }

  add(input: CreateAudioChannelInput): AudioChannelConfig {
    const cleanName = input.name.trim().slice(0, 64);
    if (!cleanName) throw new Error('Audio channel name is required.');
    const id = input.id?.trim() || `aud-${crypto.randomUUID().slice(0, 8)}`;
    const record: AudioChannelConfig = {
      id,
      name: cleanName,
      deviceId: input.deviceId?.trim() || null,
      inputType: input.inputType,
      backend: input.backend ?? 'browser-webaudio',
      sampleRate: input.sampleRate === 44100 ? 44100 : 48000,
      channels: input.channels === 1 ? 1 : 2,
      inputGainDb: clamp(input.inputGainDb ?? 0, -36, 36),
      volumeDb: clamp(input.volumeDb ?? 0, FLOOR_DB, MAX_DB),
      pan: clamp(input.pan ?? 0, -1, 1),
      muted: Boolean(input.muted ?? false),
      solo: Boolean(input.solo ?? false),
      monitorMode: input.monitorMode ?? 'output-only',
      syncOffsetMs: clamp(input.syncOffsetMs ?? 0, -500, 1000),
      audioFollowVideo: Boolean(input.audioFollowVideo ?? input.inputType === 'capture-card-audio'),
      filters: (input.filters ?? []).map((f) => ({ ...f, params: structuredClone(f.params) })),
      busSends: input.busSends?.length ? Array.from(new Set(input.busSends)) : [defaultBusForCategory(input.inputType)],
      recordingTracks: input.recordingTracks?.length
        ? Array.from(new Set(input.recordingTracks.filter((t) => t >= 1 && t <= 6))).sort((a, b) => a - b)
        : [1],
      enhancementPreset: null,
      enhancementBypassed: false,
      connectionStatus: 'idle',
      lastError: null,
      meter: createEmptyMeter(),
    };
    this.channels.set(id, record);
    return this.clone(record);
  }

  update(
    id: string,
    patch: Partial<Omit<AudioChannelConfig, 'id' | 'meter'>> & {
      enhancementPreset?: EnhanceVoicePreset | null;
    }
  ): AudioChannelConfig {
    const ch = this.channels.get(id);
    if (!ch) throw new Error(`Audio channel not found: ${id}`);

    if (patch.name !== undefined) {
      const cleanName = patch.name.trim().slice(0, 64);
      if (!cleanName) throw new Error('Audio channel name cannot be empty.');
      ch.name = cleanName;
    }
    if (patch.deviceId !== undefined) ch.deviceId = patch.deviceId?.trim() || null;
    if (patch.inputType !== undefined) ch.inputType = patch.inputType;
    if (patch.backend !== undefined) ch.backend = patch.backend;
    if (patch.sampleRate !== undefined) ch.sampleRate = patch.sampleRate === 44100 ? 44100 : 48000;
    if (patch.channels !== undefined) ch.channels = patch.channels === 1 ? 1 : 2;
    if (patch.inputGainDb !== undefined) ch.inputGainDb = clamp(patch.inputGainDb, -36, 36);
    if (patch.volumeDb !== undefined) ch.volumeDb = clamp(patch.volumeDb, FLOOR_DB, MAX_DB);
    if (patch.pan !== undefined) ch.pan = clamp(patch.pan, -1, 1);
    if (patch.muted !== undefined) ch.muted = Boolean(patch.muted);
    if (patch.solo !== undefined) ch.solo = Boolean(patch.solo);
    if (patch.monitorMode !== undefined) ch.monitorMode = patch.monitorMode;
    if (patch.syncOffsetMs !== undefined) ch.syncOffsetMs = clamp(patch.syncOffsetMs, -500, 1000);
    if (patch.audioFollowVideo !== undefined) ch.audioFollowVideo = Boolean(patch.audioFollowVideo);
    if (patch.busSends !== undefined) ch.busSends = Array.from(new Set(patch.busSends));
    if (patch.recordingTracks !== undefined) {
      ch.recordingTracks = Array.from(new Set(patch.recordingTracks.filter((t) => t >= 1 && t <= 6))).sort(
        (a, b) => a - b
      );
    }
    if (patch.filters !== undefined) {
      ch.filters = patch.filters.map((f) => ({ ...f, params: structuredClone(f.params) }));
    }
    if (patch.enhancementPreset !== undefined) ch.enhancementPreset = patch.enhancementPreset;
    if (patch.enhancementBypassed !== undefined) ch.enhancementBypassed = Boolean(patch.enhancementBypassed);
    if (patch.connectionStatus !== undefined) ch.connectionStatus = patch.connectionStatus;
    if (patch.lastError !== undefined) ch.lastError = patch.lastError;
    return this.clone(ch);
  }

  remove(id: string): boolean {
    return this.channels.delete(id);
  }

  updateMeter(id: string, meter: AudioMeterSnapshot): void {
    const ch = this.channels.get(id);
    if (ch) ch.meter = meter;
  }

  private clone(ch: AudioChannelConfig): AudioChannelConfig {
    return {
      ...ch,
      filters: ch.filters.map((f) => ({ ...f, params: structuredClone(f.params) })),
      busSends: [...ch.busSends],
      recordingTracks: [...ch.recordingTracks],
      meter: { ...ch.meter },
    };
  }
}
