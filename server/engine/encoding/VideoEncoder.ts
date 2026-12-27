import type { VideoEncodingConfig } from './types.ts';
import type { HardwareEncoderManager } from './HardwareEncoderManager.ts';
import type { SoftwareEncoderManager } from './SoftwareEncoderManager.ts';

/**
 * Builds complete FFmpeg video encoder argument sequences for H.264, HEVC, and AV1,
 * respecting resolution, FPS, GOP, B-frames, profile, pixel format, color space,
 * and color range.
 */
export class VideoEncoder {
  private readonly hardware: HardwareEncoderManager;
  private readonly software: SoftwareEncoderManager;

  constructor(hardware: HardwareEncoderManager, software: SoftwareEncoderManager) {
    this.hardware = hardware;
    this.software = software;
  }

  buildArgs(encoderId: string, hardwareAccelerated: boolean, cfg: VideoEncodingConfig): string[] {
    const gop = Math.max(cfg.fps, cfg.fps * Math.max(1, Math.min(10, Math.round(cfg.keyframeIntervalSeconds))));
    const width = Math.max(320, Math.min(3840, Math.round(cfg.width)));
    const height = Math.max(180, Math.min(2160, Math.round(cfg.height)));
    const args: string[] = [
      '-vf',
      `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=fast_bilinear,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
      '-r',
      String(cfg.fps),
      '-vsync',
      'cfr',
      '-c:v',
      encoderId,
      '-pix_fmt',
      cfg.pixelFormat,
      '-g',
      String(gop),
      '-color_primaries',
      cfg.colorSpace === 'bt2020nc' ? 'bt2020' : cfg.colorSpace === 'bt601' ? 'smpte170m' : 'bt709',
      '-color_trc',
      cfg.colorSpace === 'bt2020nc' ? 'bt2020-10' : cfg.colorSpace === 'bt601' ? 'smpte170m' : 'bt709',
      '-colorspace',
      cfg.colorSpace === 'bt2020nc' ? 'bt2020nc' : cfg.colorSpace === 'bt601' ? 'smpte170m' : 'bt709',
      '-color_range',
      cfg.colorRange,
    ];

    if (cfg.codec === 'h264' && (encoderId === 'libx264' || encoderId.startsWith('h264_'))) {
      args.push('-profile:v', cfg.profile === 'main10' ? 'high' : cfg.profile);
    }
    if (cfg.bFrames >= 0 && (cfg.codec === 'h264' || cfg.codec === 'hevc') && cfg.profile !== 'baseline') {
      args.push('-bf', String(Math.min(4, Math.round(cfg.bFrames))));
    }

    const vendorArgs = hardwareAccelerated
      ? this.hardware.buildHardwareArgs(encoderId, cfg)
      : this.software.buildSoftwareArgs(encoderId, cfg);

    return [...args, ...vendorArgs];
  }
}
