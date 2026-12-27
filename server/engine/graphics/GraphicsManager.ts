/**
 * Phase 6: GraphicsManager — Central Facade
 *
 * Orchestrates all 14 Phase 6 modules independently of React and Electron.
 * Never mutates camera capture inputs, never restarts recording or streaming
 * pipelines when graphics change, and enforces strict Preview vs Program
 * overlay isolation.
 */

import { GraphicsAssetManager } from './GraphicsAssetManager.ts';
import { GraphicsTemplateManager } from './GraphicsTemplateManager.ts';
import { LowerThirdManager } from './LowerThirdManager.ts';
import { TickerManager } from './TickerManager.ts';
import { ScoreboardManager } from './ScoreboardManager.ts';
import { BrowserSourceManager } from './BrowserSourceManager.ts';
import { ChromaKeyManager } from './ChromaKeyManager.ts';
import { LumaKeyManager } from './LumaKeyManager.ts';
import { TransitionManager } from './TransitionManager.ts';
import { GraphicsPerformanceMonitor } from './GraphicsPerformanceMonitor.ts';
import { GraphicsRenderer } from './GraphicsRenderer.ts';
import { GraphicsCompositor } from './GraphicsCompositor.ts';
import { OverlayManager } from './OverlayManager.ts';
import type { GraphicsBus, GraphicsEngineSnapshot } from './types.ts';

export class GraphicsManager {
  readonly assets: GraphicsAssetManager;
  readonly templates: GraphicsTemplateManager;
  readonly lowerThirds: LowerThirdManager;
  readonly ticker: TickerManager;
  readonly scoreboard: ScoreboardManager;
  readonly browserSources: BrowserSourceManager;
  readonly chromaKeys: ChromaKeyManager;
  readonly lumaKeys: LumaKeyManager;
  readonly transitions: TransitionManager;
  readonly performance: GraphicsPerformanceMonitor;
  readonly renderer: GraphicsRenderer;
  readonly compositor: GraphicsCompositor;
  readonly overlays: OverlayManager;

  constructor(options?: { baseDir?: string; ffprobeBin?: string }) {
    const baseDir = options?.baseDir ?? process.cwd();
    const ffprobeBin = options?.ffprobeBin ?? 'ffprobe';

    this.assets = new GraphicsAssetManager(baseDir, ffprobeBin);
    this.templates = new GraphicsTemplateManager();
    this.lowerThirds = new LowerThirdManager();
    this.ticker = new TickerManager();
    this.scoreboard = new ScoreboardManager();
    this.browserSources = new BrowserSourceManager(baseDir);
    this.chromaKeys = new ChromaKeyManager();
    this.lumaKeys = new LumaKeyManager();
    this.transitions = new TransitionManager();
    this.performance = new GraphicsPerformanceMonitor();
    this.renderer = new GraphicsRenderer(this.chromaKeys, this.lumaKeys);
    this.compositor = new GraphicsCompositor(this.performance);
    this.overlays = new OverlayManager();
  }

  /**
   * Clears all active graphics on a specific bus (`preview` or `program`),
   * or both buses if omitted.
   */
  clearAll(bus?: GraphicsBus): number {
    const targetBuses: GraphicsBus[] = bus ? [bus] : ['preview', 'program'];
    let total = 0;
    for (const b of targetBuses) {
      total += this.overlays.clearBus(b);
      total += this.lowerThirds.clearBus(b);
      this.ticker.setBusVisible(b, false);
      this.scoreboard.setBusVisible(b, false);
      for (const brw of this.browserSources.list()) {
        this.browserSources.setBusVisible(brw.id, b, false);
      }
    }
    return total;
  }

  /**
   * Advances timers (lower-third auto-hide, ticker scroll, transition progress)
   * without touching any capture/recording/streaming processes.
   */
  tick(nowMs: number = Date.now()): void {
    this.lowerThirds.tick(nowMs);
    this.ticker.advance(nowMs);
    this.transitions.tick(nowMs);
  }

  getSnapshot(nowMs: number = Date.now()): GraphicsEngineSnapshot {
    this.tick(nowMs);
    const sources = this.overlays.listSources();
    const lowerThirds = this.lowerThirds.list();
    const ticker = this.ticker.getState(nowMs);
    const scoreboard = this.scoreboard.getState(nowMs);
    const browserSources = this.browserSources.list();
    const chromaKeys = this.chromaKeys.list();
    const lumaKeys = this.lumaKeys.list();
    const transition = this.transitions.getState(nowMs);

    const previewLayers = this.renderer.renderBusLayers({
      bus: 'preview',
      nowMs,
      sources,
      lowerThirds,
      ticker,
      scoreboard,
      browserSources,
      chromaKeys,
      lumaKeys,
    });
    const programLayers = this.renderer.renderBusLayers({
      bus: 'program',
      nowMs,
      sources,
      lowerThirds,
      ticker,
      scoreboard,
      browserSources,
      chromaKeys,
      lumaKeys,
    });

    const previewComposite = this.compositor.compose({
      bus: 'preview',
      layers: previewLayers,
      transition,
      nowMs,
    });
    const programComposite = this.compositor.compose({
      bus: 'program',
      layers: programLayers,
      transition,
      nowMs,
    });

    const assets = this.assets.list();
    const { width, height } = this.compositor.getCanvasSize();
    const metrics = this.performance.getMetrics({
      activeSourceCount: sources.length + lowerThirds.length,
      previewLayerCount: previewLayers.length,
      programLayerCount: programLayers.length,
      cachedAssetCount: assets.length,
      browserSourceCount: browserSources.length,
      cachedAssetBytes: this.assets.getTotalCachedBytes(),
    });

    return {
      canvasWidth: width,
      canvasHeight: height,
      sources,
      playlist: this.overlays.listPlaylist(),
      assets,
      templates: this.templates.list(),
      lowerThirds,
      ticker,
      scoreboard,
      browserSources,
      chromaKeys,
      lumaKeys,
      transition,
      previewComposite,
      programComposite,
      performance: metrics,
      updatedAt: nowMs,
    };
  }

  dispose(): void {
    this.browserSources.disposeAll();
    this.assets.clear();
    this.transitions.cancel();
    this.performance.reset();
  }
}
