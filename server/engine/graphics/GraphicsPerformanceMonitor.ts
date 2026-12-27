/**
 * Phase 6: GraphicsPerformanceMonitor
 *
 * Lightweight zero-allocation-heavy monitor tracking frame render times,
 * active layer counts, dropped frames, cached asset bytes, and idle state.
 */

import type { GraphicsPerformanceMetrics } from './types.ts';

const SAMPLE_WINDOW = 60;
const FRAME_BUDGET_MS = 1000 / 30; // 33.33ms @ 30fps

export class GraphicsPerformanceMonitor {
  private readonly samples: number[] = [];
  private lastRenderTimeMs = 0;
  private maxRenderTimeMs = 0;
  private droppedFrames = 0;
  private totalFramesComposed = 0;
  private updatedAt = Date.now();

  recordRender(durationMs: number, activeLayerCount: number): void {
    const safe = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
    this.lastRenderTimeMs = Math.round(safe * 100) / 100;
    if (safe > this.maxRenderTimeMs) {
      this.maxRenderTimeMs = Math.round(safe * 100) / 100;
    }
    this.samples.push(safe);
    if (this.samples.length > SAMPLE_WINDOW) {
      this.samples.shift();
    }
    this.totalFramesComposed++;
    if (activeLayerCount > 0 && safe > FRAME_BUDGET_MS) {
      this.droppedFrames++;
    }
    this.updatedAt = Date.now();
  }

  getMetrics(counts: {
    activeSourceCount: number;
    previewLayerCount: number;
    programLayerCount: number;
    cachedAssetCount: number;
    browserSourceCount: number;
    cachedAssetBytes: number;
  }): GraphicsPerformanceMetrics {
    const avg =
      this.samples.length > 0
        ? Math.round((this.samples.reduce((a, b) => a + b, 0) / this.samples.length) * 100) / 100
        : 0;
    const idle = counts.previewLayerCount === 0 && counts.programLayerCount === 0;
    const estimatedMemoryBytes =
      counts.cachedAssetBytes +
      counts.activeSourceCount * 64 * 1024 +
      counts.browserSourceCount * 2 * 1024 * 1024;

    return {
      activeSourceCount: counts.activeSourceCount,
      previewLayerCount: counts.previewLayerCount,
      programLayerCount: counts.programLayerCount,
      cachedAssetCount: counts.cachedAssetCount,
      browserSourceCount: counts.browserSourceCount,
      lastRenderTimeMs: this.lastRenderTimeMs,
      avgRenderTimeMs: avg,
      maxRenderTimeMs: this.maxRenderTimeMs,
      droppedFrames: this.droppedFrames,
      totalFramesComposed: this.totalFramesComposed,
      estimatedMemoryBytes,
      idle,
      updatedAt: this.updatedAt,
    };
  }

  reset(): void {
    this.samples.length = 0;
    this.lastRenderTimeMs = 0;
    this.maxRenderTimeMs = 0;
    this.droppedFrames = 0;
    this.totalFramesComposed = 0;
    this.updatedAt = Date.now();
  }
}
