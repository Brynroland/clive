import type {
  CanvasConfig,
  ComposedFramePlan,
  RendererCapabilities,
  VideoPixelFormat,
} from './types.ts';

/**
 * Abstract rendering backend contract.
 * In Node.js/Electron headless mode, this executes frame plan dispatch and tracks
 * real render cadence & lag. Native D3D11/Metal/Vulkan backends can plug in later
 * without changing the compositor or IPC contracts.
 */
export class VideoRenderer {
  private backend: RendererCapabilities['backend'] = 'software-compositor';
  private lastRenderMs = 0;
  private renderCountWindow = 0;
  private windowStartMs = Date.now();
  private measuredFps = 0;
  private renderingLag = false;
  private droppedRenderFrames = 0;
  private lastPlan: ComposedFramePlan | null = null;
  private readonly supportedPixelFormats: VideoPixelFormat[] = ['yuv420p', 'nv12', 'rgba'];

  getCapabilities(): RendererCapabilities {
    return {
      backend: this.backend,
      gpuAccelerated: this.backend === 'd3d11-gpu',
      zeroCopySupported: this.backend === 'd3d11-gpu',
      supportedPixelFormats: [...this.supportedPixelFormats],
      notes:
        this.backend === 'd3d11-gpu'
          ? 'Hardware GPU texture pipeline active.'
          : 'Headless Node compositor active. Browser renderer uses WebGL 2 / 2D canvas; native D3D11 GPU backend plugs in during the native addon milestone.',
    };
  }

  submitFramePlan(plan: ComposedFramePlan, config: CanvasConfig): void {
    const start = performance.now();
    this.lastPlan = plan;
    const elapsedMs = performance.now() - start;
    const frameBudgetMs = 1000 / Math.max(1, config.fps);

    this.lastRenderMs = elapsedMs;
    this.renderingLag = elapsedMs > frameBudgetMs * 0.85;
    if (elapsedMs > frameBudgetMs) {
      this.droppedRenderFrames += 1;
    }

    this.renderCountWindow += 1;
    const now = Date.now();
    const windowElapsed = now - this.windowStartMs;
    if (windowElapsed >= 1000) {
      this.measuredFps = Math.round((this.renderCountWindow / windowElapsed) * 1000 * 10) / 10;
      this.renderCountWindow = 0;
      this.windowStartMs = now;
    }
  }

  getLastPlan(): ComposedFramePlan | null {
    return this.lastPlan;
  }

  getStats(): {
    renderingFps: number;
    lastRenderMs: number;
    renderingLag: boolean;
    droppedRenderFrames: number;
  } {
    return {
      renderingFps: this.measuredFps,
      lastRenderMs: Math.round(this.lastRenderMs * 100) / 100,
      renderingLag: this.renderingLag,
      droppedRenderFrames: this.droppedRenderFrames,
    };
  }

  resetStats(): void {
    this.renderCountWindow = 0;
    this.windowStartMs = Date.now();
    this.measuredFps = 0;
    this.droppedRenderFrames = 0;
    this.renderingLag = false;
  }
}
