/**
 * Phase 7: AutomationSafetyManager
 *
 * Enforces priority conflict resolution (`manual > safety-fallback > remote >
 * macro > schedule > audio-switch > media-event`), global pause, locking, and
 * duplicate event suppression so automation never fights the operator or loops.
 */

import type { AutomationPrioritySource } from './../scenes/types.ts';

const SOURCE_PRIORITY: Record<AutomationPrioritySource, number> = {
  manual: 100,
  'safety-fallback': 90,
  remote: 80,
  macro: 70,
  schedule: 60,
  'audio-switch': 50,
  'media-event': 40,
};

export class AutomationSafetyManager {
  private globalPaused = false;
  private locked = false;
  private readonly recentEvents = new Map<string, number>();
  private readonly dedupeWindowMs: number;

  constructor(dedupeWindowMs = 600) {
    this.dedupeWindowMs = dedupeWindowMs;
  }

  getPriority(source: AutomationPrioritySource): number {
    return SOURCE_PRIORITY[source] ?? 10;
  }

  isPaused(): boolean {
    return this.globalPaused;
  }

  setPaused(paused: boolean): boolean {
    this.globalPaused = Boolean(paused);
    return this.globalPaused;
  }

  isLocked(): boolean {
    return this.locked;
  }

  setLocked(locked: boolean): boolean {
    this.locked = Boolean(locked);
    return this.locked;
  }

  /**
   * Returns true if an action from `source` is permitted right now.
   * Manual commands ALWAYS override pause/lock safely.
   */
  canExecute(source: AutomationPrioritySource): { allowed: boolean; reason?: string } {
    if (source === 'manual') return { allowed: true };
    if (this.globalPaused) return { allowed: false, reason: 'Global automation is paused.' };
    if (this.locked && source !== 'safety-fallback') {
      return { allowed: false, reason: 'Automation is locked by operator.' };
    }
    return { allowed: true };
  }

  /**
   * Returns true when `incoming` wins over `current`.
   */
  resolvesConflict(incoming: AutomationPrioritySource, current: AutomationPrioritySource): boolean {
    return this.getPriority(incoming) >= this.getPriority(current);
  }

  /**
   * Duplicate-event guard: returns true if this dedupeKey has NOT fired within
   * `windowMs`, marking it seen now.
   */
  claimEvent(dedupeKey: string, nowMs: number = Date.now(), windowMs: number = this.dedupeWindowMs): boolean {
    const prev = this.recentEvents.get(dedupeKey);
    if (prev !== undefined && nowMs - prev < windowMs) {
      return false;
    }
    this.recentEvents.set(dedupeKey, nowMs);
    if (this.recentEvents.size > 500) {
      const cutoff = nowMs - Math.max(windowMs, 10_000);
      for (const [k, ts] of this.recentEvents.entries()) {
        if (ts < cutoff) this.recentEvents.delete(k);
      }
    }
    return true;
  }
}
