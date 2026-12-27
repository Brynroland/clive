/**
 * Phase 6: TickerManager
 *
 * Continuous news crawler / ticker engine. Scroll offset advances strictly
 * from monotonic wall-clock delta so updates to message text, speed, or style
 * apply immediately without restarting the video compositor or encoders.
 */

import crypto from 'node:crypto';
import type { GraphicsBus, TickerMessage, TickerState } from './types.ts';

export class TickerManager {
  private state: TickerState;

  constructor() {
    const now = Date.now();
    this.state = {
      id: 'ticker_main',
      name: 'Main News Ticker',
      messages: [
        {
          id: 'tmsg_1',
          tag: 'LIVE',
          text: 'Welcome to the live broadcast — thank you for joining us today.',
          enabled: true,
        },
        {
          id: 'tmsg_2',
          tag: 'INFO',
          text: 'Update ticker headlines live without interrupting Program output.',
          enabled: true,
        },
      ],
      direction: 'left',
      speedPxPerSec: 90,
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 22,
      textColor: '#f8fafc',
      backgroundColor: '#090d16',
      backgroundOpacity: 0.92,
      spacingPx: 64,
      loop: true,
      running: false,
      paused: false,
      previewVisible: false,
      programVisible: false,
      scrollOffsetPx: 0,
      lastTickAt: now,
      updatedAt: now,
    };
  }

  getState(nowMs: number = Date.now()): TickerState {
    this.advance(nowMs);
    return {
      ...this.state,
      messages: this.state.messages.map((m) => ({ ...m })),
    };
  }

  /**
   * Advances the crawler scroll offset based on elapsed milliseconds.
   */
  advance(nowMs: number = Date.now()): number {
    const dtMs = Math.max(0, Math.min(10_000, nowMs - this.state.lastTickAt));
    this.state.lastTickAt = nowMs;
    if (!this.state.running || this.state.paused) {
      return this.state.scrollOffsetPx;
    }
    const sign = this.state.direction === 'left' ? 1 : -1;
    const totalLen = this.estimateTrackWidthPx();
    let next = this.state.scrollOffsetPx + sign * ((this.state.speedPxPerSec * dtMs) / 1000);
    if (this.state.loop && totalLen > 0) {
      next = ((next % totalLen) + totalLen) % totalLen;
    }
    this.state.scrollOffsetPx = Math.round(next * 100) / 100;
    return this.state.scrollOffsetPx;
  }

  estimateTrackWidthPx(): number {
    const active = this.state.messages.filter((m) => m.enabled && m.text.trim().length > 0);
    if (active.length === 0) return 0;
    const avgCharPx = this.state.fontSize * 0.56;
    return active.reduce((acc, m) => {
      const labelLen = (m.tag ? m.tag.length + 3 : 0) + m.text.length;
      return acc + Math.max(120, Math.round(labelLen * avgCharPx)) + this.state.spacingPx;
    }, 0);
  }

  updateConfig(patch: Partial<Omit<TickerState, 'id' | 'scrollOffsetPx' | 'lastTickAt' | 'updatedAt'>>): TickerState {
    const now = Date.now();
    this.advance(now);
    this.state = {
      ...this.state,
      ...patch,
      speedPxPerSec:
        patch.speedPxPerSec !== undefined
          ? Math.max(10, Math.min(600, Number(patch.speedPxPerSec) || 90))
          : this.state.speedPxPerSec,
      fontSize:
        patch.fontSize !== undefined
          ? Math.max(12, Math.min(72, Math.round(Number(patch.fontSize) || 22)))
          : this.state.fontSize,
      backgroundOpacity:
        patch.backgroundOpacity !== undefined
          ? Math.max(0, Math.min(1, Number(patch.backgroundOpacity)))
          : this.state.backgroundOpacity,
      spacingPx:
        patch.spacingPx !== undefined
          ? Math.max(16, Math.min(320, Math.round(Number(patch.spacingPx) || 64)))
          : this.state.spacingPx,
      messages: Array.isArray(patch.messages)
        ? patch.messages.map((m) => ({
            id: m.id || `tmsg_${crypto.randomBytes(4).toString('hex')}`,
            text: String(m.text || '').slice(0, 400),
            tag: m.tag ? String(m.tag).slice(0, 24) : undefined,
            enabled: m.enabled !== false,
          }))
        : this.state.messages,
      updatedAt: now,
    };
    return this.getState(now);
  }

  addMessage(text: string, tag?: string): TickerMessage {
    const trimmed = String(text || '').trim().slice(0, 400);
    if (!trimmed) throw new Error('Ticker message text cannot be empty.');
    const msg: TickerMessage = {
      id: `tmsg_${crypto.randomBytes(4).toString('hex')}`,
      text: trimmed,
      tag: tag ? String(tag).trim().slice(0, 24) : undefined,
      enabled: true,
    };
    this.state.messages.push(msg);
    this.state.updatedAt = Date.now();
    return msg;
  }

  updateMessage(id: string, patch: Partial<Omit<TickerMessage, 'id'>>): TickerMessage {
    const target = this.state.messages.find((m) => m.id === id);
    if (!target) throw new Error(`Ticker message not found: ${id}`);
    if (patch.text !== undefined) target.text = String(patch.text).slice(0, 400);
    if (patch.tag !== undefined) target.tag = patch.tag ? String(patch.tag).slice(0, 24) : undefined;
    if (patch.enabled !== undefined) target.enabled = Boolean(patch.enabled);
    this.state.updatedAt = Date.now();
    return { ...target };
  }

  removeMessage(id: string): boolean {
    const before = this.state.messages.length;
    this.state.messages = this.state.messages.filter((m) => m.id !== id);
    if (this.state.messages.length !== before) {
      this.state.updatedAt = Date.now();
      return true;
    }
    return false;
  }

  start(nowMs: number = Date.now()): TickerState {
    this.state.running = true;
    this.state.paused = false;
    this.state.lastTickAt = nowMs;
    this.state.updatedAt = nowMs;
    return this.getState(nowMs);
  }

  pause(nowMs: number = Date.now()): TickerState {
    this.advance(nowMs);
    this.state.paused = true;
    this.state.updatedAt = nowMs;
    return this.getState(nowMs);
  }

  resume(nowMs: number = Date.now()): TickerState {
    this.state.running = true;
    this.state.paused = false;
    this.state.lastTickAt = nowMs;
    this.state.updatedAt = nowMs;
    return this.getState(nowMs);
  }

  stop(nowMs: number = Date.now()): TickerState {
    this.state.running = false;
    this.state.paused = false;
    this.state.scrollOffsetPx = 0;
    this.state.lastTickAt = nowMs;
    this.state.updatedAt = nowMs;
    return this.getState(nowMs);
  }

  setBusVisible(bus: GraphicsBus, visible: boolean): TickerState {
    if (bus === 'preview') this.state.previewVisible = visible;
    else this.state.programVisible = visible;
    this.state.updatedAt = Date.now();
    return this.getState();
  }

  getFormattedText(): string {
    return this.state.messages
      .filter((m) => m.enabled && m.text.trim().length > 0)
      .map((m) => (m.tag ? `[${m.tag}] ${m.text}` : m.text))
      .join('   •   ');
  }
}
