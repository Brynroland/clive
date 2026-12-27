import crypto from 'node:crypto';
import type { StreamEventRecord } from './types.ts';

/**
 * Redacts stream keys, bearer tokens, and RTMP/RTMPS URL path secrets so
 * sensitive credentials never appear in logs, events, or error payloads.
 */
export function redactSecrets(input: string, knownSecrets: string[] = []): string {
  let out = input;
  for (const secret of knownSecrets) {
    const trimmed = secret.trim();
    if (trimmed.length >= 4) {
      out = out.split(trimmed).join('[REDACTED]');
      const encoded = encodeURIComponent(trimmed);
      if (encoded !== trimmed) {
        out = out.split(encoded).join('[REDACTED]');
      }
    }
  }
  // Redact common stream-key query params & trailing RTMP/RTMPS app/key paths
  out = out.replace(/((?:rtmps?):\/\/[^/\s]+\/[^/\s]+\/)([^\s"'?]+)/gi, '$1[REDACTED]');
  out = out.replace(/([?&](?:key|stream_key|passphrase|token|access_token|secret)=)[^&\s"']+/gi, '$1[REDACTED]');
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]');
  return out;
}

/**
 * Bounded, secret-redacted streaming event log independent of React UI.
 */
export class StreamEventManager {
  private readonly events: StreamEventRecord[] = [];
  private readonly maxEvents: number;
  private secretProvider: () => string[] = () => [];

  constructor(maxEvents = 200) {
    this.maxEvents = Math.max(20, Math.min(1000, maxEvents));
  }

  setSecretProvider(fn: () => string[]): void {
    this.secretProvider = fn;
  }

  emit(
    level: StreamEventRecord['level'],
    event: string,
    message: string,
    destinationId: string | null = null,
    extraSecrets: string[] = []
  ): StreamEventRecord {
    const secrets = [...this.secretProvider(), ...extraSecrets];
    const record: StreamEventRecord = {
      id: `evt-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      destinationId,
      level,
      event,
      message: redactSecrets(message, secrets).slice(0, 500),
    };
    this.events.push(record);
    if (this.events.length > this.maxEvents) {
      this.events.splice(0, this.events.length - this.maxEvents);
    }
    return record;
  }

  list(limit = 50): StreamEventRecord[] {
    const safeLimit = Math.max(1, Math.min(this.maxEvents, limit));
    return this.events.slice(-safeLimit).reverse();
  }

  clear(): void {
    this.events.length = 0;
  }
}
