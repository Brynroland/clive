/**
 * Phase 6: LowerThirdManager
 *
 * Manages 2-line / 3-line lower thirds with presenter, guest, programme,
 * location, and breaking-news presets. Enforces strict Preview vs Program
 * separation and supports timed auto-hide without touching camera sources.
 */

import crypto from 'node:crypto';
import {
  defaultAnimation,
  type GraphicsAnimationConfig,
  type GraphicsBus,
  type LowerThirdItem,
  type LowerThirdPresetKind,
} from './types.ts';

export class LowerThirdManager {
  private readonly items = new Map<string, LowerThirdItem>();

  constructor() {
    this.seedDefaults();
  }

  private seedDefaults(): void {
    const now = Date.now();
    const seeds: LowerThirdItem[] = [
      {
        id: 'lt_presenter_1',
        name: 'Host / Presenter',
        preset: 'presenter',
        lines: 2,
        line1: 'DAVID OKAFOR',
        line2: 'Senior Broadcast Host',
        line3: '',
        templateId: 'tpl_lt_broadcast_blue',
        accentColor: '#3b82f6',
        backgroundColor: '#0b1120',
        textColor: '#f8fafc',
        fontFamily: 'Inter, system-ui, sans-serif',
        animation: defaultAnimation({ inType: 'slide-left', outType: 'fade', durationMs: 320, holdDurationMs: 0 }),
        hotkeySlot: 1,
        previewActive: false,
        programActive: false,
        autoHideAt: null,
        updatedAt: now,
      },
      {
        id: 'lt_guest_2',
        name: 'Guest Speaker',
        preset: 'guest',
        lines: 3,
        line1: 'DR. AMINA HASSAN',
        line2: 'Keynote Speaker',
        line3: 'Live from Auditorium A',
        templateId: 'tpl_lt_broadcast_blue',
        accentColor: '#10b981',
        backgroundColor: '#0b1120',
        textColor: '#f8fafc',
        fontFamily: 'Inter, system-ui, sans-serif',
        animation: defaultAnimation({ inType: 'slide-left', outType: 'fade', durationMs: 320, holdDurationMs: 0 }),
        hotkeySlot: 2,
        previewActive: false,
        programActive: false,
        autoHideAt: null,
        updatedAt: now,
      },
      {
        id: 'lt_breaking_3',
        name: 'Breaking News',
        preset: 'breaking-news',
        lines: 2,
        line1: 'BREAKING NEWS',
        line2: 'Special Live Coverage In Progress',
        line3: '',
        templateId: 'tpl_lt_breaking_red',
        accentColor: '#ef4444',
        backgroundColor: '#1a090d',
        textColor: '#ffffff',
        fontFamily: 'Inter, system-ui, sans-serif',
        animation: defaultAnimation({ inType: 'slide-up', outType: 'slide-down', durationMs: 260, holdDurationMs: 0 }),
        hotkeySlot: 3,
        previewActive: false,
        programActive: false,
        autoHideAt: null,
        updatedAt: now,
      },
    ];
    for (const item of seeds) {
      this.items.set(item.id, item);
    }
  }

  list(): LowerThirdItem[] {
    return Array.from(this.items.values());
  }

  get(id: string): LowerThirdItem | undefined {
    return this.items.get(id);
  }

  create(input: {
    name: string;
    preset?: LowerThirdPresetKind;
    lines?: 2 | 3;
    line1: string;
    line2?: string;
    line3?: string;
    logoAssetId?: string;
    templateId?: string;
    accentColor?: string;
    backgroundColor?: string;
    textColor?: string;
    fontFamily?: string;
    animation?: Partial<GraphicsAnimationConfig>;
    hotkeySlot?: number | null;
  }): LowerThirdItem {
    const id = `lt_${crypto.randomBytes(6).toString('hex')}`;
    const item: LowerThirdItem = {
      id,
      name: input.name.trim().slice(0, 80) || 'Lower Third',
      preset: input.preset || 'custom',
      lines: input.lines === 3 ? 3 : 2,
      line1: (input.line1 || '').slice(0, 140),
      line2: (input.line2 || '').slice(0, 180),
      line3: (input.line3 || '').slice(0, 180),
      logoAssetId: input.logoAssetId,
      templateId: input.templateId || 'tpl_lt_broadcast_blue',
      accentColor: input.accentColor || '#3b82f6',
      backgroundColor: input.backgroundColor || '#0b1120',
      textColor: input.textColor || '#f8fafc',
      fontFamily: input.fontFamily || 'Inter, system-ui, sans-serif',
      animation: defaultAnimation(input.animation),
      hotkeySlot:
        typeof input.hotkeySlot === 'number' && input.hotkeySlot >= 1 && input.hotkeySlot <= 6
          ? Math.floor(input.hotkeySlot)
          : null,
      previewActive: false,
      programActive: false,
      autoHideAt: null,
      updatedAt: Date.now(),
    };
    this.items.set(id, item);
    return item;
  }

  update(id: string, patch: Partial<Omit<LowerThirdItem, 'id' | 'previewActive' | 'programActive' | 'autoHideAt'>>): LowerThirdItem {
    const existing = this.items.get(id);
    if (!existing) throw new Error(`Lower third not found: ${id}`);
    const updated: LowerThirdItem = {
      ...existing,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim().slice(0, 80) || existing.name : existing.name,
      line1: patch.line1 !== undefined ? patch.line1.slice(0, 140) : existing.line1,
      line2: patch.line2 !== undefined ? patch.line2.slice(0, 180) : existing.line2,
      line3: patch.line3 !== undefined ? patch.line3.slice(0, 180) : existing.line3,
      animation: patch.animation ? defaultAnimation({ ...existing.animation, ...patch.animation }) : existing.animation,
      updatedAt: Date.now(),
    };
    this.items.set(id, updated);
    return updated;
  }

  remove(id: string): boolean {
    return this.items.delete(id);
  }

  /**
   * Shows or hides a lower third strictly on the target bus (`preview` or `program`).
   * Staging on `preview` NEVER alters `program`.
   */
  setBusActive(id: string, bus: GraphicsBus, active: boolean, nowMs: number = Date.now()): LowerThirdItem {
    const item = this.items.get(id);
    if (!item) throw new Error(`Lower third not found: ${id}`);
    if (bus === 'preview') {
      item.previewActive = active;
    } else {
      item.programActive = active;
      item.autoHideAt =
        active && item.animation.holdDurationMs > 0
          ? nowMs + item.animation.holdDurationMs
          : null;
    }
    item.updatedAt = nowMs;
    return item;
  }

  takeToProgram(id: string, nowMs: number = Date.now()): LowerThirdItem {
    return this.setBusActive(id, 'program', true, nowMs);
  }

  clearBus(bus: GraphicsBus): number {
    let cleared = 0;
    const now = Date.now();
    for (const item of this.items.values()) {
      if (bus === 'preview' && item.previewActive) {
        item.previewActive = false;
        item.updatedAt = now;
        cleared++;
      } else if (bus === 'program' && item.programActive) {
        item.programActive = false;
        item.autoHideAt = null;
        item.updatedAt = now;
        cleared++;
      }
    }
    return cleared;
  }

  clearAll(): number {
    return this.clearBus('preview') + this.clearBus('program');
  }

  triggerHotkey(slot: number, bus: GraphicsBus = 'program', nowMs: number = Date.now()): LowerThirdItem | null {
    for (const item of this.items.values()) {
      if (item.hotkeySlot === slot) {
        const current = bus === 'preview' ? item.previewActive : item.programActive;
        return this.setBusActive(item.id, bus, !current, nowMs);
      }
    }
    return null;
  }

  /**
   * Expires timed lower thirds on Program whose holdDurationMs elapsed.
   */
  tick(nowMs: number = Date.now()): number {
    let hidden = 0;
    for (const item of this.items.values()) {
      if (item.programActive && item.autoHideAt !== null && nowMs >= item.autoHideAt) {
        item.programActive = false;
        item.autoHideAt = null;
        item.updatedAt = nowMs;
        hidden++;
      }
    }
    return hidden;
  }
}
