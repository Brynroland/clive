import type { OutputPipeline } from '../encoding/OutputPipeline.ts';
import { RTMPClient } from './RTMPClient.ts';
import { RTMPSClient } from './RTMPSClient.ts';
import { StreamConnectionManager } from './StreamConnectionManager.ts';
import { StreamEncoderManager } from './StreamEncoderManager.ts';
import { StreamEventManager } from './StreamEventManager.ts';
import { StreamHealthMonitor } from './StreamHealthMonitor.ts';
import { StreamKeyManager } from './StreamKeyManager.ts';
import { StreamPlatformManager } from './StreamPlatformManager.ts';
import { StreamProfileManager } from './StreamProfileManager.ts';
import type {
  DestinationRuntimeStatus,
  StreamConnectionProbeResult,
  StreamDestinationRecord,
  StreamingEngineSnapshot,
} from './types.ts';

/**
 * Coordinates multiple independent live streaming destinations (YouTube,
 * Facebook, TikTok, Twitch, Custom RTMP/RTMPS) with encrypted stream keys,
 * secret-redacted events, shared-encoder eligibility detection, and full
 * isolation from local recording pipelines.
 */
export class MultiDestinationManager {
  readonly ffmpegBin: string;
  readonly events: StreamEventManager;
  readonly keys: StreamKeyManager;
  readonly profiles: StreamProfileManager;
  readonly platforms: StreamPlatformManager;
  readonly rtmp: RTMPClient;
  readonly rtmps: RTMPSClient;
  readonly encoderManager: StreamEncoderManager;
  readonly health: StreamHealthMonitor;

  private readonly connections = new Map<string, StreamConnectionManager>();

  constructor(options: {
    ffmpegBin?: string;
    outputPipeline: OutputPipeline;
    destinationsPath?: string | null;
    keyVaultPath?: string | null;
  }) {
    this.ffmpegBin = options.ffmpegBin ?? 'ffmpeg';
    this.events = new StreamEventManager(250);
    this.keys = new StreamKeyManager({ storagePath: options.keyVaultPath ?? null });
    this.events.setSecretProvider(() => this.keys.getSecretsForRedaction());
    this.profiles = new StreamProfileManager();
    this.platforms = new StreamPlatformManager({
      storagePath: options.destinationsPath ?? null,
      keyManager: this.keys,
      profileManager: this.profiles,
    });
    this.rtmp = new RTMPClient();
    this.rtmps = new RTMPSClient();
    this.encoderManager = new StreamEncoderManager(options.outputPipeline);
    this.health = new StreamHealthMonitor();
  }

  /**
   * Returns true when two destinations have identical encoding parameters
   * and are eligible for shared encoded packet fan-out (`tee` muxing).
   */
  canShareEncodedPackets(destA: StreamDestinationRecord, destB: StreamDestinationRecord): boolean {
    return (
      this.encoderManager.computeEncodingSignature(destA) ===
      this.encoderManager.computeEncodingSignature(destB)
    );
  }

  async testDestinationConnection(id: string, timeoutMs = 5000): Promise<StreamConnectionProbeResult> {
    const dest = this.platforms.get(id);
    if (!dest) throw new Error(`Destination not found: ${id}`);
    const client = dest.protocol === 'rtmps' ? this.rtmps : this.rtmp;
    const probe = await client.testConnection(dest.serverUrl, timeoutMs);
    this.events.emit(
      probe.ok ? 'info' : 'warn',
      'probe',
      probe.ok
        ? `Reachable: ${dest.name} (${probe.latencyMs ?? 0} ms${probe.tlsProtocol ? `, ${probe.tlsProtocol}` : ''}).`
        : `Probe failed for ${dest.name}: ${probe.error}`,
      dest.id
    );
    return probe;
  }

  async testRawServerUrl(rawUrl: string, protocol?: 'rtmp' | 'rtmps', timeoutMs = 5000): Promise<StreamConnectionProbeResult> {
    const inferred: 'rtmp' | 'rtmps' =
      protocol ?? (rawUrl.trim().toLowerCase().startsWith('rtmps://') ? 'rtmps' : 'rtmp');
    return inferred === 'rtmps'
      ? this.rtmps.testConnection(rawUrl, timeoutMs)
      : this.rtmp.testConnection(rawUrl, timeoutMs);
  }

  async startDestination(
    id: string,
    options?: { inputPath?: string; realtime?: boolean; skipProbe?: boolean }
  ): Promise<DestinationRuntimeStatus> {
    const dest = this.platforms.get(id);
    if (!dest) throw new Error(`Destination not found: ${id}`);

    const limits = this.platforms.getPlatformLimits(dest.platform);
    const profCheck = this.profiles.validateAgainstPlatform(dest.profile, limits);
    if (!profCheck.ok) {
      const msg = profCheck.errors[0] || 'Invalid streaming profile for platform.';
      this.events.emit('error', 'profile-invalid', msg, dest.id);
      throw new Error(msg);
    }

    let conn = this.connections.get(id);
    if (!conn) {
      conn = new StreamConnectionManager({
        dest,
        ffmpegBin: this.ffmpegBin,
        rtmpClient: this.rtmp,
        rtmpsClient: this.rtmps,
        encoderManager: this.encoderManager,
        healthMonitor: this.health,
        events: this.events,
        getStreamKey: () => this.keys.getKey(id),
      });
      this.connections.set(id, conn);
    } else {
      conn.updateDestination(dest);
    }

    // Track whether another active destination shares an identical encoding signature
    const mySig = this.encoderManager.computeEncodingSignature(dest);
    let sharedWithId: string | null = null;
    for (const [otherId, otherConn] of this.connections.entries()) {
      if (otherId === id) continue;
      const otherStatus = otherConn.getStatus();
      const otherDest = this.platforms.get(otherId);
      if (
        otherDest &&
        (otherStatus.state === 'live' || otherStatus.state === 'connected' || otherStatus.state === 'connecting') &&
        this.encoderManager.computeEncodingSignature(otherDest) === mySig
      ) {
        sharedWithId = otherId;
        break;
      }
    }
    conn.setSharedEncoderInfo(sharedWithId, sharedWithId ? 'shared-tee' : 'independent');

    return conn.start(options);
  }

  async startAllEnabled(options?: { inputPath?: string; realtime?: boolean; skipProbe?: boolean }): Promise<DestinationRuntimeStatus[]> {
    const enabled = this.platforms.list().filter((d) => d.enabled && d.hasStreamKey);
    const results: DestinationRuntimeStatus[] = [];
    for (const dest of enabled) {
      results.push(await this.startDestination(dest.id, options));
    }
    return results;
  }

  async reconnectDestination(id: string): Promise<DestinationRuntimeStatus> {
    const conn = this.connections.get(id);
    if (!conn) return this.startDestination(id);
    return conn.manualReconnect();
  }

  async stopDestination(id: string): Promise<DestinationRuntimeStatus | null> {
    const conn = this.connections.get(id);
    if (!conn) return null;
    return conn.stop();
  }

  async stopAll(): Promise<void> {
    await Promise.all(Array.from(this.connections.values()).map((c) => c.stop(4000)));
  }

  writeChunkToAll(chunk: Buffer | Uint8Array): number {
    let sent = 0;
    for (const conn of this.connections.values()) {
      if (conn.writeChunk(chunk)) sent += 1;
    }
    return sent;
  }

  getActivePids(): number[] {
    const pids: number[] = [];
    for (const conn of this.connections.values()) {
      const pid = conn.getActivePid();
      if (pid !== null) pids.push(pid);
    }
    return pids;
  }

  getSnapshot(): StreamingEngineSnapshot {
    const destinations = this.platforms.list();
    const activeStatuses = Array.from(this.connections.values()).map((c) => c.getStatus());
    const liveStatuses = activeStatuses.filter((s) => s.state === 'live');
    const connectingStatuses = activeStatuses.filter(
      (s) => s.state === 'preparing' || s.state === 'connecting' || s.state === 'connected' || s.state === 'reconnecting'
    );
    return {
      destinations,
      activeStatuses,
      profiles: this.profiles.listProfiles(),
      platforms: this.platforms.listPlatforms(),
      recentEvents: this.events.list(40),
      anyLive: liveStatuses.length > 0,
      liveCount: liveStatuses.length,
      connectingCount: connectingStatuses.length,
      totalBitrateKbps: liveStatuses.reduce((sum, s) => sum + s.stats.actualBitrateKbps, 0),
      totalDroppedFrames: activeStatuses.reduce((sum, s) => sum + s.stats.droppedFrames, 0),
    };
  }
}
