/**
 * Phase 6: GraphicsRenderer
 *
 * Produces normalized, alpha-preserving layer render instructions for a given
 * bus (`preview` or `program`). Does not mutate input sources or burn overlays
 * onto camera feeds.
 */

import type {
  BrowserSourceConfig,
  ChromaKeyConfig,
  ClockConfig,
  GraphicsBus,
  GraphicsSource,
  LowerThirdItem,
  LumaKeyConfig,
  RenderedLayerInstruction,
  ScoreboardState,
  TickerState,
} from './types.ts';
import type { ChromaKeyManager } from './ChromaKeyManager.ts';
import type { LumaKeyManager } from './LumaKeyManager.ts';

function formatClockText(clock: ClockConfig, nowMs: number): string {
  if (clock.mode === 'countdown' && clock.countdownTargetMs !== null) {
    const remaining = Math.max(0, clock.countdownTargetMs - nowMs);
    const totalSec = Math.floor(remaining / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${clock.prefix}${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  const d = new Date(nowMs);
  const hh = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  if (clock.format === 'HH:mm') return `${clock.prefix}${String(hh).padStart(2, '0')}:${mm}`;
  if (clock.format === 'h:mm a') {
    const period = hh >= 12 ? 'PM' : 'AM';
    const h12 = hh % 12 || 12;
    return `${clock.prefix}${h12}:${mm} ${period}`;
  }
  return `${clock.prefix}${String(hh).padStart(2, '0')}:${mm}:${ss}`;
}

export class GraphicsRenderer {
  private readonly chromaKeyManager: ChromaKeyManager;
  private readonly lumaKeyManager: LumaKeyManager;

  constructor(chromaKeyManager: ChromaKeyManager, lumaKeyManager: LumaKeyManager) {
    this.chromaKeyManager = chromaKeyManager;
    this.lumaKeyManager = lumaKeyManager;
  }

  renderBusLayers(params: {
    bus: GraphicsBus;
    nowMs: number;
    sources: GraphicsSource[];
    lowerThirds: LowerThirdItem[];
    ticker: TickerState;
    scoreboard: ScoreboardState & { elapsedTimerMs: number; formattedTimer: string };
    browserSources: BrowserSourceConfig[];
    chromaKeys: ChromaKeyConfig[];
    lumaKeys: LumaKeyConfig[];
  }): RenderedLayerInstruction[] {
    const { bus, nowMs } = params;
    const layers: RenderedLayerInstruction[] = [];

    const chromaById = new Map(params.chromaKeys.map((c) => [c.id, c]));
    const chromaByTarget = new Map(params.chromaKeys.map((c) => [c.targetId, c]));
    const lumaById = new Map(params.lumaKeys.map((l) => [l.id, l]));
    const lumaByTarget = new Map(params.lumaKeys.map((l) => [l.targetId, l]));

    // 1. Standalone overlay sources visible on this bus
    for (const src of params.sources) {
      if (!src.enabled) continue;
      const visible = bus === 'preview' ? src.previewVisible : src.programVisible;
      if (!visible) continue;

      const ck = (src.chromaKeyId ? chromaById.get(src.chromaKeyId) : undefined) || chromaByTarget.get(src.id);
      const lk = (src.lumaKeyId ? lumaById.get(src.lumaKeyId) : undefined) || lumaByTarget.get(src.id);

      const payload: Record<string, unknown> = {
        assetId: src.assetId,
        assetPath: src.assetPath,
        animation: src.animation,
      };
      if (src.textStyle) payload.textStyle = src.textStyle;
      if (src.clock) payload.formattedTime = formatClockText(src.clock, nowMs);
      if (src.metadata) payload.metadata = src.metadata;

      layers.push({
        id: `layer_${bus}_${src.id}`,
        sourceId: src.id,
        name: src.name,
        type: src.type,
        bus,
        zIndex: src.zIndex,
        transform: { ...src.transform, crop: { ...src.transform.crop } },
        hasAlpha: src.hasAlpha || Boolean(ck?.enabled) || Boolean(lk?.enabled),
        alphaPreserved: true,
        payload,
        chromaKey: ck?.enabled
          ? {
              enabled: true,
              keyColor: ck.keyColor,
              ffmpegFilter: this.chromaKeyManager.buildFfmpegFilter(ck),
            }
          : undefined,
        lumaKey: lk?.enabled
          ? {
              enabled: true,
              threshold: lk.threshold,
              ffmpegFilter: this.lumaKeyManager.buildFfmpegFilter(lk),
            }
          : undefined,
      });
    }

    // 2. Active lower thirds on this bus (strictly isolated preview vs program)
    for (const lt of params.lowerThirds) {
      const active = bus === 'preview' ? lt.previewActive : lt.programActive;
      if (!active) continue;
      layers.push({
        id: `layer_${bus}_${lt.id}`,
        sourceId: lt.id,
        name: lt.name,
        type: 'lower-third',
        bus,
        zIndex: 400,
        transform: {
          x: 0.05,
          y: 0.77,
          width: 0.48,
          height: lt.lines === 3 ? 0.16 : 0.13,
          rotation: 0,
          opacity: 1,
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
        },
        hasAlpha: true,
        alphaPreserved: true,
        payload: {
          preset: lt.preset,
          lines: lt.lines,
          line1: lt.line1,
          line2: lt.line2,
          line3: lt.line3,
          accentColor: lt.accentColor,
          backgroundColor: lt.backgroundColor,
          textColor: lt.textColor,
          fontFamily: lt.fontFamily,
          templateId: lt.templateId,
          logoAssetId: lt.logoAssetId,
        },
      });
    }

    // 3. Scoreboard (data strictly decoupled from templateId)
    const sbVisible = bus === 'preview' ? params.scoreboard.previewVisible : params.scoreboard.programVisible;
    if (sbVisible) {
      layers.push({
        id: `layer_${bus}_${params.scoreboard.id}`,
        sourceId: params.scoreboard.id,
        name: params.scoreboard.name,
        type: 'scoreboard',
        bus,
        zIndex: 450,
        transform: {
          x: 0.03,
          y: 0.04,
          width: 0.30,
          height: 0.08,
          rotation: 0,
          opacity: 1,
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
        },
        hasAlpha: true,
        alphaPreserved: true,
        payload: {
          templateId: params.scoreboard.templateId,
          data: params.scoreboard.data,
          formattedTimer: params.scoreboard.formattedTimer,
        },
      });
    }

    // 4. Ticker crawler
    const tkVisible = bus === 'preview' ? params.ticker.previewVisible : params.ticker.programVisible;
    if (tkVisible && (params.ticker.running || params.ticker.messages.length > 0)) {
      layers.push({
        id: `layer_${bus}_${params.ticker.id}`,
        sourceId: params.ticker.id,
        name: params.ticker.name,
        type: 'ticker',
        bus,
        zIndex: 500,
        transform: {
          x: 0,
          y: 0.93,
          width: 1,
          height: 0.07,
          rotation: 0,
          opacity: 1,
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
        },
        hasAlpha: true,
        alphaPreserved: true,
        payload: {
          messages: params.ticker.messages.filter((m) => m.enabled),
          direction: params.ticker.direction,
          speedPxPerSec: params.ticker.speedPxPerSec,
          scrollOffsetPx: params.ticker.scrollOffsetPx,
          running: params.ticker.running,
          paused: params.ticker.paused,
          fontSize: params.ticker.fontSize,
          textColor: params.ticker.textColor,
          backgroundColor: params.ticker.backgroundColor,
          backgroundOpacity: params.ticker.backgroundOpacity,
        },
      });
    }

    // 5. Sandboxed browser overlay sources
    for (const brw of params.browserSources) {
      if (brw.status === 'disposed') continue;
      const visible = bus === 'preview' ? brw.previewVisible : brw.programVisible;
      if (!visible) continue;
      layers.push({
        id: `layer_${bus}_${brw.id}`,
        sourceId: brw.id,
        name: brw.name,
        type: 'browser',
        bus,
        zIndex: 350,
        transform: {
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          rotation: 0,
          opacity: 1,
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
        },
        hasAlpha: true,
        alphaPreserved: true,
        payload: {
          mode: brw.mode,
          url: brw.url,
          localFilePath: brw.localFilePath,
          sandboxPolicy: brw.sandboxPolicy,
          width: brw.width,
          height: brw.height,
        },
      });
    }

    layers.sort((a, b) => a.zIndex - b.zIndex);
    return layers;
  }
}
