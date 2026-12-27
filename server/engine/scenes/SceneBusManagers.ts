/**
 * Phase 7: ScenePreviewManager & SceneProgramManager
 *
 * Thin broadcast-safe wrappers over the existing Phase 1 PreviewManager and
 * ProgramManager. Guarantees strict Preview/Program independence unless the
 * operator explicitly enables `autoTakeOnSelect`.
 */

import type { PreviewManager } from '../PreviewManager.ts';
import type { ProgramManager } from '../ProgramManager.ts';
import type { SceneTransitionType } from './types.ts';

export class ScenePreviewManager {
  private readonly inner: PreviewManager;
  private autoTakeOnSelect = false;

  constructor(inner: PreviewManager) {
    this.inner = inner;
  }

  getSceneId(): string | null {
    return this.inner.getActiveSceneId();
  }

  selectScene(sceneId: string | null): string | null {
    return this.inner.setActiveSceneId(sceneId);
  }

  isAutoTakeEnabled(): boolean {
    return this.autoTakeOnSelect;
  }

  setAutoTakeOnSelect(enabled: boolean): void {
    this.autoTakeOnSelect = Boolean(enabled);
  }
}

export class SceneProgramManager {
  private readonly inner: ProgramManager;
  private readonly history: Array<{ sceneId: string | null; at: number; reason: string }> = [];

  constructor(inner: ProgramManager) {
    this.inner = inner;
  }

  getSceneId(): string | null {
    return this.inner.getActiveSceneId();
  }

  cutTo(sceneId: string | null, reason: string = 'manual') {
    const res = this.inner.cutTo(sceneId);
    this.recordHistory(sceneId, reason);
    return res;
  }

  transitionTo(
    sceneId: string | null,
    type: SceneTransitionType,
    durationMs: number,
    reason: string = 'manual'
  ) {
    // Map Phase 7 extended transitions onto Phase 1 ProgramManager (fade/cut)
    const coreMode = type === 'cut' ? 'cut' : 'fade';
    const state = this.inner.startTransition(sceneId, coreMode, durationMs);
    this.recordHistory(sceneId, reason);
    return state;
  }

  getHistory(limit = 20) {
    return this.history.slice(-Math.max(1, limit)).reverse();
  }

  private recordHistory(sceneId: string | null, reason: string): void {
    this.history.push({ sceneId, at: Date.now(), reason });
    if (this.history.length > 100) this.history.shift();
  }
}
