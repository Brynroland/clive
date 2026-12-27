import crypto from 'node:crypto';
import type { BroadcastScene, SceneLayer } from './types.ts';

function cloneLayer(layer: SceneLayer): SceneLayer {
  return {
    ...layer,
    crop: { ...layer.crop },
  };
}

function cloneScene(scene: BroadcastScene): BroadcastScene {
  return {
    ...scene,
    layers: scene.layers.map(cloneLayer),
  };
}

/**
 * Owns broadcast scenes and their ordered layers (position, scale, crop, opacity, visibility).
 */
export class SceneManager {
  private readonly scenes = new Map<string, BroadcastScene>();

  constructor(initialScenes: BroadcastScene[] = []) {
    for (const scene of initialScenes) {
      this.scenes.set(scene.id, cloneScene(scene));
    }
  }

  createScene(name: string, id?: string): BroadcastScene {
    const cleanName = name.trim() || 'Untitled Scene';
    const sceneId = id?.trim() || `scene-${crypto.randomUUID().slice(0, 8)}`;
    const scene: BroadcastScene = {
      id: sceneId,
      name: cleanName,
      layers: [],
      updatedAt: new Date().toISOString(),
    };
    this.scenes.set(sceneId, scene);
    return cloneScene(scene);
  }

  getScene(sceneId: string): BroadcastScene | null {
    const scene = this.scenes.get(sceneId);
    return scene ? cloneScene(scene) : null;
  }

  listScenes(): BroadcastScene[] {
    return Array.from(this.scenes.values()).map(cloneScene);
  }

  deleteScene(sceneId: string): boolean {
    return this.scenes.delete(sceneId);
  }

  upsertLayer(
    sceneId: string,
    layer: Partial<SceneLayer> & { sourceId: string; label?: string }
  ): BroadcastScene {
    const scene = this.scenes.get(sceneId);
    if (!scene) {
      throw new Error(`Scene not found: ${sceneId}`);
    }
    const existingIdx = layer.id ? scene.layers.findIndex((item) => item.id === layer.id) : -1;
    const nextLayer: SceneLayer = {
      id: layer.id?.trim() || `layer-${crypto.randomUUID().slice(0, 8)}`,
      sourceId: layer.sourceId,
      label: layer.label?.trim() || layer.sourceId,
      visible: layer.visible ?? true,
      locked: layer.locked ?? false,
      zIndex: typeof layer.zIndex === 'number' ? layer.zIndex : scene.layers.length,
      x: typeof layer.x === 'number' ? layer.x : 0,
      y: typeof layer.y === 'number' ? layer.y : 0,
      width: typeof layer.width === 'number' ? layer.width : 1,
      height: typeof layer.height === 'number' ? layer.height : 1,
      fitMode: layer.fitMode ?? 'cover',
      opacity: typeof layer.opacity === 'number' ? Math.max(0, Math.min(1, layer.opacity)) : 1,
      crop: {
        top: layer.crop?.top ?? 0,
        right: layer.crop?.right ?? 0,
        bottom: layer.crop?.bottom ?? 0,
        left: layer.crop?.left ?? 0,
      },
    };
    if (existingIdx >= 0) {
      scene.layers[existingIdx] = nextLayer;
    } else {
      scene.layers.push(nextLayer);
    }
    scene.updatedAt = new Date().toISOString();
    return cloneScene(scene);
  }

  removeLayer(sceneId: string, layerId: string): BroadcastScene | null {
    const scene = this.scenes.get(sceneId);
    if (!scene) return null;
    scene.layers = scene.layers.filter((layer) => layer.id !== layerId);
    scene.updatedAt = new Date().toISOString();
    return cloneScene(scene);
  }
}
