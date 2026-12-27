/**
 * Phase 7: SceneStateManager (Facade)
 *
 * Orchestrates all 9 Scene Management Engine modules cleanly on top of the
 * existing Phase 1 SceneManager, PreviewManager, ProgramManager, and Phase 6
 * GraphicsManager without replacing them.
 */

import type { PreviewManager } from '../PreviewManager.ts';
import type { ProgramManager } from '../ProgramManager.ts';
import type { GraphicsManager } from '../graphics/GraphicsManager.ts';
import { SceneCollectionManager } from './SceneCollectionManager.ts';
import { ScenePersistenceManager } from './ScenePersistenceManager.ts';
import { ScenePerformanceMonitor } from './ScenePerformanceMonitor.ts';
import { ScenePreviewManager, SceneProgramManager } from './SceneBusManagers.ts';
import { SceneTransitionManager } from './SceneTransitionManager.ts';
import type { SceneTransitionType, SceneWorkspaceSnapshot } from './types.ts';

export class SceneStateManager {
  readonly collections: SceneCollectionManager;
  readonly persistence: ScenePersistenceManager;
  readonly performance: ScenePerformanceMonitor;
  readonly preview: ScenePreviewManager;
  readonly program: SceneProgramManager;
  readonly transitions: SceneTransitionManager;

  constructor(options: {
    previewManager: PreviewManager;
    programManager: ProgramManager;
    graphicsManager?: GraphicsManager;
    storagePath?: string | null;
  }) {
    this.persistence = new ScenePersistenceManager(options.storagePath);
    const loaded = this.persistence.load();
    this.collections = new SceneCollectionManager(
      loaded
        ? { collections: loaded.collections, activeCollectionId: loaded.activeCollectionId }
        : undefined
    );
    this.performance = new ScenePerformanceMonitor();
    this.preview = new ScenePreviewManager(options.previewManager);
    this.program = new SceneProgramManager(options.programManager);
    this.transitions = new SceneTransitionManager(options.graphicsManager);

    const active = this.collections.getActiveCollection();
    this.preview.selectScene(active.activePreviewSceneId ?? active.scenes[0]?.id ?? null);
    this.preview.setAutoTakeOnSelect(active.autoTakeOnSelect);
    this.transitions.setDefaults(active.defaultTransition, active.defaultTransitionDurationMs);
    if (active.activeProgramSceneId) {
      this.program.cutTo(active.activeProgramSceneId, 'restore');
    }
  }

  /**
   * Selects a scene into Preview. Does NOT put it on Program unless the user
   * explicitly enabled `autoTakeOnSelect`.
   */
  selectScene(sceneId: string): { previewSceneId: string | null; programSceneId: string | null; tookLive: boolean } {
    const scene = this.collections.getScene(sceneId);
    if (!scene) throw new Error(`Scene not found: ${sceneId}`);
    this.preview.selectScene(sceneId);
    const col = this.collections.getActiveCollection();
    col.activePreviewSceneId = sceneId;

    if (this.preview.isAutoTakeEnabled()) {
      this.takeToProgram(sceneId, col.defaultTransition, col.defaultTransitionDurationMs, 'manual');
      return {
        previewSceneId: this.preview.getSceneId(),
        programSceneId: this.program.getSceneId(),
        tookLive: true,
      };
    }

    return {
      previewSceneId: this.preview.getSceneId(),
      programSceneId: this.program.getSceneId(),
      tookLive: false,
    };
  }

  takeToProgram(
    targetSceneId?: string | null,
    type?: SceneTransitionType,
    durationMs?: number,
    reason: string = 'manual'
  ): { previewSceneId: string | null; programSceneId: string | null; effectiveTransition: SceneTransitionType; fallbackNotice: string | null } {
    const t0 = performance.now();
    const resolvedTarget = targetSceneId ?? this.preview.getSceneId();
    if (!resolvedTarget) {
      throw new Error('No Preview scene selected to take to Program.');
    }
    const targetScene = this.collections.getScene(resolvedTarget);
    if (!targetScene) throw new Error(`Scene not found: ${resolvedTarget}`);

    const previousProgramId = this.program.getSceneId();
    const useType = type ?? targetScene.transitionOverride?.type ?? this.transitions.getDefaults().type;
    const useDur = durationMs ?? targetScene.transitionOverride?.durationMs ?? this.transitions.getDefaults().durationMs;

    const tr = this.transitions.execute({
      type: useType,
      durationMs: useDur,
      fromSceneId: previousProgramId,
      toSceneId: resolvedTarget,
    });

    if (tr.effectiveKind === 'cut') {
      this.program.cutTo(resolvedTarget, reason);
    } else {
      this.program.transitionTo(resolvedTarget, tr.effectiveKind, tr.durationMs, reason);
    }

    const col = this.collections.getActiveCollection();
    col.activeProgramSceneId = resolvedTarget;
    col.updatedAt = Date.now();
    this.performance.recordSwitch(performance.now() - t0);

    return {
      previewSceneId: this.preview.getSceneId(),
      programSceneId: resolvedTarget,
      effectiveTransition: tr.effectiveKind,
      fallbackNotice: tr.fallbackNotice,
    };
  }

  getSnapshot(): SceneWorkspaceSnapshot {
    const col = this.collections.getActiveCollection();
    const scenes = this.collections.listScenes();
    const totalBindings = scenes.reduce((sum, s) => sum + s.sources.length, 0);
    return {
      activeCollectionId: col.id,
      collections: this.collections.listCollections().map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        sceneCount: c.scenes.length,
        updatedAt: c.updatedAt,
      })),
      scenes,
      groups: [...col.groups],
      previewSceneId: this.preview.getSceneId(),
      programSceneId: this.program.getSceneId(),
      defaultTransition: this.transitions.getDefaults().type,
      defaultTransitionDurationMs: this.transitions.getDefaults().durationMs,
      autoTakeOnSelect: this.preview.isAutoTakeEnabled(),
      performance: this.performance.getMetrics(scenes.length, totalBindings),
      updatedAt: Date.now(),
    };
  }
}
