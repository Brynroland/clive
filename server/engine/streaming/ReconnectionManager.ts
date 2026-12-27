import type { ReconnectionConfig } from './types.ts';

/**
 * Exponential-backoff reconnection scheduler with clean cancellation on manual stop.
 */
export class ReconnectionManager {
  private readonly config: ReconnectionConfig;
  private attempt = 0;
  private reconnectionCount = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private nextRetryAt: string | null = null;

  constructor(config: ReconnectionConfig) {
    this.config = { ...config };
  }

  getState(): {
    attempt: number;
    maxRetries: number;
    reconnectionCount: number;
    nextRetryAt: string | null;
  } {
    return {
      attempt: this.attempt,
      maxRetries: this.config.maxRetries,
      reconnectionCount: this.reconnectionCount,
      nextRetryAt: this.nextRetryAt,
    };
  }

  canRetry(): boolean {
    return this.config.enabled && this.attempt < this.config.maxRetries;
  }

  computeDelayMs(nextAttemptIndex: number): number {
    const raw = this.config.baseDelayMs * Math.pow(2, Math.max(0, nextAttemptIndex - 1));
    return Math.min(this.config.maxDelayMs, Math.round(raw));
  }

  schedule(callback: () => void): { scheduled: boolean; delayMs: number; attempt: number } {
    this.cancel();
    if (!this.canRetry()) {
      return { scheduled: false, delayMs: 0, attempt: this.attempt };
    }
    this.attempt += 1;
    const delayMs = this.computeDelayMs(this.attempt);
    this.nextRetryAt = new Date(Date.now() + delayMs).toISOString();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.nextRetryAt = null;
      this.reconnectionCount += 1;
      callback();
    }, delayMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
    return { scheduled: true, delayMs, attempt: this.attempt };
  }

  markConnected(): void {
    this.attempt = 0;
    this.nextRetryAt = null;
    this.cancel();
  }

  cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.nextRetryAt = null;
  }
}
