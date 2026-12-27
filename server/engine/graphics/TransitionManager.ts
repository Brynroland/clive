/**
 * Phase 6: TransitionManager
 *
 * Manages Cut, Fade, Dissolve, Wipe, and Stinger transitions independently of
 * capture, recording, and streaming pipelines. Validates stinger alpha
 * compatibility and automatically falls back to Fade with a clear notice if
 * a stinger video lacks an alpha channel.
 */

import type { GraphicsAsset, TransitionKind, TransitionState, WipeDirection } from './types.ts';

export class TransitionManager {
  private state: TransitionState;

  constructor() {
    this.state = {
      selectedKind: 'fade',
      durationMs: 450,
      wipeDirection: 'left',
      stinger: {
        assetId: null,
        filePath: null,
        transitionPointMs: 250,
        durationMs: 800,
        audioMix: false,
        hasAlpha: false,
        compatible: false,
        warning: null,
      },
      active: false,
      activeKind: 'fade',
      progress: 0,
      startedAt: null,
      fromSceneId: null,
      toSceneId: null,
      fallbackNotice: null,
    };
  }

  getState(nowMs: number = Date.now()): TransitionState {
    this.tick(nowMs);
    return {
      ...this.state,
      stinger: { ...this.state.stinger },
    };
  }

  select(params: {
    kind?: TransitionKind;
    durationMs?: number;
    wipeDirection?: WipeDirection;
  }): TransitionState {
    if (params.kind) {
      this.state.selectedKind = params.kind;
    }
    if (params.durationMs !== undefined) {
      this.state.durationMs = Math.max(50, Math.min(5000, Math.round(Number(params.durationMs) || 450)));
    }
    if (params.wipeDirection) {
      this.state.wipeDirection = params.wipeDirection;
    }
    return this.getState();
  }

  /**
   * Configures a stinger video asset and verifies alpha-channel compatibility.
   */
  configureStinger(asset: GraphicsAsset | null, transitionPointMs: number = 250, audioMix: boolean = false): TransitionState {
    if (!asset) {
      this.state.stinger = {
        assetId: null,
        filePath: null,
        transitionPointMs: 250,
        durationMs: 800,
        audioMix: false,
        hasAlpha: false,
        compatible: false,
        warning: 'No stinger asset configured.',
      };
      return this.getState();
    }

    const compatible = asset.hasAlpha;
    const warning = compatible
      ? null
      : `Stinger "${asset.name}" (${asset.pixelFormat || 'unknown'}) lacks an alpha channel. Transitions will fall back to Fade.`;

    this.state.stinger = {
      assetId: asset.id,
      filePath: asset.filePath,
      transitionPointMs: Math.max(50, Math.min(10_000, Math.round(transitionPointMs))),
      durationMs: Math.max(150, Math.min(15_000, Math.round(Math.max(transitionPointMs * 2, this.state.durationMs)))),
      audioMix: Boolean(audioMix),
      hasAlpha: asset.hasAlpha,
      compatible,
      warning,
    };
    return this.getState();
  }

  start(params: {
    kind?: TransitionKind;
    durationMs?: number;
    fromSceneId?: string | null;
    toSceneId?: string | null;
    nowMs?: number;
  }): TransitionState {
    const now = params.nowMs ?? Date.now();
    const requestedKind = params.kind || this.state.selectedKind;
    let effectiveKind: TransitionKind = requestedKind;
    let fallbackNotice: string | null = null;

    if (requestedKind === 'stinger' && !this.state.stinger.compatible) {
      effectiveKind = 'fade';
      fallbackNotice =
        this.state.stinger.warning ||
        'Stinger asset missing or incompatible (no alpha channel) — automatically fell back to Fade.';
    }

    this.state.fromSceneId = params.fromSceneId ?? null;
    this.state.toSceneId = params.toSceneId ?? null;
    this.state.activeKind = effectiveKind;
    this.state.fallbackNotice = fallbackNotice;

    if (effectiveKind === 'cut') {
      this.state.active = false;
      this.state.progress = 1;
      this.state.startedAt = now;
      return this.getState(now);
    }

    if (params.durationMs !== undefined) {
      this.state.durationMs = Math.max(50, Math.min(5000, Math.round(Number(params.durationMs) || 450)));
    }
    this.state.active = true;
    this.state.progress = 0;
    this.state.startedAt = now;
    return this.getState(now);
  }

  tick(nowMs: number = Date.now()): TransitionState {
    if (!this.state.active || this.state.startedAt === null) {
      return this.state;
    }
    const effectiveDur =
      this.state.activeKind === 'stinger' ? this.state.stinger.durationMs : this.state.durationMs;
    const elapsed = Math.max(0, nowMs - this.state.startedAt);
    const raw = effectiveDur > 0 ? Math.min(1, elapsed / effectiveDur) : 1;
    // Smoothstep easing for broadcast fade/dissolve/wipe curves
    this.state.progress = Math.round(raw * raw * (3 - 2 * raw) * 1000) / 1000;
    if (raw >= 1) {
      this.state.active = false;
      this.state.progress = 1;
    }
    return this.state;
  }

  cancel(): TransitionState {
    this.state.active = false;
    this.state.progress = 0;
    this.state.startedAt = null;
    return this.getState();
  }

  /**
   * Maps supported transitions to FFmpeg 4.4.2 `xfade` transition names for
   * optional offline/headless transition clip generation.
   */
  toFfmpegXfadeName(kind: TransitionKind = this.state.selectedKind): string {
    switch (kind) {
      case 'dissolve':
        return 'dissolve';
      case 'wipe':
        if (this.state.wipeDirection === 'right') return 'wiperight';
        if (this.state.wipeDirection === 'up') return 'wipeup';
        if (this.state.wipeDirection === 'down') return 'wipedown';
        return 'wipeleft';
      case 'stinger':
      case 'fade':
      default:
        return 'fade';
    }
  }
}
