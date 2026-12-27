import net from 'node:net';
import tls from 'node:tls';
import type { StreamConnectionProbeResult, StreamValidationResult } from './types.ts';

/**
 * Validates and probes encrypted RTMPS (`rtmps://`) ingest endpoints using real
 * TLS handshakes with strict certificate validation enabled by default.
 */
export class RTMPSClient {
  validateUrl(rawUrl: string): StreamValidationResult {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) {
      return { ok: false, errors: ['RTMPS server URL is required.'], warnings: [], protocol: null, sanitizedUrl: '' };
    }
    if (/[\r\n\0]/.test(trimmed)) {
      return { ok: false, errors: ['Server URL contains invalid control characters.'], warnings: [], protocol: null, sanitizedUrl: '' };
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { ok: false, errors: ['Enter a valid RTMPS URL (e.g. rtmps://a.rtmps.youtube.com/live2).'], warnings: [], protocol: null, sanitizedUrl: '' };
    }

    if (parsed.protocol !== 'rtmps:') {
      return { ok: false, errors: ['RTMPS client requires rtmps:// scheme.'], warnings: [], protocol: null, sanitizedUrl: '' };
    }
    if (!parsed.hostname) {
      return { ok: false, errors: ['Server hostname is missing.'], warnings: [], protocol: null, sanitizedUrl: '' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, errors: ['Do not embed username/password credentials inside the RTMPS URL.'], warnings: [], protocol: null, sanitizedUrl: '' };
    }
    if (!parsed.pathname || parsed.pathname === '/') {
      return { ok: false, errors: ['RTMPS URL must include an application path (e.g. /live2).'], warnings: [], protocol: 'rtmps', sanitizedUrl: '' };
    }

    const sanitizedUrl = `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
    return {
      ok: true,
      errors: [],
      warnings: [],
      protocol: 'rtmps',
      sanitizedUrl,
    };
  }

  buildTargetUrl(serverUrl: string, streamKey: string): string {
    const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
    const cleanKey = streamKey.trim();
    if (!cleanKey) throw new Error('Stream key is required.');
    return `${cleanUrl}/${encodeURIComponent(cleanKey)}`;
  }

  /**
   * Performs a real TLS handshake and verifies the server's certificate chain
   * and hostname match (`rejectUnauthorized: true`).
   */
  async testConnection(
    serverUrl: string,
    timeoutMs = 5000,
    options?: { ca?: string | Buffer }
  ): Promise<StreamConnectionProbeResult> {
    const check = this.validateUrl(serverUrl);
    if (!check.ok) {
      return {
        ok: false,
        protocol: 'rtmps',
        sanitizedUrl: check.sanitizedUrl,
        host: '',
        port: 443,
        latencyMs: null,
        tlsVerified: false,
        tlsProtocol: null,
        tlsCipher: null,
        certExpiresAt: null,
        error: check.errors[0] || 'Invalid RTMPS URL.',
      };
    }

    const parsed = new URL(serverUrl.trim());
    const port = parsed.port ? Number(parsed.port) : 443;
    const host = parsed.hostname;
    const startedAt = Date.now();

    return new Promise((resolve) => {
      let settled = false;
      const socket = tls.connect({
        host,
        port,
        ...(net.isIP(host) === 0 ? { servername: host } : {}),
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
        ...(options?.ca ? { ca: options.ca } : {}),
      });

      const done = (
        ok: boolean,
        error: string | null,
        meta?: { tlsVerified: boolean; tlsProtocol: string | null; tlsCipher: string | null; certExpiresAt: string | null }
      ) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve({
          ok,
          protocol: 'rtmps',
          sanitizedUrl: check.sanitizedUrl,
          host,
          port,
          latencyMs: ok ? Date.now() - startedAt : null,
          tlsVerified: meta?.tlsVerified ?? false,
          tlsProtocol: meta?.tlsProtocol ?? null,
          tlsCipher: meta?.tlsCipher ?? null,
          certExpiresAt: meta?.certExpiresAt ?? null,
          error,
        });
      };

      socket.setTimeout(timeoutMs);
      socket.once('secureConnect', () => {
        const cert = socket.getPeerCertificate();
        const cipher = socket.getCipher();
        const verified = socket.authorized;
        if (!verified) {
          done(false, `TLS certificate verification failed: ${socket.authorizationError || 'untrusted certificate'}`, {
            tlsVerified: false,
            tlsProtocol: socket.getProtocol() || null,
            tlsCipher: cipher?.name ?? null,
            certExpiresAt: cert?.valid_to ?? null,
          });
          return;
        }
        done(true, null, {
          tlsVerified: true,
          tlsProtocol: socket.getProtocol() || null,
          tlsCipher: cipher?.name ?? null,
          certExpiresAt: cert?.valid_to ?? null,
        });
      });
      socket.once('timeout', () => done(false, `TLS handshake to ${host}:${port} timed out after ${timeoutMs} ms.`));
      socket.once('error', (err) => done(false, `TLS connection failed for ${host}:${port}: ${err.message}`));
    });
  }
}
