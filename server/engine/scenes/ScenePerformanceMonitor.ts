/**
 * Phase 7: ScenePerformanceMonitor
 *
 * Lightweight switch latency and memory footprint tracker for scene management.
 */

import type { ScenePerformanceMetrics } from './types.ts';

const WINDOW = 60;

export class ScenePerformanceMonitor {
  private readonly samples: number[] = [];
  private switchCount = 0;
  private lastSwitchLatencyMs = 0;
  private maxSwitchLatencyMs = 0;
  private updatedAt = Date.now();

  recordSwitch(durationMs: number): void {
    const safe = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
    this.switchCount++;
    this.lastSwitchLatencyMs = Math.round(safe * 100) / 100;
    if (safe > this.maxSwitchLatencyMs) {
      this.maxSwitchLatencyMs = this.lastSwitchLatencyMs;
    }
    this.samples.push(safe);
    if (this.samples.length > WINDOW) this.samples.shift();
    this.updatedAt = Date.now();
  }

  getMetrics(totalScenes: number, totalBindings: number): ScenePerformanceMetrics {
    const avg =
      this.samples.length > 0
        ? Math.round((this.samples.reduce((a, b) => a + b, 0) / this.samples.length) * 100) / 100
        : 0;
    return {
      switchCount: this.switchCount,
      lastSwitchLatencyMs: this.lastSwitchLatencyMs,
      avgSwitchLatencyMs: avg,
      maxSwitchLatencyMs: this.maxSwitchLatencyMs,
      totalScenes,
      totalBindings,
      estimatedMemoryBytes: totalScenes * 32 * 1024 + totalBindings * 4 * 1024,
      updatedAt: this.updatedAt,
    };
  }
}
