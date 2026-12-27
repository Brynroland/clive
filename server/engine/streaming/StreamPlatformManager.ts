import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { StreamKeyManager } from './StreamKeyManager.ts';
import type { StreamProfileManager } from './StreamProfileManager.ts';
import type {
  PlatformLimits,
  ReconnectionConfig,
  StreamDestinationRecord,
  StreamPlatformId,
  StreamProfile,
  StreamProfilePresetId,
  StreamProtocol,
} from './types.ts';

export const PLATFORM_LIMITS: Record<StreamPlatformId, PlatformLimits> = {
  youtube: {
    platform: 'youtube',
    label: 'YouTube Live',
    defaultProtocol: 'rtmps',
    defaultServerUrl: 'rtmps://a.rtmps.youtube.com/live2',
    ingestServers: [
      { label: 'Primary RTMPS (Recommended)', url: 'rtmps://a.rtmps.youtube.com/live2', protocol: 'rtmps' },
      { label: 'Backup RTMPS', url: 'rtmps://b.rtmps.youtube.com/live2?backup=1', protocol: 'rtmps' },
      { label: 'Primary RTMP (Legacy)', url: 'rtmp://a.rtmp.youtube.com/live2', protocol: 'rtmp' },
    ],
    maxWidth: 3840,
    maxHeight: 2160,
    maxFps: 60,
    minVideoBitrateKbps: 1500,
    maxVideoBitrateKbps: 51000,
    recommendedKeyframeSeconds: 2,
    recommendedPreset: '1080p30',
    requiresTls: false,
    supportedCodecs: ['h264', 'hevc', 'av1'],
    officialOAuthSupported: true,
    oauthNote: 'Official Google OAuth requires YouTube Data API v3 credentials and youtube.force-ssl/youtube scope; manual RTMPS stream key works immediately.',
    apiCapabilities: ['Manual RTMPS/RTMP ingest', 'Official Google OAuth (when configured server-side)'],
  },
  facebook: {
    platform: 'facebook',
    label: 'Facebook Live',
    defaultProtocol: 'rtmps',
    defaultServerUrl: 'rtmps://live-api-s.facebook.com:443/rtmp',
    ingestServers: [
      { label: 'Facebook Global RTMPS (443)', url: 'rtmps://live-api-s.facebook.com:443/rtmp', protocol: 'rtmps' },
    ],
    maxWidth: 1920,
    maxHeight: 1080,
    maxFps: 60,
    minVideoBitrateKbps: 2000,
    maxVideoBitrateKbps: 9000,
    recommendedKeyframeSeconds: 2,
    recommendedPreset: '1080p30',
    requiresTls: true,
    supportedCodecs: ['h264'],
    officialOAuthSupported: false,
    oauthNote: 'Manual RTMPS stream key supported. Meta Graph API live video integration requires an approved Meta App ID and live_video permission.',
    apiCapabilities: ['Manual RTMPS ingest (TLS required)', 'Connection TLS probe'],
  },
  tiktok: {
    platform: 'tiktok',
    label: 'TikTok LIVE',
    defaultProtocol: 'rtmps',
    defaultServerUrl: 'rtmps://push-rtmp-l1-tt02.tiktokcdn.com/live',
    ingestServers: [
      { label: 'TikTok LIVE Center RTMPS', url: 'rtmps://push-rtmp-l1-tt02.tiktokcdn.com/live', protocol: 'rtmps' },
    ],
    maxWidth: 1920,
    maxHeight: 1920,
    maxFps: 60,
    minVideoBitrateKbps: 1500,
    maxVideoBitrateKbps: 8000,
    recommendedKeyframeSeconds: 2,
    recommendedPreset: '1080p30',
    requiresTls: true,
    supportedCodecs: ['h264'],
    officialOAuthSupported: true,
    oauthNote: 'TikTok OAuth links account identity only. It does NOT return RTMP server URLs or stream keys; enter credentials manually from TikTok LIVE Center.',
    apiCapabilities: ['Manual RTMPS ingest from LIVE Center', 'Account identity link (no stream key retrieval)'],
  },
  twitch: {
    platform: 'twitch',
    label: 'Twitch',
    defaultProtocol: 'rtmp',
    defaultServerUrl: 'rtmp://live.twitch.tv/app',
    ingestServers: [
      { label: 'Auto Global Ingest (RTMP)', url: 'rtmp://live.twitch.tv/app', protocol: 'rtmp' },
      { label: 'US East (Ashburn)', url: 'rtmp://iad05.contribute.live-video.net/app', protocol: 'rtmp' },
      { label: 'EU West (London)', url: 'rtmp://lhr08.contribute.live-video.net/app', protocol: 'rtmp' },
      { label: 'Africa/South (Cape Town)', url: 'rtmp://cpt01.contribute.live-video.net/app', protocol: 'rtmp' },
    ],
    maxWidth: 1920,
    maxHeight: 1080,
    maxFps: 60,
    minVideoBitrateKbps: 2000,
    maxVideoBitrateKbps: 8500,
    recommendedKeyframeSeconds: 2,
    recommendedPreset: '1080p30',
    requiresTls: false,
    supportedCodecs: ['h264'],
    officialOAuthSupported: false,
    oauthNote: 'Manual RTMP ingest + stream key supported. Official Twitch Helix API integration requires a registered Twitch Client ID.',
    apiCapabilities: ['Manual RTMP ingest with regional server presets'],
  },
  'custom-rtmp': {
    platform: 'custom-rtmp',
    label: 'Custom RTMP',
    defaultProtocol: 'rtmp',
    defaultServerUrl: 'rtmp://127.0.0.1:1935/live',
    ingestServers: [],
    maxWidth: 3840,
    maxHeight: 2160,
    maxFps: 60,
    minVideoBitrateKbps: 500,
    maxVideoBitrateKbps: 50000,
    recommendedKeyframeSeconds: 2,
    recommendedPreset: '1080p30',
    requiresTls: false,
    supportedCodecs: ['h264', 'hevc', 'av1'],
    officialOAuthSupported: false,
    oauthNote: 'Direct unencrypted RTMP ingest for custom media servers, relays, or local testing.',
    apiCapabilities: ['Manual RTMP ingest'],
  },
  'custom-rtmps': {
    platform: 'custom-rtmps',
    label: 'Custom RTMPS',
    defaultProtocol: 'rtmps',
    defaultServerUrl: 'rtmps://stream.example.org/live',
    ingestServers: [],
    maxWidth: 3840,
    maxHeight: 2160,
    maxFps: 60,
    minVideoBitrateKbps: 500,
    maxVideoBitrateKbps: 50000,
    recommendedKeyframeSeconds: 2,
    recommendedPreset: '1080p30',
    requiresTls: true,
    supportedCodecs: ['h264', 'hevc', 'av1'],
    officialOAuthSupported: false,
    oauthNote: 'Encrypted RTMPS ingest with strict TLSv1.2+ certificate verification.',
    apiCapabilities: ['Manual RTMPS ingest (TLS verified)'],
  },
};

export interface CreateDestinationInput {
  name: string;
  platform: StreamPlatformId;
  protocol?: StreamProtocol;
  serverUrl?: string;
  streamKey?: string;
  enabled?: boolean;
  requestedEncoder?: string;
  profileId?: StreamProfilePresetId;
  profile?: Partial<StreamProfile>;
  reconnection?: Partial<ReconnectionConfig>;
}

const DEFAULT_RECONNECTION: ReconnectionConfig = {
  enabled: true,
  maxRetries: 5,
  baseDelayMs: 2000,
  maxDelayMs: 30000,
  connectionTimeoutMs: 10000,
};

interface PersistedDestinationMeta {
  id: string;
  name: string;
  platform: StreamPlatformId;
  protocol: StreamProtocol;
  serverUrl: string;
  enabled: boolean;
  requestedEncoder: string;
  profileId: StreamProfilePresetId;
  profile: StreamProfile;
  reconnection: ReconnectionConfig;
  createdAt: string;
  updatedAt: string;
}

/**
 * Manages streaming platform destination profiles (CRUD + duplicate) independently
 * of React. Plaintext stream keys are NEVER stored inside destination metadata files.
 */
export class StreamPlatformManager {
  private readonly storagePath: string | null;
  private readonly keyManager: StreamKeyManager;
  private readonly profileManager: StreamProfileManager;
  private readonly items = new Map<string, PersistedDestinationMeta>();

  constructor(options: {
    storagePath?: string | null;
    keyManager: StreamKeyManager;
    profileManager: StreamProfileManager;
  }) {
    this.storagePath = options.storagePath ? path.resolve(options.storagePath) : null;
    this.keyManager = options.keyManager;
    this.profileManager = options.profileManager;
    this.load();
    if (this.items.size === 0) {
      this.seedDefaults();
    }
  }

  listPlatforms(): PlatformLimits[] {
    return Object.values(PLATFORM_LIMITS).map((p) => ({
      ...p,
      ingestServers: p.ingestServers.map((s) => ({ ...s })),
      supportedCodecs: [...p.supportedCodecs],
      apiCapabilities: [...p.apiCapabilities],
    }));
  }

  getPlatformLimits(platform: StreamPlatformId): PlatformLimits {
    return PLATFORM_LIMITS[platform] ?? PLATFORM_LIMITS['custom-rtmp'];
  }

  list(): StreamDestinationRecord[] {
    return Array.from(this.items.values()).map((meta) => this.toPublicRecord(meta));
  }

  get(id: string): StreamDestinationRecord | null {
    const meta = this.items.get(id);
    return meta ? this.toPublicRecord(meta) : null;
  }

  create(input: CreateDestinationInput): StreamDestinationRecord {
    const platform = this.isValidPlatform(input.platform) ? input.platform : 'custom-rtmp';
    const limits = this.getPlatformLimits(platform);
    const protocol: StreamProtocol =
      input.protocol === 'rtmp' || input.protocol === 'rtmps' ? input.protocol : limits.defaultProtocol;
    const serverUrl = (input.serverUrl?.trim() || limits.defaultServerUrl).slice(0, 512);
    const profileId: StreamProfilePresetId = input.profileId ?? limits.recommendedPreset;
    const baseProfile = this.profileManager.getProfile(profileId);
    const mergedProfile: StreamProfile = {
      ...baseProfile,
      ...(input.profile ?? {}),
      id: profileId,
    };

    const id = `dst-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const meta: PersistedDestinationMeta = {
      id,
      name: (input.name?.trim() || limits.label).slice(0, 80),
      platform,
      protocol,
      serverUrl,
      enabled: input.enabled ?? true,
      requestedEncoder:
        typeof input.requestedEncoder === 'string' && /^[a-z0-9_-]{2,32}$/i.test(input.requestedEncoder.trim())
          ? input.requestedEncoder.trim()
          : 'auto',
      profileId,
      profile: mergedProfile,
      reconnection: this.normalizeReconnection(input.reconnection),
      createdAt: now,
      updatedAt: now,
    };
    this.items.set(id, meta);
    if (typeof input.streamKey === 'string' && input.streamKey.trim()) {
      this.keyManager.setKey(id, input.streamKey.trim());
    }
    this.persist();
    return this.toPublicRecord(meta);
  }

  update(id: string, patch: Partial<CreateDestinationInput>): StreamDestinationRecord {
    const existing = this.items.get(id);
    if (!existing) throw new Error(`Destination not found: ${id}`);

    const platform =
      patch.platform && this.isValidPlatform(patch.platform) ? patch.platform : existing.platform;
    const protocol: StreamProtocol =
      patch.protocol === 'rtmp' || patch.protocol === 'rtmps' ? patch.protocol : existing.protocol;
    const profileId = patch.profileId ?? existing.profileId;
    const baseProfile = patch.profileId ? this.profileManager.getProfile(patch.profileId) : existing.profile;
    const mergedProfile: StreamProfile = {
      ...baseProfile,
      ...(patch.profile ?? {}),
      id: profileId,
    };

    const updated: PersistedDestinationMeta = {
      ...existing,
      name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim().slice(0, 80) : existing.name,
      platform,
      protocol,
      serverUrl: typeof patch.serverUrl === 'string' ? patch.serverUrl.trim().slice(0, 512) : existing.serverUrl,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : existing.enabled,
      requestedEncoder:
        typeof patch.requestedEncoder === 'string' && /^[a-z0-9_-]{2,32}$/i.test(patch.requestedEncoder.trim())
          ? patch.requestedEncoder.trim()
          : existing.requestedEncoder,
      profileId,
      profile: mergedProfile,
      reconnection: patch.reconnection
        ? this.normalizeReconnection({ ...existing.reconnection, ...patch.reconnection })
        : existing.reconnection,
      updatedAt: new Date().toISOString(),
    };
    this.items.set(id, updated);

    if (typeof patch.streamKey === 'string') {
      this.keyManager.setKey(id, patch.streamKey);
    }
    this.persist();
    return this.toPublicRecord(updated);
  }

  duplicate(id: string): StreamDestinationRecord {
    const existing = this.items.get(id);
    if (!existing) throw new Error(`Destination not found: ${id}`);
    const newId = `dst-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const copy: PersistedDestinationMeta = {
      ...existing,
      id: newId,
      name: `${existing.name} (Copy)`.slice(0, 80),
      enabled: false,
      profile: { ...existing.profile },
      reconnection: { ...existing.reconnection },
      createdAt: now,
      updatedAt: now,
    };
    this.items.set(newId, copy);
    // Intentionally do not clone encrypted stream keys silently unless user sets one.
    this.persist();
    return this.toPublicRecord(copy);
  }

  remove(id: string): boolean {
    const existed = this.items.delete(id);
    if (existed) {
      this.keyManager.deleteKey(id);
      this.persist();
    }
    return existed;
  }

  private normalizeReconnection(raw?: Partial<ReconnectionConfig>): ReconnectionConfig {
    return {
      enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : DEFAULT_RECONNECTION.enabled,
      maxRetries: Number.isFinite(Number(raw?.maxRetries))
        ? Math.max(0, Math.min(20, Math.round(Number(raw?.maxRetries))))
        : DEFAULT_RECONNECTION.maxRetries,
      baseDelayMs: Number.isFinite(Number(raw?.baseDelayMs))
        ? Math.max(200, Math.min(30000, Math.round(Number(raw?.baseDelayMs))))
        : DEFAULT_RECONNECTION.baseDelayMs,
      maxDelayMs: Number.isFinite(Number(raw?.maxDelayMs))
        ? Math.max(1000, Math.min(120000, Math.round(Number(raw?.maxDelayMs))))
        : DEFAULT_RECONNECTION.maxDelayMs,
      connectionTimeoutMs: Number.isFinite(Number(raw?.connectionTimeoutMs))
        ? Math.max(1500, Math.min(30000, Math.round(Number(raw?.connectionTimeoutMs))))
        : DEFAULT_RECONNECTION.connectionTimeoutMs,
    };
  }

  private isValidPlatform(val: unknown): val is StreamPlatformId {
    return typeof val === 'string' && val in PLATFORM_LIMITS;
  }

  private toPublicRecord(meta: PersistedDestinationMeta): StreamDestinationRecord {
    const keyMeta = this.keyManager.getKeyMeta(meta.id);
    return {
      ...meta,
      hasStreamKey: keyMeta.hasKey,
      maskedStreamKey: keyMeta.masked,
      profile: { ...meta.profile },
      reconnection: { ...meta.reconnection },
    };
  }

  private seedDefaults(): void {
    this.create({ name: 'YouTube Live', platform: 'youtube', enabled: true, profileId: '1080p30' });
    this.create({ name: 'Facebook Live', platform: 'facebook', enabled: false, profileId: '1080p30' });
    this.create({ name: 'TikTok LIVE', platform: 'tiktok', enabled: false, profileId: '1080p30' });
    this.create({ name: 'Twitch', platform: 'twitch', enabled: false, profileId: '1080p30' });
  }

  private load(): void {
    if (!this.storagePath || !fs.existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.storagePath, 'utf8')) as PersistedDestinationMeta[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item.id === 'string' && this.isValidPlatform(item.platform)) {
            this.items.set(item.id, item);
          }
        }
      }
    } catch {
      // Ignore corrupt config; start with defaults.
    }
  }

  private persist(): void {
    if (!this.storagePath) return;
    try {
      fs.mkdirSync(path.dirname(this.storagePath), { recursive: true });
      const tmp = `${this.storagePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Array.from(this.items.values()), null, 2), { mode: 0o600 });
      fs.renameSync(tmp, this.storagePath);
    } catch {
      // Non-fatal.
    }
  }
}
