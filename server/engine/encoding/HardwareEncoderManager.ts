import type {
  DetectedEncoderInfo,
  EncoderSelectionResult,
  VideoCodec,
  VideoEncodingConfig,
} from './types.ts';
import { ENCODER_PRESETS } from './EncoderPresetManager.ts';

/**
 * Hardware encoder selection and argument generation for NVENC, QSV, and AMF.
 * Strictly prioritizes initialized hardware encoders for the target codec.
 */
export class HardwareEncoderManager {
  selectEncoder(
    codec: VideoCodec,
    requestedEncoder: string,
    detected: DetectedEncoderInfo[]
  ): EncoderSelectionResult | null {
    const initialized = detected.filter((e) => e.initSucceeded);

    // Explicit manual hardware selection
    if (requestedEncoder !== 'auto') {
      const exact = initialized.find((e) => e.id === requestedEncoder && e.hardwareAccelerated);
      if (exact) {
        return {
          encoderId: exact.id,
          vendor: exact.vendor,
          hardwareAccelerated: true,
          usedFallback: false,
          notice: null,
        };
      }
      return null;
    }

    // Automatic selection: prefer highest-priority initialized HW encoder matching codec
    const best = initialized
      .filter((e) => e.hardwareAccelerated && e.codec === codec)
      .sort((a, b) => b.recommendedPriority - a.recommendedPriority)[0];

    if (!best) return null;
    return {
      encoderId: best.id,
      vendor: best.vendor,
      hardwareAccelerated: true,
      usedFallback: false,
      notice: null,
    };
  }

  buildHardwareArgs(encoderId: string, cfg: VideoEncodingConfig): string[] {
    const preset = ENCODER_PRESETS[cfg.preset] ?? ENCODER_PRESETS.balanced;
    const args: string[] = [];
    const safeQp = Math.max(1, Math.min(51, Math.round(cfg.qualityLevel)));
    const safeBr = Math.max(250, Math.round(cfg.bitrateKbps));

    if (encoderId.includes('_nvenc')) {
      args.push('-preset', preset.nvencPreset, '-tune', cfg.bFrames === 0 ? 'ull' : 'hq');
      if (cfg.rateControl === 'cbr') {
        args.push('-rc', 'cbr', '-b:v', `${safeBr}k`, '-minrate', `${safeBr}k`, '-maxrate', `${safeBr}k`, '-bufsize', `${safeBr * 2}k`);
      } else if (cfg.rateControl === 'vbr') {
        args.push('-rc', 'vbr', '-b:v', `${safeBr}k`, '-maxrate', `${Math.round(cfg.maxBitrateKbps ?? safeBr * 1.4)}k`, '-bufsize', `${safeBr * 2}k`);
      } else {
        args.push('-rc', 'constqp', '-qp', String(safeQp));
      }
      if (cfg.multipass || preset.multipass) args.push('-multipass', 'qres');
      if (cfg.lookahead && cfg.lookaheadFrames > 0) args.push('-rc-lookahead', String(cfg.lookaheadFrames));
      return args;
    }

    if (encoderId.includes('_qsv')) {
      args.push('-preset', preset.qsvPreset);
      if (cfg.rateControl === 'cbr') {
        args.push('-b:v', `${safeBr}k`, '-maxrate', `${safeBr}k`, '-bufsize', `${safeBr * 2}k`, '-look_ahead', '0');
      } else {
        args.push('-global_quality', String(safeQp));
        if (cfg.lookahead && cfg.lookaheadFrames > 0) {
          args.push('-look_ahead', '1', '-look_ahead_depth', String(Math.min(100, cfg.lookaheadFrames)));
        } else {
          args.push('-look_ahead', '0');
        }
      }
      return args;
    }

    if (encoderId.includes('_amf')) {
      args.push('-usage', 'transcoding', '-quality', preset.amfQuality);
      if (cfg.rateControl === 'cbr') {
        args.push('-rc', 'cbr', '-b:v', `${safeBr}k`, '-maxrate', `${safeBr}k`, '-bufsize', `${safeBr * 2}k`);
      } else {
        args.push('-rc', 'cqp', '-qp_i', String(safeQp), '-qp_p', String(safeQp), '-qp_b', String(Math.min(51, safeQp + 2)));
      }
      return args;
    }

    return args;
  }
}
