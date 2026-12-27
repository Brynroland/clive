/**
 * Phase 6: GraphicsCompositor
 *
 * Composes alpha-preserving graphics layers independently for Preview and
 * Program buses on top of VideoCompositor output without mutating camera feeds.
 * Provides an FFmpeg filtergraph helper for real headless alpha-overlay compositing.
 */

import type {
  GraphicsBus,
  GraphicsCompositeFrame,
  RenderedLayerInstruction,
  TransitionState,
} from './types.ts';
import type { GraphicsPerformanceMonitor } from './GraphicsPerformanceMonitor.ts';

export class GraphicsCompositor {
  private readonly monitor: GraphicsPerformanceMonitor;
  private canvasWidth = 1920;
  private canvasHeight = 1080;

  constructor(monitor: GraphicsPerformanceMonitor) {
    this.monitor = monitor;
  }

  setCanvasSize(width: number, height: number): void {
    this.canvasWidth = Math.max(320, Math.min(3840, Math.round(width)));
    this.canvasHeight = Math.max(240, Math.min(2160, Math.round(height)));
  }

  getCanvasSize(): { width: number; height: number } {
    return { width: this.canvasWidth, height: this.canvasHeight };
  }

  compose(params: {
    bus: GraphicsBus;
    layers: RenderedLayerInstruction[];
    transition: TransitionState;
    nowMs: number;
  }): GraphicsCompositeFrame {
    const start = performance.now();
    const sorted = [...params.layers].sort((a, b) => a.zIndex - b.zIndex);
    const frame: GraphicsCompositeFrame = {
      bus: params.bus,
      timestampMs: params.nowMs,
      canvasWidth: this.canvasWidth,
      canvasHeight: this.canvasHeight,
      layers: sorted,
      transition: {
        active: params.bus === 'program' ? params.transition.active : false,
        kind: params.transition.active ? params.transition.activeKind : params.transition.selectedKind,
        progress: params.bus === 'program' ? params.transition.progress : 0,
        wipeDirection: params.transition.wipeDirection,
        fallbackNotice: params.transition.fallbackNotice,
      },
      alphaPreserved: true,
    };
    this.monitor.recordRender(performance.now() - start, sorted.length);
    return frame;
  }

  /**
   * Generates a real FFmpeg `filter_complex` string that composites an
   * alpha-channel overlay input (`[1:v]`) over the base Program input (`[0:v]`)
   * using normalized coordinates and optional chroma/luma filters.
   */
  buildFfmpegOverlayFilter(params: {
    x: number;
    y: number;
    opacity?: number;
    extraOverlayFilter?: string;
  }): string {
    const px = Math.round(Math.max(0, Math.min(1, params.x)) * this.canvasWidth);
    const py = Math.round(Math.max(0, Math.min(1, params.y)) * this.canvasHeight);
    const chain: string[] = ['format=rgba'];
    if (params.extraOverlayFilter && params.extraOverlayFilter !== 'null') {
      chain.push(params.extraOverlayFilter);
    }
    if (params.opacity !== undefined && params.opacity < 0.999) {
      const a = Math.max(0, Math.min(1, params.opacity)).toFixed(3);
      chain.push(`colorchannelmixer=aa=${a}`);
    }
    return `[1:v]${chain.join(',')}[ov];[0:v][ov]overlay=x=${px}:y=${py}:format=auto`;
  }
}
