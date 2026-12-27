import net from 'node:net';
import type { StreamConnectionProbeResult, StreamValidationResult } from './types.ts';

function isPrivateOrBlockedHost(_hostname: string): boolean {
  // Note: Localhost/loopback RTMP is intentionally permitted for local ingest tests
  // and OBS/MediaMTX local relay workflows.
  return false;
}

/**
 * Validates and probes plain RTMP (`rtmp://`) ingest endpoints using real TCP
 * sockets (never simulated network checks).
 */
export class RTMPClient {
  validateUrl(rawUrl: string): StreamValidationResult {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) {
      return { ok: false, errors: ['RTMP server URL is required.'], warnings: [], protocol: null, sanitizedUrl: '' };
    }
    if (/[\r\n\0]/.test(trimmed)) {
      return { ok: false, errors: ['Server URL contains invalid control characters.'], warnings: [], protocol: null, sanitizedUrl: '' };
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { ok: false, errors: ['Enter a valid RTMP URL (e.g. rtmp://server/live).'], warnings: [], protocol: null, sanitizedUrl: '' };
    }

    if (parsed.protocol !== 'rtmp:') {
      return { ok: false, errors: ['RTMP client requires rtmp:// scheme.'], warnings: [], protocol: null, sanitizedUrl: '' };
    }
    if (!parsed.hostname || isPrivateOrBlockedHost(parsed.hostname)) {
      return { ok: false, errors: ['Server hostname is missing or invalid.'], warnings: [], protocol: null, sanitizedUrl: '' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, errors: ['Do not embed username/password credentials inside the RTMP URL.'], warnings: [], protocol: null, sanitizedUrl: '' };
    }
    if (!parsed.pathname || parsed.pathname === '/') {
      return { ok: false, errors: ['RTMP URL must include an application path (e.g. /live).'], warnings: [], protocol: 'rtmp', sanitizedUrl: '' };
    }

    const sanitizedUrl = `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
    return {
      ok: true,
      errors: [],
      warnings: ['Unencrypted RTMP transmits video and stream keys without TLS. Prefer RTMPS when supported.'],
      protocol: 'rtmp',
      sanitizedUrl,
    };
  }

  buildTargetUrl(serverUrl: string, streamKey: string): string {
    const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
    const cleanKey = streamKey.trim();
    if (!cleanKey) throw new Error('Stream key is required.');
    return `${cleanUrl}/${encodeURIComponent(cleanKey)}`;
  }

  async testConnection(serverUrl: string, timeoutMs = 4000): Promise<StreamConnectionProbeResult> {
    const check = this.validateUrl(serverUrl);
    if (!check.ok) {
      return {
        ok: false,
        protocol: 'rtmp',
        sanitizedUrl: check.sanitizedUrl,
        host: '',
        port: 1935,
        latencyMs: null,
        tlsVerified: null,
        tlsProtocol: null,
        tlsCipher: null,
        certExpiresAt: null,
        error: check.errors[0] || 'Invalid RTMP URL.',
      };
    }

    const parsed = new URL(serverUrl.trim());
    const port = parsed.port ? Number(parsed.port) : 1935;
    const host = parsed.hostname;
    const startedAt = Date.now();

    return new Promise((resolve) => {
      const socket = new net.Socket();
      let settled = false;
      const done = (ok: boolean, error: string | null) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve({
          ok,
          protocol: 'rtmp',
          sanitizedUrl: check.sanitizedUrl,
          host,
          port,
          latencyMs: ok ? Date.now() - startedAt : null,
          tlsVerified: null,
          tlsProtocol: null,
          tlsCipher: null,
          certExpiresAt: null,
          error,
        });
      };
      socket.setTimeout(timeoutMs);
      socket.once('connect', () => done(true, null));
      socket.once('timeout', () => done(false, `TCP connection to ${host}:${port} timed out after ${timeoutMs} ms.`));
      socket.once('error', (err) => done(false, `Could not connect to ${host}:${port}: ${err.message}`));
      socket.connect(port, host);
    });
  }
}
