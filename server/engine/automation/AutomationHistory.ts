/**
 * Phase 7: AutomationHistory
 *
 * Bounded ring-buffer event log for scene switches, automation rules, macros,
 * schedules, and remote control commands. Never stores secrets or stream keys.
 */

import crypto from 'node:crypto';
import type { AutomationHistoryEntry, AutomationPrioritySource } from './../scenes/types.ts';

const MAX_ENTRIES = 300;
const REDACT_KEYS = /streamkey|token|secret|password|passphrase|authorization/i;

function sanitizeDetails(
  details?: Record<string, string | number | boolean | null>
): Record<string, string | number | boolean | null> | undefined {
  if (!details) return undefined;
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(details)) {
    out[k] = REDACT_KEYS.test(k) ? '[REDACTED]' : v;
  }
  return out;
}

export class AutomationHistory {
  private readonly entries: AutomationHistoryEntry[] = [];

  record(
    level: AutomationHistoryEntry['level'],
    source: AutomationPrioritySource | 'system',
    action: string,
    message: string,
    details?: Record<string, string | number | boolean | null>
  ): AutomationHistoryEntry {
    const entry: AutomationHistoryEntry = {
      id: `evt_${crypto.randomBytes(5).toString('hex')}`,
      timestamp: Date.now(),
      level,
      source,
      action: action.slice(0, 80),
      message: message.slice(0, 320),
      details: sanitizeDetails(details),
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.shift();
    }
    return entry;
  }

  list(limit = 100): AutomationHistoryEntry[] {
    const n = Math.max(1, Math.min(MAX_ENTRIES, Math.round(limit)));
    return this.entries.slice(-n).reverse();
  }

  clear(): void {
    this.entries.length = 0;
  }
}
