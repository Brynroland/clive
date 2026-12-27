import type {
  BroadcastScene,
  CanvasConfig,
  ComposedFramePlan,
  ResolvedLayerRect,
  SceneLayer,
  TransitionMode,
} from './types.ts';

export const DEFAULT_CANVAS_CONFIG: CanvasConfig = {
  canvasWidth: 1920,
  canvasHeight: 1080,
  outputWidth: 1920,
  outputHeight: 1080,
  fps: 30,
  pixelFormat: 'yuv420p',
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Central single compositor responsible for computing layer geometry,
 * aspect-ratio fitting, cropping, z-order layering, transparency, and
 * transition blending for the entire broadcast canvas (1920x1080@30 default).
 */
export class VideoCompositor {
  private config: CanvasConfig;
  private sequence = 0;
  private backgroundColor = '#050608';

  constructor(config: Partial<CanvasConfig> = {}) {
    this.config = { ...DEFAULT_CANVAS_CONFIG, ...config };
  }

  getConfig(): CanvasConfig {
    return { ...this.config };
  }

  updateConfig(partial: Partial<CanvasConfig>): CanvasConfig {
    this.config = {
      canvasWidth: Math.max(320, Math.round(partial.canvasWidth ?? this.config.canvasWidth)),
      canvasHeight: Math.max(180, Math.round(partial.canvasHeight ?? this.config.canvasHeight)),
      outputWidth: Math.max(320, Math.round(partial.outputWidth ?? this.config.outputWidth)),
      outputHeight: Math.max(180, Math.round(partial.outputHeight ?? this.config.outputHeight)),
      fps: partial.fps === 60 ? 60 : partial.fps === 30 ? 30 : this.config.fps,
      pixelFormat: partial.pixelFormat ?? this.config.pixelFormat,
    };
    return this.getConfig();
  }

  setBackgroundColor(color: string): void {
    if (/^#[0-9a-f]{6}$/i.test(color.trim())) {
      this.backgroundColor = color.trim();
    }
  }

  resolveLayerRect(
    layer: SceneLayer,
    sourceWidth: number,
    sourceHeight: number,
    opacityMultiplier = 1
  ): ResolvedLayerRect {
    const safeSrcW = Math.max(1, sourceWidth);
    const safeSrcH = Math.max(1, sourceHeight);

    const cropLeft = clamp01(layer.crop.left);
    const cropRight = clamp01(layer.crop.right);
    const cropTop = clamp01(layer.crop.top);
    const cropBottom = clamp01(layer.crop.bottom);

    const effSrcX = safeSrcW * cropLeft;
    const effSrcY = safeSrcH * cropTop;
    const effSrcW = Math.max(1, safeSrcW * Math.max(0.05, 1 - cropLeft - cropRight));
    const effSrcH = Math.max(1, safeSrcH * Math.max(0.05, 1 - cropTop - cropBottom));

    const boxX = layer.x * this.config.outputWidth;
    const boxY = layer.y * this.config.outputHeight;
    const boxW = Math.max(1, layer.width * this.config.outputWidth);
    const boxH = Math.max(1, layer.height * this.config.outputHeight);

    let srcX = effSrcX;
    let srcY = effSrcY;
    let srcWidth = effSrcW;
    let srcHeight = effSrcH;
    let dstX = boxX;
    let dstY = boxY;
    let dstWidth = boxW;
    let dstHeight = boxH;

    const srcAspect = effSrcW / effSrcH;
    const dstAspect = boxW / boxH;

    if (layer.fitMode === 'cover') {
      if (srcAspect > dstAspect) {
        srcWidth = effSrcH * dstAspect;
        srcX = effSrcX + (effSrcW - srcWidth) / 2;
      } else if (srcAspect < dstAspect) {
        srcHeight = effSrcW / dstAspect;
        srcY = effSrcY + (effSrcH - srcHeight) / 2;
      }
    } else if (layer.fitMode === 'contain') {
      if (srcAspect > dstAspect) {
        dstHeight = boxW / srcAspect;
        dstY = boxY + (boxH - dstHeight) / 2;
      } else if (srcAspect < dstAspect) {
        dstWidth = boxH * srcAspect;
        dstX = boxX + (boxW - dstWidth) / 2;
      }
    }

    return {
      layerId: layer.id,
      sourceId: layer.sourceId,
      zIndex: layer.zIndex,
      opacity: clamp01(layer.opacity * opacityMultiplier),
      srcX: Math.round(srcX),
      srcY: Math.round(srcY),
      srcWidth: Math.round(srcWidth),
      srcHeight: Math.round(srcHeight),
      dstX: Math.round(dstX),
      dstY: Math.round(dstY),
      dstWidth: Math.round(dstWidth),
      dstHeight: Math.round(dstHeight),
    };
  }

  composeFrame(params: {
    programScene: BroadcastScene | null;
    incomingScene?: BroadcastScene | null;
    transitionType?: TransitionMode;
    transitionProgress?: number;
    sourceDimensions?: Map<string, { width: number; height: number }>;
    timestampMs?: number;
  }): ComposedFramePlan {
    const timestampMs = params.timestampMs ?? Date.now();
    const progress = clamp01(params.transitionProgress ?? 0);
    const transitionType: TransitionMode = params.transitionType ?? 'cut';
    const isBlending =
      transitionType === 'fade' &&
      Boolean(params.incomingScene) &&
      progress > 0 &&
      progress < 1;

    const getDim = (sourceId: string) =>
      params.sourceDimensions?.get(sourceId) ?? {
        width: this.config.canvasWidth,
        height: this.config.canvasHeight,
      };

    const resolveSceneLayers = (
      scene: BroadcastScene | null | undefined,
      opacityMultiplier: number
    ): ResolvedLayerRect[] => {
      if (!scene) return [];
      return [...scene.layers]
        .filter((layer) => layer.visible && layer.opacity > 0)
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((layer) => {
          const dim = getDim(layer.sourceId);
          return this.resolveLayerRect(layer, dim.width, dim.height, opacityMultiplier);
        });
    };

    const layers: ResolvedLayerRect[] = [];
    if (isBlending) {
      layers.push(...resolveSceneLayers(params.programScene, 1 - progress));
      layers.push(...resolveSceneLayers(params.incomingScene, progress));
    } else {
      layers.push(...resolveSceneLayers(params.programScene, 1));
    }

    return {
      sequence: ++this.sequence,
      timestampMs,
      canvasWidth: this.config.canvasWidth,
      canvasHeight: this.config.canvasHeight,
      outputWidth: this.config.outputWidth,
      outputHeight: this.config.outputHeight,
      pixelFormat: this.config.pixelFormat,
      backgroundColor: this.backgroundColor,
      layers,
      transitionBlend: {
        active: isBlending,
        type: transitionType,
        progress: isBlending ? progress : 0,
        fromSceneId: params.programScene?.id ?? null,
        toSceneId: isBlending ? params.incomingScene?.id ?? null : null,
      },
    };
  }
}
