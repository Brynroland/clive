/**
 * Phase 7: RemoteControlAuth
 *
 * Secured local/remote control API authentication.
 * - Loopback-only access by default (`allowRemoteIp: false`).
 * - Tokens stored exclusively as SHA-256 hex digests; verified via
 *   `crypto.timingSafeEqual` to prevent timing attacks.
 * - Explicit permission scopes (`read`, `scene`, `macro`, `graphics`,
 *   `recording`, `automation`).
 * - Never exposes stream keys or sensitive credentials.
 */

import crypto from 'node:crypto';
import type { RemotePermissionScope, RemoteTokenPublic, RemoteTokenRecord } from './../scenes/types.ts';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function isLoopbackAddress(ip: string | undefined): boolean {
  if (!ip) return false;
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

export class RemoteControlAuth {
  private readonly tokens = new Map<string, RemoteTokenRecord>();

  createToken(input: {
    label: string;
    scopes: RemotePermissionScope[];
    allowRemoteIp?: boolean;
  }): { token: RemoteTokenPublic; plaintextToken: string } {
    const allowedScopes = new Set<RemotePermissionScope>([
      'read', 'scene', 'macro', 'graphics', 'recording', 'automation',
    ]);
    const scopes = Array.from(new Set(input.scopes.filter((s) => allowedScopes.has(s))));
    if (scopes.length === 0) {
      throw new Error('At least one valid permission scope is required.');
    }

    const plaintextToken = `bry_${crypto.randomBytes(24).toString('base64url')}`;
    const id = `tok_${crypto.randomBytes(5).toString('hex')}`;
    const record: RemoteTokenRecord = {
      id,
      label: (input.label || 'Control Client').trim().slice(0, 64),
      tokenHash: sha256Hex(plaintextToken),
      scopes,
      allowRemoteIp: Boolean(input.allowRemoteIp),
      createdAt: Date.now(),
      lastUsedAt: null,
      revoked: false,
    };
    this.tokens.set(id, record);
    return { token: this.toPublic(record), plaintextToken };
  }

  listTokens(): RemoteTokenPublic[] {
    return Array.from(this.tokens.values()).map((t) => this.toPublic(t));
  }

  revokeToken(id: string): boolean {
    const rec = this.tokens.get(id);
    if (!rec) return false;
    rec.revoked = true;
    return true;
  }

  /**
   * Verifies a Bearer token against SHA-256 digests using constant-time comparison,
   * enforces localhost restriction unless `allowRemoteIp` is true, and verifies scope.
   */
  authorize(params: {
    authHeader?: string;
    remoteIp?: string;
    requiredScope: RemotePermissionScope;
  }): { ok: true; token: RemoteTokenPublic } | { ok: false; status: 401 | 403; error: string } {
    const header = params.authHeader || '';
    const match = /^Bearer\s+([A-Za-z0-9_-]{16,128})$/.exec(header.trim());
    if (!match) {
      return { ok: false, status: 401, error: 'Missing or invalid Bearer control token.' };
    }
    const candidateHashBuf = Buffer.from(sha256Hex(match[1]), 'hex');

    let matched: RemoteTokenRecord | null = null;
    for (const rec of this.tokens.values()) {
      if (rec.revoked) continue;
      const storedBuf = Buffer.from(rec.tokenHash, 'hex');
      if (storedBuf.length === candidateHashBuf.length && crypto.timingSafeEqual(storedBuf, candidateHashBuf)) {
        matched = rec;
        break;
      }
    }

    if (!matched) {
      return { ok: false, status: 401, error: 'Unauthorized remote control token.' };
    }
    if (!matched.allowRemoteIp && !isLoopbackAddress(params.remoteIp)) {
      return { ok: false, status: 403, error: 'This token is restricted to localhost access only.' };
    }
    if (!matched.scopes.includes(params.requiredScope)) {
      return { ok: false, status: 403, error: `Token lacks required "${params.requiredScope}" permission.` };
    }

    matched.lastUsedAt = Date.now();
    return { ok: true, token: this.toPublic(matched) };
  }

  private toPublic(rec: RemoteTokenRecord): RemoteTokenPublic {
    return {
      id: rec.id,
      label: rec.label,
      scopes: [...rec.scopes],
      allowRemoteIp: rec.allowRemoteIp,
      createdAt: rec.createdAt,
      lastUsedAt: rec.lastUsedAt,
      revoked: rec.revoked,
    };
  }
}
