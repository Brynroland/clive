import type { ProductionTransitionState, TransitionMode } from './types.ts';

/**
 * Independent Program state managing the live on-air scene and
 * non-disruptive CUT / FADE transitions (never restarts capture or encoding).
 */
export class ProgramManager {
  private activeSceneId: string | null;
  private transition: ProductionTransitionState = {
    active: false,
    type: 'cut',
    durationMs: 600,
    startedAtMs: 0,
    progress: 0,
    fromSceneId: null,
    toSceneId: null,
  };
  private transitionTimer: ReturnType<typeof setTimeout> | null = null;
  private onCompleteCallback: ((finalSceneId: string | null, previousSceneId: string | null) => void) | null = null;

  constructor(initialSceneId: string | null = null) {
    this.activeSceneId = initialSceneId;
  }

  getActiveSceneId(): string | null {
    return this.activeSceneId;
  }

  getTransitionState(nowMs = Date.now()): ProductionTransitionState {
    if (!this.transition.active) {
      return { ...this.transition };
    }
    const elapsed = Math.max(0, nowMs - this.transition.startedAtMs);
    const linear = Math.min(1, elapsed / Math.max(1, this.transition.durationMs));
    const eased = linear < 0.5 ? 2 * linear * linear : 1 - Math.pow(-2 * linear + 2, 2) / 2;
    return {
      ...this.transition,
      progress: Math.round(eased * 1000) / 1000,
    };
  }

  onTransitionComplete(
    cb: (finalSceneId: string | null, previousSceneId: string | null) => void
  ): void {
    this.onCompleteCallback = cb;
  }

  cutTo(targetSceneId: string | null): { previousSceneId: string | null; activeSceneId: string | null } {
    this.clearTimer();
    const previousSceneId = this.activeSceneId;
    this.activeSceneId = targetSceneId;
    this.transition = {
      active: false,
      type: 'cut',
      durationMs: 0,
      startedAtMs: Date.now(),
      progress: 1,
      fromSceneId: previousSceneId,
      toSceneId: targetSceneId,
    };
    this.onCompleteCallback?.(targetSceneId, previousSceneId);
    return { previousSceneId, activeSceneId: targetSceneId };
  }

  startTransition(
    targetSceneId: string | null,
    type: TransitionMode,
    durationMs: number
  ): ProductionTransitionState {
    const safeDuration = Math.max(50, Math.min(10_000, Math.round(durationMs)));
    if (type === 'cut' || targetSceneId === this.activeSceneId) {
      this.cutTo(targetSceneId);
      return this.getTransitionState();
    }

    this.clearTimer();
    const fromSceneId = this.activeSceneId;
    const now = Date.now();
    this.transition = {
      active: true,
      type,
      durationMs: safeDuration,
      startedAtMs: now,
      progress: 0,
      fromSceneId,
      toSceneId: targetSceneId,
    };

    this.transitionTimer = setTimeout(() => {
      this.finishTransition();
    }, safeDuration);
    if (typeof this.transitionTimer.unref === 'function') {
      this.transitionTimer.unref();
    }

    return this.getTransitionState(now);
  }

  finishTransition(): void {
    this.clearTimer();
    if (!this.transition.active) return;
    const previousSceneId = this.transition.fromSceneId;
    const finalSceneId = this.transition.toSceneId;
    this.activeSceneId = finalSceneId;
    this.transition = {
      ...this.transition,
      active: false,
      progress: 1,
    };
    this.onCompleteCallback?.(finalSceneId, previousSceneId);
  }

  dispose(): void {
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.transitionTimer) {
      clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
  }
}
