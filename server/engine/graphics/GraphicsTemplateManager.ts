/**
 * Phase 6: GraphicsTemplateManager
 *
 * Reusable design templates for overlays, lower thirds, tickers, scoreboards,
 * and station logos. Templates remain decoupled from live runtime data.
 */

import crypto from 'node:crypto';
import {
  defaultAnimation,
  defaultTransform,
  type GraphicsAnimationConfig,
  type GraphicsTemplate,
  type GraphicsTransform,
} from './types.ts';

export class GraphicsTemplateManager {
  private readonly templates = new Map<string, GraphicsTemplate>();

  constructor() {
    this.seedDefaults();
  }

  private seedDefaults(): void {
    const now = Date.now();
    const defaults: GraphicsTemplate[] = [
      {
        id: 'tpl_lt_broadcast_blue',
        name: 'Broadcast Lower Third (Cobalt)',
        category: 'lower-third',
        description: 'Clean two-bar newsroom lower third with sharp left accent bar.',
        accentColor: '#3b82f6',
        primaryColor: '#0b1120',
        secondaryColor: '#f8fafc',
        fontFamily: 'Inter, system-ui, sans-serif',
        transform: defaultTransform({ x: 0.05, y: 0.77, width: 0.44, height: 0.14 }),
        animation: defaultAnimation({ inType: 'slide-left', outType: 'fade', durationMs: 320 }),
        builtIn: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tpl_lt_breaking_red',
        name: 'Breaking News Banner (Crimson)',
        category: 'lower-third',
        description: 'High-contrast crimson breaking-news lower third.',
        accentColor: '#ef4444',
        primaryColor: '#18090c',
        secondaryColor: '#ffffff',
        fontFamily: 'Inter, system-ui, sans-serif',
        transform: defaultTransform({ x: 0.04, y: 0.78, width: 0.54, height: 0.14 }),
        animation: defaultAnimation({ inType: 'slide-up', outType: 'slide-down', durationMs: 260 }),
        builtIn: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tpl_scoreboard_pro',
        name: 'Match Scorebug (Slate)',
        category: 'scoreboard',
        description: 'Compact top-left broadcast scorebug decoupled from match data.',
        accentColor: '#10b981',
        primaryColor: '#0f172a',
        secondaryColor: '#f1f5f9',
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        transform: defaultTransform({ x: 0.03, y: 0.04, width: 0.30, height: 0.08 }),
        animation: defaultAnimation({ inType: 'fade', outType: 'fade', durationMs: 240 }),
        builtIn: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tpl_ticker_bar',
        name: 'Bottom News Ticker',
        category: 'ticker',
        description: 'Full-width bottom scrolling crawler strip.',
        accentColor: '#f59e0b',
        primaryColor: '#090d16',
        secondaryColor: '#e2e8f0',
        fontFamily: 'Inter, system-ui, sans-serif',
        transform: defaultTransform({ x: 0.0, y: 0.93, width: 1.0, height: 0.07 }),
        animation: defaultAnimation({ inType: 'slide-up', outType: 'slide-down', durationMs: 250 }),
        builtIn: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tpl_logo_bug',
        name: 'Station Corner Bug',
        category: 'logo',
        description: 'Top-right translucent channel identity logo slot.',
        accentColor: '#64748b',
        primaryColor: '#000000',
        secondaryColor: '#f8fafc',
        fontFamily: 'Inter, system-ui, sans-serif',
        transform: defaultTransform({ x: 0.86, y: 0.05, width: 0.10, height: 0.09, opacity: 0.88 }),
        animation: defaultAnimation({ inType: 'fade', outType: 'fade', durationMs: 300 }),
        builtIn: true,
        createdAt: now,
        updatedAt: now,
      },
    ];
    for (const tpl of defaults) {
      this.templates.set(tpl.id, tpl);
    }
  }

  list(category?: GraphicsTemplate['category']): GraphicsTemplate[] {
    const all = Array.from(this.templates.values());
    return category ? all.filter((t) => t.category === category) : all;
  }

  get(id: string): GraphicsTemplate | undefined {
    return this.templates.get(id);
  }

  create(input: {
    name: string;
    category: GraphicsTemplate['category'];
    description?: string;
    accentColor?: string;
    primaryColor?: string;
    secondaryColor?: string;
    fontFamily?: string;
    transform?: Partial<GraphicsTransform>;
    animation?: Partial<GraphicsAnimationConfig>;
  }): GraphicsTemplate {
    const now = Date.now();
    const id = `tpl_${crypto.randomBytes(6).toString('hex')}`;
    const tpl: GraphicsTemplate = {
      id,
      name: input.name.trim().slice(0, 80) || 'Untitled Template',
      category: input.category,
      description: (input.description || '').trim().slice(0, 240),
      accentColor: input.accentColor || '#3b82f6',
      primaryColor: input.primaryColor || '#0f172a',
      secondaryColor: input.secondaryColor || '#f8fafc',
      fontFamily: input.fontFamily || 'Inter, system-ui, sans-serif',
      transform: defaultTransform(input.transform),
      animation: defaultAnimation(input.animation),
      builtIn: false,
      createdAt: now,
      updatedAt: now,
    };
    this.templates.set(id, tpl);
    return tpl;
  }

  update(id: string, patch: Partial<Omit<GraphicsTemplate, 'id' | 'builtIn' | 'createdAt'>>): GraphicsTemplate {
    const existing = this.templates.get(id);
    if (!existing) throw new Error(`Template not found: ${id}`);
    const updated: GraphicsTemplate = {
      ...existing,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim().slice(0, 80) || existing.name : existing.name,
      transform: patch.transform ? defaultTransform({ ...existing.transform, ...patch.transform }) : existing.transform,
      animation: patch.animation ? defaultAnimation({ ...existing.animation, ...patch.animation }) : existing.animation,
      updatedAt: Date.now(),
    };
    this.templates.set(id, updated);
    return updated;
  }

  duplicate(id: string): GraphicsTemplate {
    const existing = this.templates.get(id);
    if (!existing) throw new Error(`Template not found: ${id}`);
    return this.create({
      name: `${existing.name} (Copy)`,
      category: existing.category,
      description: existing.description,
      accentColor: existing.accentColor,
      primaryColor: existing.primaryColor,
      secondaryColor: existing.secondaryColor,
      fontFamily: existing.fontFamily,
      transform: { ...existing.transform, crop: { ...existing.transform.crop } },
      animation: { ...existing.animation },
    });
  }

  remove(id: string): boolean {
    const existing = this.templates.get(id);
    if (!existing) return false;
    if (existing.builtIn) {
      throw new Error('Built-in templates cannot be deleted.');
    }
    return this.templates.delete(id);
  }
}
