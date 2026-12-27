/**
 * Phase 7: SceneTransitionManager
 *
 * Coordinates global & per-scene transition selection (`cut`, `fade`, `dissolve`,
 * `wipe`, `stinger`) with existing Phase 6 GraphicsManager.transitions and
 * Phase 1 ProgramManager.
 */

import type { GraphicsManager } from '../graphics/GraphicsManager.ts';
import type { SceneTransitionType } from './types.ts';

export class SceneTransitionManager {
  private defaultType: SceneTransitionType = 'fade';
  private defaultDurationMs = 450;
  private readonly graphics?: GraphicsManager;

  constructor(graphics?: GraphicsManager) {
    this.graphics = graphics;
  }

  getDefaults(): { type: SceneTransitionType; durationMs: number } {
    return { type: this.defaultType, durationMs: this.defaultDurationMs };
  }

  setDefaults(type?: SceneTransitionType, durationMs?: number): { type: SceneTransitionType; durationMs: number } {
    if (type && ['cut', 'fade', 'dissolve', 'wipe', 'stinger'].includes(type)) {
      this.defaultType = type;
    }
    if (typeof durationMs === 'number' && Number.isFinite(durationMs)) {
      this.defaultDurationMs = Math.max(50, Math.min(5000, Math.round(durationMs)));
    }
    this.graphics?.transitions.select({
      kind: this.defaultType,
      durationMs: this.defaultDurationMs,
    });
    return this.getDefaults();
  }

  execute(params: {
    type?: SceneTransitionType;
    durationMs?: number;
    fromSceneId?: string | null;
    toSceneId?: string | null;
  }) {
    const kind = params.type ?? this.defaultType;
    const durationMs = params.durationMs ?? this.defaultDurationMs;
    if (!this.graphics) {
      return { effectiveKind: kind, durationMs, fallbackNotice: null };
    }
    const state = this.graphics.transitions.start({
      kind,
      durationMs,
      fromSceneId: params.fromSceneId,
      toSceneId: params.toSceneId,
    });
    return {
      effectiveKind: state.activeKind,
      durationMs,
      fallbackNotice: state.fallbackNotice,
    };
  }
}
