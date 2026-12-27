/**
 * Phase 6: ChromaKeyManager
 *
 * Real pixel-level RGBA chroma keying (YCbCr Euclidean distance + smooth ramp +
 * spill suppression + edge refinement + alpha clamping) AND FFmpeg `chromakey`
 * filtergraph builder for real video frames.
 */

import crypto from 'node:crypto';
import type { ChromaKeyConfig, KeyProcessingStats } from './types.ts';

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const cleaned = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16),
    };
  }
  return { r: 0, g: 255, b: 0 };
}

function rgbToCbCr(r: number, g: number, b: number): { cb: number; cr: number } {
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return { cb, cr };
}

export class ChromaKeyManager {
  private readonly configs = new Map<string, ChromaKeyConfig>();

  list(): ChromaKeyConfig[] {
    return Array.from(this.configs.values()).map((c) => ({ ...c }));
  }

  get(id: string): ChromaKeyConfig | undefined {
    const found = this.configs.get(id);
    return found ? { ...found } : undefined;
  }

  getByTarget(targetId: string): ChromaKeyConfig | undefined {
    for (const cfg of this.configs.values()) {
      if (cfg.targetId === targetId) return { ...cfg };
    }
    return undefined;
  }

  upsert(input: Partial<ChromaKeyConfig> & { targetId: string }): ChromaKeyConfig {
    const existing = input.id ? this.configs.get(input.id) : this.getByTarget(input.targetId);
    const id = existing?.id || input.id || `ck_${crypto.randomBytes(5).toString('hex')}`;
    const keyColor = input.keyColor && /^#?[0-9a-fA-F]{6}$/.test(input.keyColor.trim())
      ? `#${input.keyColor.trim().replace(/^#/, '').toLowerCase()}`
      : existing?.keyColor || '#00ff00';

    const minAlpha = clamp01(input.minAlpha ?? existing?.minAlpha ?? 0);
    const maxAlpha = Math.max(minAlpha, clamp01(input.maxAlpha ?? existing?.maxAlpha ?? 1));

    const cfg: ChromaKeyConfig = {
      id,
      targetId: input.targetId,
      enabled: input.enabled ?? existing?.enabled ?? true,
      keyColor,
      similarity: clamp01(input.similarity ?? existing?.similarity ?? 0.32),
      smoothness: clamp01(input.smoothness ?? existing?.smoothness ?? 0.12),
      spillSuppression: clamp01(input.spillSuppression ?? existing?.spillSuppression ?? 0.45),
      edgeRefine: clamp01(input.edgeRefine ?? existing?.edgeRefine ?? 0.25),
      minAlpha,
      maxAlpha,
      updatedAt: Date.now(),
    };
    this.configs.set(id, cfg);
    return { ...cfg };
  }

  remove(id: string): boolean {
    return this.configs.delete(id);
  }

  /**
   * Generates a real FFmpeg 4.4.2-compatible `chromakey` filter expression
   * preserving alpha (`format=yuva420p` / `rgba`).
   */
  buildFfmpegFilter(config: ChromaKeyConfig): string {
    if (!config.enabled) return 'null';
    const hex = config.keyColor.replace(/^#/, '');
    const sim = Math.max(0.01, Math.min(1, config.similarity)).toFixed(3);
    const blend = Math.max(0.0, Math.min(1, config.smoothness)).toFixed(3);
    const parts = [`chromakey=0x${hex}:${sim}:${blend}`];
    if (config.spillSuppression > 0.01) {
      const { r, g, b } = parseHexColor(config.keyColor);
      const despillType = b > g && b > r ? 'blue' : 'green';
      const mix = Math.max(0, Math.min(1, config.spillSuppression)).toFixed(3);
      parts.push(`despill=type=${despillType}:mix=${mix}`);
    }
    return parts.join(',');
  }

  /**
   * Real RGBA pixel-buffer chroma keyer operating directly on Uint8ClampedArray/Buffer.
   * Performs YCbCr Euclidean distance matching, smooth edge ramp, spill suppression,
   * and min/max alpha clamping.
   */
  processRgbaFrame(
    srcRgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    config: ChromaKeyConfig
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

    const keyRgb = parseHexColor(config.keyColor);
    const keyCc = rgbToCbCr(keyRgb.r, keyRgb.g, keyRgb.b);
    // Max chroma plane distance ~ 181.0
    const simDist = Math.max(0.001, config.similarity) * 181;
    const smoothDist = Math.max(0.001, config.smoothness) * 181;
    const spillAmt = clamp01(config.spillSuppression);
    const edgePower = 1 + clamp01(config.edgeRefine) * 1.6;
    const dominantGreen = keyRgb.g >= keyRgb.r && keyRgb.g >= keyRgb.b;
    const dominantBlue = !dominantGreen && keyRgb.b >= keyRgb.r;

    let keyedOutPixels = 0;
    let semiTransparentPixels = 0;
    let opaquePixels = 0;
    let spillAdjustedPixels = 0;

    for (let i = 0; i < expectedLen; i += 4) {
      const r = out[i];
      const g = out[i + 1];
      const b = out[i + 2];
      const a0 = out[i + 3] / 255;

      const { cb, cr } = rgbToCbCr(r, g, b);
      const dist = Math.hypot(cb - keyCc.cb, cr - keyCc.cr);

      let matte: number;
      if (dist <= simDist) {
        matte = 0;
      } else if (dist < simDist + smoothDist) {
        const t = (dist - simDist) / smoothDist;
        matte = Math.pow(t, edgePower);
      } else {
        matte = 1;
      }

      const clampedMatte = config.minAlpha + matte * (config.maxAlpha - config.minAlpha);
      const outA = Math.round(clamp01(a0 * clampedMatte) * 255);
      out[i + 3] = outA;

      if (outA === 0) keyedOutPixels++;
      else if (outA === 255) opaquePixels++;
      else semiTransparentPixels++;

      if (spillAmt > 0 && outA > 0) {
        if (dominantGreen) {
          const avgRB = (r + b) * 0.5;
          if (g > avgRB) {
            out[i + 1] = Math.round(g - (g - avgRB) * spillAmt * (1 - 0.5 * matte));
            spillAdjustedPixels++;
          }
        } else if (dominantBlue) {
          const avgRG = (r + g) * 0.5;
          if (b > avgRG) {
            out[i + 2] = Math.round(b - (b - avgRG) * spillAmt * (1 - 0.5 * matte));
            spillAdjustedPixels++;
          }
        }
      }
    }

    return {
      output: out,
      stats: {
        totalPixels,
        keyedOutPixels,
        semiTransparentPixels,
        opaquePixels,
        spillAdjustedPixels,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
      },
    };
  }
}
