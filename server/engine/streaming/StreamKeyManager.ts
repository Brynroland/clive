import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface EncryptedRecord {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ct: string;
  masked: string;
  updatedAt: string;
}

interface EncryptedVaultFile {
  version: 1;
  salt: string;
  records: Record<string, EncryptedRecord>;
}

/**
 * Encrypts and stores stream keys at rest using AES-256-GCM.
 *
 * Key sourcing:
 * - On desktop/Electron builds, Electron's OS-backed safeStorage (Windows Credential
 *   Manager / DPAPI) protects credentials via IPC.
 * - On the headless engine / server, reads `process.env.STREAM_KEY_SECRET` when
 *   configured, otherwise derives an ephemeral in-memory 256-bit key via
 *   `crypto.randomBytes(32)` so plaintext keys are NEVER persisted to disk.
 */
export class StreamKeyManager {
  private readonly filePath: string | null;
  private readonly masterKey: Buffer;
  private readonly persistentKeyConfigured: boolean;
  private readonly records = new Map<string, EncryptedRecord>();
  private salt: string;

  constructor(options?: { storagePath?: string | null; secretEnv?: string }) {
    this.filePath = options?.storagePath ? path.resolve(options.storagePath) : null;
    const rawEnv = (options?.secretEnv ?? process.env['STREAM_KEY_SECRET'] ?? '').trim();
    this.persistentKeyConfigured = rawEnv.length > 0;
    this.salt = crypto.randomBytes(16).toString('hex');

    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as EncryptedVaultFile;
        if (parsed && parsed.version === 1 && typeof parsed.salt === 'string' && parsed.records) {
          this.salt = parsed.salt;
          for (const [id, rec] of Object.entries(parsed.records)) {
            if (rec && rec.alg === 'aes-256-gcm' && typeof rec.ct === 'string') {
              this.records.set(id, rec);
            }
          }
        }
      } catch {
        // Ignore unreadable/legacy vault file; start clean.
      }
    }

    this.masterKey = this.persistentKeyConfigured
      ? crypto.scryptSync(rawEnv, this.salt, 32)
      : crypto.randomBytes(32);
  }

  isPersistentKeyConfigured(): boolean {
    return this.persistentKeyConfigured;
  }

  maskKey(streamKey: string): string {
    const trimmed = streamKey.trim();
    if (!trimmed) return '';
    if (trimmed.length <= 4) return '••••';
    return `••••••••${trimmed.slice(-4)}`;
  }

  setKey(destinationId: string, streamKey: string): { hasKey: boolean; masked: string } {
    const id = destinationId.trim();
    if (!id || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
      throw new Error('Invalid destination id.');
    }
    const clean = streamKey.trim();
    if (!clean) {
      this.deleteKey(id);
      return { hasKey: false, masked: '' };
    }
    if (clean.length > 512 || /[\r\n\0]/.test(clean)) {
      throw new Error('Stream key contains invalid characters or exceeds maximum length.');
    }

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.masterKey, iv);
    const ctBuf = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
    const tagBuf = cipher.getAuthTag();
    const masked = this.maskKey(clean);

    this.records.set(id, {
      v: 1,
      alg: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: tagBuf.toString('base64'),
      ct: ctBuf.toString('base64'),
      masked,
      updatedAt: new Date().toISOString(),
    });

    this.persist();
    return { hasKey: true, masked };
  }

  getKey(destinationId: string): string | null {
    const rec = this.records.get(destinationId);
    if (!rec) return null;
    try {
      const iv = Buffer.from(rec.iv, 'base64');
      const tag = Buffer.from(rec.tag, 'base64');
      const ct = Buffer.from(rec.ct, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.masterKey, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
      return plain || null;
    } catch {
      return null;
    }
  }

  getKeyMeta(destinationId: string): { hasKey: boolean; masked: string } {
    const rec = this.records.get(destinationId);
    if (!rec) return { hasKey: false, masked: '' };
    return { hasKey: true, masked: rec.masked };
  }

  deleteKey(destinationId: string): boolean {
    const existed = this.records.delete(destinationId);
    if (existed) this.persist();
    return existed;
  }

  /**
   * Returns all currently decryptable secrets strictly for in-memory log redaction.
   */
  getSecretsForRedaction(): string[] {
    const secrets: string[] = [];
    for (const id of this.records.keys()) {
      const k = this.getKey(id);
      if (k) secrets.push(k);
    }
    return secrets;
  }

  private persist(): void {
    if (!this.filePath) return;
    // Only write encrypted records to disk when a persistent key is configured;
    // otherwise keep ephemeral records strictly in memory so they are never orphaned.
    if (!this.persistentKeyConfigured) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const payload: EncryptedVaultFile = {
        version: 1,
        salt: this.salt,
        records: Object.fromEntries(this.records.entries()),
      };
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Non-fatal; caller still operates in memory.
    }
  }
}
