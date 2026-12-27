/**
 * Phase 6: OverlayManager
 *
 * Independent CRUD registry for overlay sources (text, image, PNG, GIF,
 * alpha video, browser, logo, clock, template) and graphics playlist items.
 * Never mutates camera inputs or interrupts capture/recording/streaming.
 */

import crypto from 'node:crypto';
import {
  defaultAnimation,
  defaultTransform,
  type GraphicsAnimationConfig,
  type GraphicsBus,
  type GraphicsSource,
  type GraphicsSourceType,
  type GraphicsTextStyle,
  type GraphicsTransform,
  type ClockConfig,
  type PlaylistItem,
} from './types.ts';

export class OverlayManager {
  private readonly sources = new Map<string, GraphicsSource>();
  private playlist: PlaylistItem[] = [];

  constructor() {
    this.seedDefaults();
  }

  private seedDefaults(): void {
    const now = Date.now();
    const cornerLogo: GraphicsSource = {
      id: 'gfx_logo_bug',
      name: 'Station Bug',
      type: 'logo',
      enabled: true,
      locked: false,
      zIndex: 300,
      previewVisible: false,
      programVisible: false,
      transform: defaultTransform({ x: 0.86, y: 0.05, width: 0.10, height: 0.09, opacity: 0.9 }),
      animation: defaultAnimation({ inType: 'fade', outType: 'fade', durationMs: 300 }),
      textStyle: {
        content: 'LIVE',
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 20,
        fontWeight: '800',
        color: '#ffffff',
        backgroundColor: '#dc2626',
        backgroundOpacity: 0.95,
        align: 'center',
        paddingX: 16,
        paddingY: 8,
        borderRadius: 2,
        shadow: true,
      },
      hasAlpha: true,
      createdAt: now,
      updatedAt: now,
    };
    const liveClock: GraphicsSource = {
      id: 'gfx_clock_1',
      name: 'Broadcast Clock',
      type: 'clock',
      enabled: true,
      locked: false,
      zIndex: 320,
      previewVisible: false,
      programVisible: false,
      transform: defaultTransform({ x: 0.82, y: 0.85, width: 0.14, height: 0.06, opacity: 0.95 }),
      animation: defaultAnimation({ inType: 'fade', outType: 'fade', durationMs: 250 }),
      clock: {
        mode: 'clock',
        format: 'HH:mm:ss',
        countdownTargetMs: null,
        prefix: '',
      },
      textStyle: {
        content: '00:00:00',
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: 24,
        fontWeight: '700',
        color: '#f8fafc',
        backgroundColor: '#0f172a',
        backgroundOpacity: 0.88,
        align: 'center',
        paddingX: 12,
        paddingY: 6,
        borderRadius: 2,
        shadow: false,
      },
      hasAlpha: true,
      createdAt: now,
      updatedAt: now,
    };
    this.sources.set(cornerLogo.id, cornerLogo);
    this.sources.set(liveClock.id, liveClock);

    this.playlist = [
      {
        id: 'pl_1',
        label: 'Station Bug',
        sourceId: cornerLogo.id,
        kind: 'source',
        order: 0,
        hotkeySlot: 4,
        durationMs: 0,
        notes: 'Top-right LIVE indicator',
      },
      {
        id: 'pl_2',
        label: 'Host / Presenter',
        lowerThirdId: 'lt_presenter_1',
        kind: 'lower-third',
        order: 1,
        hotkeySlot: 1,
        durationMs: 0,
        notes: 'Primary host lower third',
      },
      {
        id: 'pl_3',
        label: 'Guest Speaker',
        lowerThirdId: 'lt_guest_2',
        kind: 'lower-third',
        order: 2,
        hotkeySlot: 2,
        durationMs: 0,
        notes: 'Three-line guest lower third',
      },
      {
        id: 'pl_4',
        label: 'Broadcast Clock',
        sourceId: liveClock.id,
        kind: 'source',
        order: 3,
        hotkeySlot: 5,
        durationMs: 0,
        notes: 'Live HH:mm:ss clock',
      },
    ];
  }

  listSources(): GraphicsSource[] {
    return Array.from(this.sources.values()).sort((a, b) => a.zIndex - b.zIndex);
  }

  getSource(id: string): GraphicsSource | undefined {
    return this.sources.get(id);
  }

  addSource(input: {
    name: string;
    type: GraphicsSourceType;
    zIndex?: number;
    transform?: Partial<GraphicsTransform>;
    animation?: Partial<GraphicsAnimationConfig>;
    textStyle?: Partial<GraphicsTextStyle>;
    assetId?: string;
    assetPath?: string;
    hasAlpha?: boolean;
    lowerThirdId?: string;
    tickerId?: string;
    scoreboardId?: string;
    browserSourceId?: string;
    clock?: ClockConfig;
    templateId?: string;
    chromaKeyId?: string;
    lumaKeyId?: string;
    metadata?: Record<string, string | number | boolean>;
  }): GraphicsSource {
    const now = Date.now();
    const id = `gfx_${crypto.randomBytes(6).toString('hex')}`;
    const maxZ = this.listSources().reduce((m, s) => Math.max(m, s.zIndex), 100);
    const src: GraphicsSource = {
      id,
      name: (input.name || 'Overlay').trim().slice(0, 80),
      type: input.type,
      enabled: true,
      locked: false,
      zIndex: input.zIndex ?? maxZ + 10,
      previewVisible: false,
      programVisible: false,
      transform: defaultTransform(input.transform),
      animation: defaultAnimation(input.animation),
      textStyle: input.textStyle
        ? {
            content: input.textStyle.content ?? 'Overlay Text',
            fontFamily: input.textStyle.fontFamily ?? 'Inter, system-ui, sans-serif',
            fontSize: input.textStyle.fontSize ?? 32,
            fontWeight: input.textStyle.fontWeight ?? '700',
            color: input.textStyle.color ?? '#f8fafc',
            backgroundColor: input.textStyle.backgroundColor ?? '#0f172a',
            backgroundOpacity: input.textStyle.backgroundOpacity ?? 0.85,
            align: input.textStyle.align ?? 'left',
            paddingX: input.textStyle.paddingX ?? 16,
            paddingY: input.textStyle.paddingY ?? 10,
            borderRadius: input.textStyle.borderRadius ?? 2,
            shadow: input.textStyle.shadow ?? true,
          }
        : undefined,
      assetId: input.assetId,
      assetPath: input.assetPath,
      hasAlpha: Boolean(
        input.hasAlpha ??
          (input.type === 'png' ||
            input.type === 'gif' ||
            input.type === 'text' ||
            input.type === 'logo' ||
            input.type === 'clock' ||
            input.type === 'lower-third' ||
            input.type === 'ticker' ||
            input.type === 'scoreboard')
      ),
      lowerThirdId: input.lowerThirdId,
      tickerId: input.tickerId,
      scoreboardId: input.scoreboardId,
      browserSourceId: input.browserSourceId,
      clock: input.clock,
      templateId: input.templateId,
      chromaKeyId: input.chromaKeyId,
      lumaKeyId: input.lumaKeyId,
      metadata: input.metadata,
      createdAt: now,
      updatedAt: now,
    };
    this.sources.set(id, src);
    return src;
  }

  updateSource(id: string, patch: Partial<Omit<GraphicsSource, 'id' | 'createdAt'>>): GraphicsSource {
    const existing = this.sources.get(id);
    if (!existing) throw new Error(`Graphics source not found: ${id}`);
    const updated: GraphicsSource = {
      ...existing,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim().slice(0, 80) || existing.name : existing.name,
      transform: patch.transform
        ? defaultTransform({
            ...existing.transform,
            ...patch.transform,
            crop: { ...existing.transform.crop, ...(patch.transform.crop || {}) },
          })
        : existing.transform,
      animation: patch.animation
        ? defaultAnimation({ ...existing.animation, ...patch.animation })
        : existing.animation,
      textStyle: patch.textStyle && existing.textStyle
        ? { ...existing.textStyle, ...patch.textStyle }
        : patch.textStyle ?? existing.textStyle,
      updatedAt: Date.now(),
    };
    this.sources.set(id, updated);
    return updated;
  }

  duplicateSource(id: string): GraphicsSource {
    const existing = this.sources.get(id);
    if (!existing) throw new Error(`Graphics source not found: ${id}`);
    return this.addSource({
      ...existing,
      name: `${existing.name} (Copy)`,
      zIndex: existing.zIndex + 5,
      transform: {
        ...existing.transform,
        x: Math.min(0.85, existing.transform.x + 0.03),
        y: Math.min(0.85, existing.transform.y + 0.03),
        crop: { ...existing.transform.crop },
      },
      animation: { ...existing.animation },
      textStyle: existing.textStyle ? { ...existing.textStyle } : undefined,
      clock: existing.clock ? { ...existing.clock } : undefined,
      metadata: existing.metadata ? { ...existing.metadata } : undefined,
    });
  }

  removeSource(id: string): boolean {
    this.playlist = this.playlist.filter((p) => p.sourceId !== id);
    return this.sources.delete(id);
  }

  setSourceBusVisible(id: string, bus: GraphicsBus, visible: boolean): GraphicsSource {
    const existing = this.sources.get(id);
    if (!existing) throw new Error(`Graphics source not found: ${id}`);
    if (bus === 'preview') existing.previewVisible = visible;
    else existing.programVisible = visible;
    existing.updatedAt = Date.now();
    return existing;
  }

  reorderSources(orderedIds: string[]): GraphicsSource[] {
    let z = 100;
    for (const id of orderedIds) {
      const src = this.sources.get(id);
      if (src) {
        src.zIndex = z;
        src.updatedAt = Date.now();
        z += 10;
      }
    }
    return this.listSources();
  }

  clearBus(bus: GraphicsBus): number {
    let cleared = 0;
    const now = Date.now();
    for (const src of this.sources.values()) {
      if (bus === 'preview' && src.previewVisible) {
        src.previewVisible = false;
        src.updatedAt = now;
        cleared++;
      } else if (bus === 'program' && src.programVisible) {
        src.programVisible = false;
        src.updatedAt = now;
        cleared++;
      }
    }
    return cleared;
  }

  // ---- Graphics Playlist ----
  listPlaylist(): PlaylistItem[] {
    return [...this.playlist].sort((a, b) => a.order - b.order);
  }

  addPlaylistItem(input: Omit<PlaylistItem, 'id' | 'order'>): PlaylistItem {
    const item: PlaylistItem = {
      ...input,
      id: `pl_${crypto.randomBytes(5).toString('hex')}`,
      order: this.playlist.length,
    };
    this.playlist.push(item);
    return item;
  }

  updatePlaylistItem(id: string, patch: Partial<Omit<PlaylistItem, 'id'>>): PlaylistItem {
    const idx = this.playlist.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error(`Playlist item not found: ${id}`);
    this.playlist[idx] = { ...this.playlist[idx], ...patch };
    return this.playlist[idx];
  }

  removePlaylistItem(id: string): boolean {
    const before = this.playlist.length;
    this.playlist = this.playlist.filter((p) => p.id !== id);
    this.playlist.forEach((p, idx) => {
      p.order = idx;
    });
    return this.playlist.length !== before;
  }

  reorderPlaylist(orderedIds: string[]): PlaylistItem[] {
    const byId = new Map(this.playlist.map((p) => [p.id, p]));
    const next: PlaylistItem[] = [];
    for (const id of orderedIds) {
      const found = byId.get(id);
      if (found) {
        next.push(found);
        byId.delete(id);
      }
    }
    for (const rest of byId.values()) {
      next.push(rest);
    }
    next.forEach((p, idx) => {
      p.order = idx;
    });
    this.playlist = next;
    return this.listPlaylist();
  }
}
