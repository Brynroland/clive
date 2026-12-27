/**
 * Phase 7: SceneCollectionManager & SceneStateManager
 *
 * Manages full scene CRUD (create, rename, duplicate, delete, reorder, group),
 * independent per-scene source bindings (shared sources without duplicating
 * capture sessions), and validated scene collection import/export.
 */

import crypto from 'node:crypto';
import type { ManagedScene, SceneCollection, SceneSourceBinding, SceneTransitionType } from './types.ts';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function assertSafeJsonObject(obj: unknown): asserts obj is Record<string, unknown> {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('Scene collection payload must be a JSON object.');
  }
  const seen = new Set<object>();
  const walk = (value: unknown, depth: number) => {
    if (depth > 8 || !value || typeof value !== 'object') return;
    if (seen.has(value)) return;
    seen.add(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new Error(`Rejected forbidden key "${key}" in collection import.`);
      }
      walk((value as Record<string, unknown>)[key], depth + 1);
    }
  };
  walk(obj, 0);
}

function cloneScene(s: ManagedScene): ManagedScene {
  return {
    ...s,
    transitionOverride: s.transitionOverride ? { ...s.transitionOverride } : null,
    sources: s.sources.map((b) => ({ ...b })),
  };
}

function cloneCollection(c: SceneCollection): SceneCollection {
  return {
    ...c,
    groups: [...c.groups],
    scenes: c.scenes.map(cloneScene),
  };
}

export class SceneCollectionManager {
  private readonly collections = new Map<string, SceneCollection>();
  private activeCollectionId: string;

  constructor(initial?: { collections?: SceneCollection[]; activeCollectionId?: string | null }) {
    if (initial?.collections && initial.collections.length > 0) {
      for (const col of initial.collections) {
        this.collections.set(col.id, cloneCollection(col));
      }
      this.activeCollectionId =
        initial.activeCollectionId && this.collections.has(initial.activeCollectionId)
          ? initial.activeCollectionId
          : initial.collections[0].id;
    } else {
      const def = this.buildDefaultCollection();
      this.collections.set(def.id, def);
      this.activeCollectionId = def.id;
    }
  }

  private buildDefaultCollection(): SceneCollection {
    const now = Date.now();
    const scenes: ManagedScene[] = [
      {
        id: 'scn_wide',
        name: 'Wide Sanctuary',
        group: 'Main Cameras',
        order: 0,
        hotkey: 'F1',
        cameraRole: 'wide',
        thumbnailDataUrl: null,
        transitionOverride: null,
        sources: [
          {
            id: 'bnd_wide_cam',
            sourceId: 'cam-wide',
            label: 'Camera 1 (Wide)',
            visible: true,
            muted: false,
            locked: false,
            zIndex: 0,
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            opacity: 1,
            fitMode: 'cover',
          },
        ],
        notes: 'Safe default fallback wide shot.',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'scn_cam1',
        name: 'Camera 1 — Presenter',
        group: 'Main Cameras',
        order: 1,
        hotkey: 'F2',
        cameraRole: 'cam1',
        thumbnailDataUrl: null,
        transitionOverride: null,
        sources: [
          {
            id: 'bnd_cam1_main',
            sourceId: 'cam-1',
            label: 'Camera 1 (Presenter)',
            visible: true,
            muted: false,
            locked: false,
            zIndex: 0,
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            opacity: 1,
            fitMode: 'cover',
          },
        ],
        notes: 'Primary speaker camera.',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'scn_cam2',
        name: 'Camera 2 — Guest',
        group: 'Main Cameras',
        order: 2,
        hotkey: 'F3',
        cameraRole: 'cam2',
        thumbnailDataUrl: null,
        transitionOverride: null,
        sources: [
          {
            id: 'bnd_cam2_main',
            sourceId: 'cam-2',
            label: 'Camera 2 (Guest)',
            visible: true,
            muted: false,
            locked: false,
            zIndex: 0,
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            opacity: 1,
            fitMode: 'cover',
          },
        ],
        notes: 'Secondary guest angle.',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'scn_closeup',
        name: 'Close-Up',
        group: 'Main Cameras',
        order: 3,
        hotkey: 'F4',
        cameraRole: 'closeup',
        thumbnailDataUrl: null,
        transitionOverride: null,
        sources: [
          {
            id: 'bnd_close_cam',
            sourceId: 'cam-1',
            label: 'Camera 1 (Close-Up Crop)',
            visible: true,
            muted: false,
            locked: false,
            zIndex: 0,
            x: -0.1,
            y: -0.08,
            width: 1.2,
            height: 1.2,
            opacity: 1,
            fitMode: 'cover',
          },
        ],
        notes: 'Reuses cam-1 without opening a duplicate capture session.',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'scn_standby',
        name: 'Standby / Opening',
        group: 'Broadcast States',
        order: 4,
        hotkey: 'F5',
        cameraRole: 'custom',
        thumbnailDataUrl: null,
        transitionOverride: { type: 'fade', durationMs: 650 },
        sources: [],
        notes: 'Opening & closing slate scene.',
        createdAt: now,
        updatedAt: now,
      },
    ];
    return {
      id: 'col_default',
      name: 'Default Broadcast Collection',
      description: 'Multi-camera live production workspace.',
      schemaVersion: 1,
      scenes,
      groups: ['Main Cameras', 'Broadcast States'],
      activePreviewSceneId: scenes[1].id,
      activeProgramSceneId: scenes[0].id,
      defaultTransition: 'fade',
      defaultTransitionDurationMs: 450,
      autoTakeOnSelect: false,
      createdAt: now,
      updatedAt: now,
    };
  }

  getActiveCollection(): SceneCollection {
    return this.collections.get(this.activeCollectionId)!;
  }

  getActiveCollectionId(): string {
    return this.activeCollectionId;
  }

  listCollections(): SceneCollection[] {
    return Array.from(this.collections.values()).map(cloneCollection);
  }

  createCollection(name: string, description = ''): SceneCollection {
    const now = Date.now();
    const id = `col_${crypto.randomBytes(5).toString('hex')}`;
    const col: SceneCollection = {
      id,
      name: name.trim().slice(0, 80) || 'New Collection',
      description: description.trim().slice(0, 240),
      schemaVersion: 1,
      scenes: [],
      groups: ['Default'],
      activePreviewSceneId: null,
      activeProgramSceneId: null,
      defaultTransition: 'fade',
      defaultTransitionDurationMs: 450,
      autoTakeOnSelect: false,
      createdAt: now,
      updatedAt: now,
    };
    this.collections.set(id, col);
    return cloneCollection(col);
  }

  switchCollection(id: string): SceneCollection {
    if (!this.collections.has(id)) throw new Error(`Scene collection not found: ${id}`);
    this.activeCollectionId = id;
    return cloneCollection(this.collections.get(id)!);
  }

  deleteCollection(id: string): boolean {
    if (this.collections.size <= 1) {
      throw new Error('Cannot delete the only remaining scene collection.');
    }
    if (id === this.activeCollectionId) {
      const next = Array.from(this.collections.keys()).find((k) => k !== id)!;
      this.activeCollectionId = next;
    }
    return this.collections.delete(id);
  }

  exportCollection(id?: string): SceneCollection {
    const target = id ? this.collections.get(id) : this.getActiveCollection();
    if (!target) throw new Error(`Scene collection not found: ${id}`);
    return cloneCollection(target);
  }

  importCollection(raw: unknown): SceneCollection {
    assertSafeJsonObject(raw);
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 80) : '';
    if (!name) throw new Error('Imported collection must have a valid name.');
    const scenesInput = Array.isArray(raw.scenes) ? raw.scenes : [];
    if (scenesInput.length > 200) throw new Error('Imported collection exceeds maximum of 200 scenes.');

    const now = Date.now();
    const validRoles = new Set(['cam1', 'cam2', 'cam3', 'cam4', 'wide', 'closeup', 'custom']);
    const validTr = new Set<SceneTransitionType>(['cut', 'fade', 'dissolve', 'wipe', 'stinger']);

    const scenes: ManagedScene[] = scenesInput.map((item, idx) => {
      assertSafeJsonObject(item);
      const sourcesRaw = Array.isArray(item.sources) ? item.sources : [];
      const sources: SceneSourceBinding[] = sourcesRaw.slice(0, 64).map((b) => {
        assertSafeJsonObject(b);
        return {
          id: typeof b.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(b.id)
            ? b.id
            : `bnd_${crypto.randomBytes(4).toString('hex')}`,
          sourceId: typeof b.sourceId === 'string' ? b.sourceId.slice(0, 80) : 'unknown',
          label: typeof b.label === 'string' ? b.label.slice(0, 80) : 'Source',
          visible: b.visible !== false,
          muted: Boolean(b.muted),
          locked: Boolean(b.locked),
          zIndex: Number.isFinite(Number(b.zIndex)) ? Number(b.zIndex) : 0,
          x: Number.isFinite(Number(b.x)) ? Number(b.x) : 0,
          y: Number.isFinite(Number(b.y)) ? Number(b.y) : 0,
          width: Number.isFinite(Number(b.width)) ? Math.max(0.02, Math.min(4, Number(b.width))) : 1,
          height: Number.isFinite(Number(b.height)) ? Math.max(0.02, Math.min(4, Number(b.height))) : 1,
          opacity: Number.isFinite(Number(b.opacity)) ? Math.max(0, Math.min(1, Number(b.opacity))) : 1,
          fitMode: b.fitMode === 'contain' || b.fitMode === 'stretch' ? b.fitMode : 'cover',
        };
      });

      const rawId = typeof item.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(item.id)
        ? item.id
        : `scn_${crypto.randomBytes(5).toString('hex')}`;
      return {
        id: rawId,
        name: typeof item.name === 'string' ? item.name.trim().slice(0, 80) || `Scene ${idx + 1}` : `Scene ${idx + 1}`,
        group: typeof item.group === 'string' ? item.group.trim().slice(0, 48) || 'Default' : 'Default',
        order: idx,
        hotkey: typeof item.hotkey === 'string' ? item.hotkey.slice(0, 24) : null,
        cameraRole: typeof item.cameraRole === 'string' && validRoles.has(item.cameraRole)
          ? (item.cameraRole as ManagedScene['cameraRole'])
          : 'custom',
        thumbnailDataUrl: null,
        transitionOverride: null,
        sources,
        notes: typeof item.notes === 'string' ? item.notes.slice(0, 240) : '',
        createdAt: now,
        updatedAt: now,
      };
    });

    const groups = Array.from(new Set(scenes.map((s) => s.group)));
    if (groups.length === 0) groups.push('Default');
    const id = `col_${crypto.randomBytes(5).toString('hex')}`;
    const imported: SceneCollection = {
      id,
      name,
      description: typeof raw.description === 'string' ? raw.description.slice(0, 240) : '',
      schemaVersion: 1,
      scenes,
      groups,
      activePreviewSceneId: scenes[0]?.id ?? null,
      activeProgramSceneId: scenes[0]?.id ?? null,
      defaultTransition:
        typeof raw.defaultTransition === 'string' && validTr.has(raw.defaultTransition as SceneTransitionType)
          ? (raw.defaultTransition as SceneTransitionType)
          : 'fade',
      defaultTransitionDurationMs: Number.isFinite(Number(raw.defaultTransitionDurationMs))
        ? Math.max(50, Math.min(5000, Math.round(Number(raw.defaultTransitionDurationMs))))
        : 450,
      autoTakeOnSelect: Boolean(raw.autoTakeOnSelect),
      createdAt: now,
      updatedAt: now,
    };
    this.collections.set(id, imported);
    this.activeCollectionId = id;
    return cloneCollection(imported);
  }

  // ---- Scene CRUD on active collection ----
  listScenes(): ManagedScene[] {
    return [...this.getActiveCollection().scenes].sort((a, b) => a.order - b.order).map(cloneScene);
  }

  getScene(id: string): ManagedScene | undefined {
    const found = this.getActiveCollection().scenes.find((s) => s.id === id);
    return found ? cloneScene(found) : undefined;
  }

  createScene(input: {
    name: string;
    group?: string;
    cameraRole?: ManagedScene['cameraRole'];
    hotkey?: string | null;
    notes?: string;
    sources?: SceneSourceBinding[];
  }): ManagedScene {
    const col = this.getActiveCollection();
    const now = Date.now();
    const group = (input.group || 'Main Cameras').trim().slice(0, 48) || 'Default';
    if (!col.groups.includes(group)) col.groups.push(group);

    const scene: ManagedScene = {
      id: `scn_${crypto.randomBytes(5).toString('hex')}`,
      name: (input.name || 'Untitled Scene').trim().slice(0, 80),
      group,
      order: col.scenes.length,
      hotkey: input.hotkey ?? null,
      cameraRole: input.cameraRole || 'custom',
      thumbnailDataUrl: null,
      transitionOverride: null,
      sources: Array.isArray(input.sources) ? input.sources.map((b) => ({ ...b })) : [],
      notes: (input.notes || '').slice(0, 240),
      createdAt: now,
      updatedAt: now,
    };
    col.scenes.push(scene);
    col.updatedAt = now;
    return cloneScene(scene);
  }

  updateScene(id: string, patch: Partial<Omit<ManagedScene, 'id' | 'createdAt'>>): ManagedScene {
    const col = this.getActiveCollection();
    const target = col.scenes.find((s) => s.id === id);
    if (!target) throw new Error(`Scene not found: ${id}`);
    if (patch.name !== undefined) target.name = patch.name.trim().slice(0, 80) || target.name;
    if (patch.group !== undefined) {
      const grp = patch.group.trim().slice(0, 48) || 'Default';
      target.group = grp;
      if (!col.groups.includes(grp)) col.groups.push(grp);
    }
    if (patch.hotkey !== undefined) target.hotkey = patch.hotkey || null;
    if (patch.cameraRole !== undefined) target.cameraRole = patch.cameraRole;
    if (patch.thumbnailDataUrl !== undefined) target.thumbnailDataUrl = patch.thumbnailDataUrl;
    if (patch.transitionOverride !== undefined) target.transitionOverride = patch.transitionOverride;
    if (patch.notes !== undefined) target.notes = patch.notes.slice(0, 240);
    if (Array.isArray(patch.sources)) target.sources = patch.sources.map((b) => ({ ...b }));
    target.updatedAt = Date.now();
    col.updatedAt = target.updatedAt;
    return cloneScene(target);
  }

  duplicateScene(id: string): ManagedScene {
    const existing = this.getScene(id);
    if (!existing) throw new Error(`Scene not found: ${id}`);
    return this.createScene({
      name: `${existing.name} (Copy)`,
      group: existing.group,
      cameraRole: existing.cameraRole,
      hotkey: null,
      notes: existing.notes,
      sources: existing.sources.map((b) => ({ ...b, id: `bnd_${crypto.randomBytes(4).toString('hex')}` })),
    });
  }

  deleteScene(id: string): boolean {
    const col = this.getActiveCollection();
    const before = col.scenes.length;
    col.scenes = col.scenes.filter((s) => s.id !== id);
    col.scenes.forEach((s, idx) => {
      s.order = idx;
    });
    if (col.activePreviewSceneId === id) col.activePreviewSceneId = col.scenes[0]?.id ?? null;
    if (col.activeProgramSceneId === id) col.activeProgramSceneId = col.scenes[0]?.id ?? null;
    col.updatedAt = Date.now();
    return col.scenes.length !== before;
  }

  reorderScenes(orderedIds: string[]): ManagedScene[] {
    const col = this.getActiveCollection();
    const byId = new Map(col.scenes.map((s) => [s.id, s]));
    const next: ManagedScene[] = [];
    for (const id of orderedIds) {
      const found = byId.get(id);
      if (found) {
        next.push(found);
        byId.delete(id);
      }
    }
    for (const rest of byId.values()) next.push(rest);
    next.forEach((s, i) => {
      s.order = i;
    });
    col.scenes = next;
    col.updatedAt = Date.now();
    return this.listScenes();
  }

  toggleSourceVisibility(sceneId: string, bindingId: string, visible: boolean): ManagedScene {
    const col = this.getActiveCollection();
    const scene = col.scenes.find((s) => s.id === sceneId);
    if (!scene) throw new Error(`Scene not found: ${sceneId}`);
    const binding = scene.sources.find((b) => b.id === bindingId);
    if (!binding) throw new Error(`Source binding not found: ${bindingId}`);
    binding.visible = Boolean(visible);
    scene.updatedAt = Date.now();
    col.updatedAt = scene.updatedAt;
    return cloneScene(scene);
  }
}
