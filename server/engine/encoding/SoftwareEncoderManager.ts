import type {
  DetectedEncoderInfo,
  EncoderSelectionResult,
  VideoCodec,
  VideoEncodingConfig,
} from './types.ts';
import { ENCODER_PRESETS } from './EncoderPresetManager.ts';

/**
 * Software encoder fallback manager (libx264, libx265, libsvtav1, libaom-av1).
 */
export class SoftwareEncoderManager {
  selectFallback(
    codec: VideoCodec,
    requestedEncoder: string,
    detected: DetectedEncoderInfo[],
    reason?: string | null
  ): EncoderSelectionResult | null {
    const sw = detected.filter((e) => !e.hardwareAccelerated && e.initSucceeded);

    if (requestedEncoder !== 'auto') {
      const exact = sw.find((e) => e.id === requestedEncoder);
      if (exact) {
        return {
          encoderId: exact.id,
          vendor: 'software',
          hardwareAccelerated: false,
          usedFallback: false,
          notice: null,
        };
      }
    }

    const matchingCodec = sw
      .filter((e) => e.codec === codec)
      .sort((a, b) => b.recommendedPriority - a.recommendedPriority)[0];

    if (matchingCodec) {
      return {
        encoderId: matchingCodec.id,
        vendor: 'software',
        hardwareAccelerated: false,
        usedFallback: requestedEncoder !== matchingCodec.id,
        notice: reason ?? (requestedEncoder === 'auto' ? `Using software fallback (${matchingCodec.name}); no initialized hardware encoder for ${codec.toUpperCase()}.` : `Requested encoder "${requestedEncoder}" unavailable; fell back to ${matchingCodec.name}.`),
      };
    }

    const anyH264 = sw.find((e) => e.id === 'libx264') ?? sw[0];
    if (!anyH264) return null;
    return {
      encoderId: anyH264.id,
      vendor: 'software',
      hardwareAccelerated: false,
      usedFallback: true,
      notice: reason ?? `No encoder available for ${codec.toUpperCase()}; fell back to ${anyH264.name}.`,
    };
  }

  buildSoftwareArgs(encoderId: string, cfg: VideoEncodingConfig): string[] {
    const preset = ENCODER_PRESETS[cfg.preset] ?? ENCODER_PRESETS.balanced;
    const safeQp = Math.max(1, Math.min(51, Math.round(cfg.qualityLevel)));
    const safeBr = Math.max(250, Math.round(cfg.bitrateKbps));
    const x264Preset = cfg.customX264Preset || preset.x264Preset;

    if (encoderId === 'libx264') {
      const args = ['-preset', x264Preset];
      if (cfg.rateControl === 'cbr') {
        args.push('-b:v', `${safeBr}k`, '-minrate', `${safeBr}k`, '-maxrate', `${safeBr}k`, '-bufsize', `${safeBr * 2}k`);
      } else if (cfg.rateControl === 'vbr') {
        args.push('-b:v', `${safeBr}k`, '-maxrate', `${Math.round(cfg.maxBitrateKbps ?? safeBr * 1.4)}k`, '-bufsize', `${safeBr * 2}k`);
      } else {
        args.push('-crf', String(safeQp));
        if (cfg.maxBitrateKbps && cfg.maxBitrateKbps > 0) {
          args.push('-maxrate', `${Math.round(cfg.maxBitrateKbps)}k`, '-bufsize', `${Math.round(cfg.maxBitrateKbps) * 2}k`);
        }
      }
      const lookahead = cfg.lookahead ? cfg.lookaheadFrames : preset.lookaheadFrames;
      const x264Params = [
        `rc-lookahead=${Math.max(0, Math.min(60, lookahead))}`,
        'aq-mode=2',
        ...(cfg.rateControl === 'cbr' ? ['nal-hrd=cbr', 'force-cfr=1'] : []),
      ].join(':');
      args.push('-threads', '0', '-x264-params', x264Params);
      return args;
    }

    if (encoderId === 'libx265') {
      const args = ['-preset', x264Preset === 'ultrafast' ? 'ultrafast' : 'veryfast', '-x265-params', 'log-level=error'];
      if (cfg.rateControl === 'cbr') {
        args.push('-b:v', `${safeBr}k`, '-maxrate', `${safeBr}k`, '-bufsize', `${safeBr * 2}k`);
      } else {
        args.push('-crf', String(Math.min(40, safeQp + 2)));
      }
      return args;
    }

    if (encoderId === 'libsvtav1' || encoderId === 'libaom-av1') {
      const args = encoderId === 'libsvtav1' ? ['-preset', '8'] : ['-cpu-used', '6', '-usage', 'realtime'];
      if (cfg.rateControl === 'cbr') {
        args.push('-b:v', `${safeBr}k`);
      } else {
        args.push('-crf', String(Math.min(45, safeQp + 6)), '-b:v', '0');
      }
      return args;
    }

    return ['-b:v', `${safeBr}k`];
  }
}
