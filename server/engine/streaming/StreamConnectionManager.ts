import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { ReconnectionManager } from './ReconnectionManager.ts';
import type { RTMPClient } from './RTMPClient.ts';
import type { RTMPSClient } from './RTMPSClient.ts';
import type { StreamEncoderManager } from './StreamEncoderManager.ts';
import { redactSecrets, type StreamEventManager } from './StreamEventManager.ts';
import type { StreamHealthMonitor } from './StreamHealthMonitor.ts';
import { StreamStatistics } from './StreamStatistics.ts';
import type {
  DestinationRuntimeStatus,
  StreamConnectionState,
  StreamDestinationRecord,
} from './types.ts';

/**
 * Manages a single streaming destination's full connection lifecycle:
 * idle -> preparing -> connecting -> connected -> live (or reconnecting/stopping/stopped/failed).
 *
 * Importantly, NEVER reports `live` just because FFmpeg spawned:
 * - `connected` means TCP/TLS server probe succeeded.
 * - `live` means FFmpeg has actively encoded & transmitted video frames.
 */
export class StreamConnectionManager {
  readonly destinationId: string;
  private dest: StreamDestinationRecord;
  private readonly ffmpegBin: string;
  private readonly rtmpClient: RTMPClient;
  private readonly rtmpsClient: RTMPSClient;
  private readonly encoderManager: StreamEncoderManager;
  private readonly healthMonitor: StreamHealthMonitor;
  private readonly events: StreamEventManager;
  private readonly getStreamKey: () => string | null;

  private state: StreamConnectionState = 'idle';
  private serverConnected = false;
  private encoderUsed: string | null = null;
  private encoderFallbackNotice: string | null = null;
  private sharedEncoderWithId: string | null = null;
  private packetFanOutMode: 'independent' | 'shared-tee' = 'independent';
  private stats: StreamStatistics;
  private reconnector: ReconnectionManager;
  private proc: ChildProcessByStdio<Writable, null, Readable> | null = null;
  private startedAt: string | null = null;
  private connectedAt: string | null = null;
  private lastError: string | null = null;
  private tlsVerified: boolean | null = null;
  private tlsDetail: string | null = null;
  private manualStop = false;
  private lastInputPath = 'pipe:0';
  private lastRealtime = true;
  private stderrTail = '';
  private connectTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private exitPromise: Promise<{ code: number | null }> | null = null;

  constructor(options: {
    dest: StreamDestinationRecord;
    ffmpegBin: string;
    rtmpClient: RTMPClient;
    rtmpsClient: RTMPSClient;
    encoderManager: StreamEncoderManager;
    healthMonitor: StreamHealthMonitor;
    events: StreamEventManager;
    getStreamKey: () => string | null;
  }) {
    this.destinationId = options.dest.id;
    this.dest = options.dest;
    this.ffmpegBin = options.ffmpegBin;
    this.rtmpClient = options.rtmpClient;
    this.rtmpsClient = options.rtmpsClient;
    this.encoderManager = options.encoderManager;
    this.healthMonitor = options.healthMonitor;
    this.events = options.events;
    this.getStreamKey = options.getStreamKey;
    this.stats = new StreamStatistics(options.dest.profile.fps, options.dest.profile.videoBitrateKbps);
    this.reconnector = new ReconnectionManager(options.dest.reconnection);
  }

  updateDestination(dest: StreamDestinationRecord): void {
    this.dest = dest;
    this.reconnector = new ReconnectionManager(dest.reconnection);
  }

  setSharedEncoderInfo(sharedWithId: string | null, fanOutMode: 'independent' | 'shared-tee'): void {
    this.sharedEncoderWithId = sharedWithId;
    this.packetFanOutMode = fanOutMode;
  }

  getActivePid(): number | null {
    if (this.proc && this.proc.exitCode === null && this.proc.signalCode === null && this.proc.pid) {
      return this.proc.pid;
    }
    return null;
  }

  getStatus(): DestinationRuntimeStatus {
    const snap = this.stats.getSnapshot();
    const rc = this.reconnector.getState();
    return {
      destinationId: this.destinationId,
      name: this.dest.name,
      platform: this.dest.platform,
      protocol: this.dest.protocol,
      sanitizedServerUrl: this.sanitizeServerUrl(this.dest.serverUrl),
      state: this.state,
      serverConnected: this.serverConnected,
      platformConfirmedLive: false,
      platformConfirmationNote:
        this.state === 'live'
          ? 'Media transmitted to ingest server; verify viewer playback in platform studio.'
          : 'Not streaming.',
      encoderUsed: this.encoderUsed,
      encoderFallbackNotice: this.encoderFallbackNotice,
      sharedEncoderWithId: this.sharedEncoderWithId,
      packetFanOutMode: this.packetFanOutMode,
      resolution: `${this.dest.profile.width}x${this.dest.profile.height}`,
      fps: this.dest.profile.fps,
      reconnectionCount: rc.reconnectionCount,
      reconnectAttempt: rc.attempt,
      maxReconnectAttempts: rc.maxRetries,
      nextRetryAt: rc.nextRetryAt,
      pid: this.getActivePid(),
      startedAt: this.startedAt,
      connectedAt: this.connectedAt,
      lastError: this.lastError,
      tlsVerified: this.tlsVerified,
      tlsDetail: this.tlsDetail,
      stats: snap,
      warnings: this.healthMonitor.evaluate(this.state, snap, this.dest.profile.fps),
    };
  }

  async start(options?: { inputPath?: string; realtime?: boolean; skipProbe?: boolean }): Promise<DestinationRuntimeStatus> {
    if (this.state === 'connecting' || this.state === 'connected' || this.state === 'live' || this.state === 'preparing') {
      throw new Error(`Destination "${this.dest.name}" is already active.`);
    }
    this.manualStop = false;
    this.lastInputPath = options?.inputPath ?? 'pipe:0';
    this.lastRealtime = options?.realtime ?? true;
    await this.connectAttempt(options?.skipProbe ?? false);
    return this.getStatus();
  }

  async manualReconnect(): Promise<DestinationRuntimeStatus> {
    this.reconnector.cancel();
    await this.stopProcessOnly(3000);
    this.manualStop = false;
    await this.connectAttempt(false);
    return this.getStatus();
  }

  private async connectAttempt(skipProbe: boolean): Promise<void> {
    const streamKey = this.getStreamKey();
    if (!streamKey) {
      this.state = 'failed';
      this.lastError = 'Stream key is missing. Configure an encrypted stream key before going live.';
      this.events.emit('error', 'missing-key', this.lastError, this.destinationId);
      return;
    }

    const client = this.dest.protocol === 'rtmps' ? this.rtmpsClient : this.rtmpClient;
    const urlCheck = client.validateUrl(this.dest.serverUrl);
    if (!urlCheck.ok) {
      this.state = 'failed';
      this.lastError = urlCheck.errors[0] || 'Invalid server URL.';
      this.events.emit('error', 'invalid-url', this.lastError, this.destinationId, [streamKey]);
      return;
    }

    this.state = 'preparing';
    this.lastError = null;
    this.serverConnected = false;
    this.stderrTail = '';
    this.stats = new StreamStatistics(this.dest.profile.fps, this.dest.profile.videoBitrateKbps);
    if (!this.startedAt) this.startedAt = new Date().toISOString();
    this.events.emit('info', 'preparing', `Preparing stream to ${this.dest.name} (${urlCheck.sanitizedUrl})`, this.destinationId, [streamKey]);

    // Transition to connecting and perform real TCP/TLS reachability + certificate probe
    this.state = 'connecting';
    if (!skipProbe) {
      const probe = await client.testConnection(
        this.dest.serverUrl,
        Math.min(this.dest.reconnection.connectionTimeoutMs, 6000)
      );
      this.stats.setNetworkLatencyMs(probe.latencyMs);
      this.tlsVerified = probe.tlsVerified;
      this.tlsDetail = probe.tlsProtocol
        ? `${probe.tlsProtocol}${probe.tlsCipher ? ` · ${probe.tlsCipher}` : ''}`
        : null;

      if (!probe.ok) {
        this.handleFailure(probe.error || 'Could not reach streaming server.', [streamKey]);
        return;
      }
      this.serverConnected = true;
      this.connectedAt = new Date().toISOString();
      this.state = 'connected';
      this.events.emit(
        'info',
        'connected',
        `Connected to ${this.dest.name} (${probe.latencyMs ?? 0} ms${this.tlsDetail ? `, ${this.tlsDetail}` : ''}).`,
        this.destinationId,
        [streamKey]
      );
    }

    if (this.manualStop) {
      this.state = 'stopped';
      return;
    }

    const selection = this.encoderManager.selectEncoder(this.dest);
    this.encoderUsed = selection.encoderId;
    this.encoderFallbackNotice = selection.notice;

    const targetUrl = client.buildTargetUrl(this.dest.serverUrl, streamKey);
    const args = this.encoderManager.buildFfmpegArgs({
      dest: this.dest,
      inputPath: this.lastInputPath,
      targetUrl,
      selection,
      realtime: this.lastRealtime,
    });

    const proc = spawn(this.ffmpegBin, args, {
      shell: false,
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    this.proc = proc;

    this.connectTimeoutTimer = setTimeout(() => {
      if (this.state === 'connecting' || this.state === 'connected') {
        this.events.emit('warn', 'connect-timeout', `Timed out waiting for transmitted frames on ${this.dest.name}.`, this.destinationId, [streamKey]);
        try {
          proc.kill('SIGTERM');
        } catch {}
      }
    }, this.dest.reconnection.connectionTimeoutMs);
    if (typeof this.connectTimeoutTimer.unref === 'function') this.connectTimeoutTimer.unref();

    proc.stdin.on('error', () => {
      // Ignore EPIPE during teardown.
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      const txt = redactSecrets(chunk.toString('utf8'), [streamKey]);
      this.stderrTail = (this.stderrTail + txt).slice(-4096);
      const sawFrames = this.stats.ingestStderrChunk(txt);
      if (sawFrames && this.state !== 'live' && this.state !== 'stopping') {
        if (this.connectTimeoutTimer) {
          clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }
        this.serverConnected = true;
        this.connectedAt = this.connectedAt ?? new Date().toISOString();
        this.state = 'live';
        this.stats.markStarted();
        this.reconnector.markConnected();
        this.events.emit('info', 'live', `Transmitting encoded media to ${this.dest.name} using ${this.encoderUsed}.`, this.destinationId, [streamKey]);
      }
    });

    this.exitPromise = new Promise((resolve) => {
      proc.on('error', (err) => {
        if (this.connectTimeoutTimer) {
          clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }
        this.proc = null;
        this.handleFailure(redactSecrets(err.message, [streamKey]), [streamKey]);
        resolve({ code: -1 });
      });

      proc.on('close', (code) => {
        if (this.connectTimeoutTimer) {
          clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }
        this.proc = null;
        this.serverConnected = false;
        if (this.manualStop || this.state === 'stopping') {
          this.state = 'stopped';
          this.events.emit('info', 'stopped', `Stream to ${this.dest.name} stopped cleanly.`, this.destinationId);
        } else if (code !== 0) {
          const msg = redactSecrets(
            this.stderrTail.trim().slice(-240) || `Streaming process exited with code ${code}.`,
            [streamKey]
          );
          this.handleFailure(msg, [streamKey]);
        } else {
          this.state = 'stopped';
          this.events.emit('info', 'stopped', `Stream to ${this.dest.name} ended.`, this.destinationId);
        }
        resolve({ code });
      });
    });
  }

  private handleFailure(reason: string, secrets: string[]): void {
    const safeReason = redactSecrets(reason, secrets);
    this.lastError = safeReason;
    this.serverConnected = false;

    if (this.manualStop) {
      this.state = 'stopped';
      return;
    }

    const sched = this.reconnector.schedule(() => {
      if (!this.manualStop) {
        void this.connectAttempt(false);
      }
    });

    if (sched.scheduled) {
      this.state = 'reconnecting';
      this.events.emit(
        'warn',
        'reconnecting',
        `Connection lost (${safeReason}). Retry ${sched.attempt}/${this.dest.reconnection.maxRetries} in ${(sched.delayMs / 1000).toFixed(1)}s.`,
        this.destinationId,
        secrets
      );
    } else {
      this.state = 'failed';
      this.events.emit('error', 'failed', `Stream failed: ${safeReason}`, this.destinationId, secrets);
    }
  }

  writeChunk(chunk: Buffer | Uint8Array): boolean {
    if (!this.proc || (this.state !== 'connected' && this.state !== 'live')) return false;
    if (this.proc.stdin.destroyed || !this.proc.stdin.writable) return false;
    if (this.proc.stdin.writableLength > 12 * 1024 * 1024) {
      this.stats.recordDroppedFrame();
      return false;
    }
    this.proc.stdin.write(chunk);
    return true;
  }

  async stop(timeoutMs = 5000): Promise<DestinationRuntimeStatus> {
    this.manualStop = true;
    this.reconnector.cancel();
    if (this.connectTimeoutTimer) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
    if (this.proc) {
      this.state = 'stopping';
      await this.stopProcessOnly(timeoutMs);
    }
    this.state = 'stopped';
    this.serverConnected = false;
    return this.getStatus();
  }

  private async stopProcessOnly(timeoutMs: number): Promise<void> {
    const proc = this.proc;
    if (!proc) return;
    if (!proc.stdin.destroyed) {
      try {
        proc.stdin.end();
      } catch {}
    }
    try {
      proc.kill('SIGTERM');
    } catch {}

    const wait = this.exitPromise ?? Promise.resolve({ code: 0 });
    let timer: ReturnType<typeof setTimeout> | null = null;
    await Promise.race([
      wait,
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          if (proc.exitCode === null && proc.signalCode === null) {
            try {
              proc.kill('SIGKILL');
            } catch {}
          }
          resolve();
        }, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
    if (timer) clearTimeout(timer);
    this.proc = null;
  }

  private sanitizeServerUrl(raw: string): string {
    try {
      const p = new URL(raw.trim());
      return `${p.protocol}//${p.host}${p.pathname.replace(/\/+$/, '')}`;
    } catch {
      return '[invalid-url]';
    }
  }
}
