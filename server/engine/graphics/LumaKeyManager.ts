/**
 * Phase 6: LumaKeyManager
 *
 * Real pixel-level Rec.709 luminance keyer (threshold, contrast, softness,
 * transparency, invert) AND FFmpeg `lumakey` filtergraph builder.
 */

import crypto from 'node:crypto';
import type { KeyProcessingStats, LumaKeyConfig } from './types.ts';

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export class LumaKeyManager {
  private readonly configs = new Map<string, LumaKeyConfig>();

  list(): LumaKeyConfig[] {
    return Array.from(this.configs.values()).map((c) => ({ ...c }));
  }

  get(id: string): LumaKeyConfig | undefined {
    const found = this.configs.get(id);
    return found ? { ...found } : undefined;
  }

  getByTarget(targetId: string): LumaKeyConfig | undefined {
    for (const cfg of this.configs.values()) {
      if (cfg.targetId === targetId) return { ...cfg };
    }
    return undefined;
  }

  upsert(input: Partial<LumaKeyConfig> & { targetId: string }): LumaKeyConfig {
    const existing = input.id ? this.configs.get(input.id) : this.getByTarget(input.targetId);
    const id = existing?.id || input.id || `lk_${crypto.randomBytes(5).toString('hex')}`;

    const cfg: LumaKeyConfig = {
      id,
      targetId: input.targetId,
      enabled: input.enabled ?? existing?.enabled ?? true,
      threshold: clamp01(input.threshold ?? existing?.threshold ?? 0.2),
      contrast: Math.max(0.1, Math.min(2, Number(input.contrast ?? existing?.contrast ?? 1))),
      softness: clamp01(input.softness ?? existing?.softness ?? 0.1),
      transparency: clamp01(input.transparency ?? existing?.transparency ?? 1),
      invert: Boolean(input.invert ?? existing?.invert ?? false),
      updatedAt: Date.now(),
    };
    this.configs.set(id, cfg);
    return { ...cfg };
  }

  remove(id: string): boolean {
    return this.configs.delete(id);
  }

  /**
   * Generates a real FFmpeg 4.4.2-compatible `lumakey` filter expression.
   */
  buildFfmpegFilter(config: LumaKeyConfig): string {
    if (!config.enabled) return 'null';
    const threshold = clamp01(config.threshold).toFixed(3);
    const tolerance = Math.max(0.01, Math.min(1, config.softness)).toFixed(3);
    const softness = clamp01(config.softness).toFixed(3);
    const expr = `lumakey=threshold=${threshold}:tolerance=${tolerance}:softness=${softness}`;
    if (config.invert) {
      return `${expr},lut=a='255-val'`;
    }
    return expr;
  }

  /**
   * Real RGBA pixel-buffer luminance keyer (Rec.709 Y = 0.2126R + 0.7152G + 0.0722B).
   */
  processRgbaFrame(
    srcRgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    config: LumaKeyConfig
  ): { output: Uint8ClampedArray; stats: KeyProcessingStats } {
    const start = performance.now();
    const expectedLen = width * height * 4;
    if (srcRgba.length !== expectedLen) {
      throw new Error(`Invalid RGBA frame buffer length: expected ${expectedLen}, got ${srcRgba.length}`);
    }

    const out = new Uint8ClampedArray(expectedLen);
    out.set(srcRgba);

    const totalPixels = width * height;
    if (!config.enabled) {
      return {
        output: out,
        stats: {
          totalPixels,
          keyedOutPixels: 0,
          semiTransparentPixels: 0,
          opaquePixels: totalPixels,
          spillAdjustedPixels: 0,
          durationMs: performance.now() - start,
        },
      };
    }

    const threshold = clamp01(config.threshold);
    const softness = Math.max(0.001, clamp01(config.softness));
    const contrast = Math.max(0.1, Math.min(2, config.contrast));
    const transparency = clamp01(config.transparency);

    let keyedOutPixels = 0;
    let semiTransparentPixels = 0;
    let opaquePixels = 0;

    for (let i = 0; i < expectedLen; i += 4) {
      const r = out[i] / 255;
      const g = out[i + 1] / 255;
      const b = out[i + 2] / 255;
      const a0 = out[i + 3] / 255;

      const rawLuma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const luma = clamp01((rawLuma - 0.5) * contrast + 0.5);

      let matte: number;
      if (luma <= threshold - softness * 0.5) {
        matte = 0;
      } else if (luma >= threshold + softness * 0.5) {
        matte = 1;
      } else {
        matte = (luma - (threshold - softness * 0.5)) / softness;
      }

      if (config.invert) matte = 1 - matte;

      const outA = Math.round(clamp01(a0 * matte * transparency) * 255);
      out[i + 3] = outA;

      if (outA === 0) keyedOutPixels++;
      else if (outA === 255) opaquePixels++;
      else semiTransparentPixels++;
    }

    return {
      output: out,
      stats: {
        totalPixels,
        keyedOutPixels,
        semiTransparentPixels,
        opaquePixels,
        spillAdjustedPixels: 0,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
      },
    };
  }
}
