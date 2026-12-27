import { runFfmpegJob } from '../../mediaEngine.ts';
import type { AudioCodec, OutputContainer, VideoCodec } from './types.ts';

export interface ContainerCompatibilityResult {
  ok: boolean;
  reason: string | null;
  warnings: string[];
}

/**
 * Validates container/codec combinations and performs real lossless FFmpeg
 * stream-copy remuxing (`-c copy`, never renaming extensions or byte-copying).
 */
export class MuxerManager {
  private readonly ffmpegBin: string;

  constructor(ffmpegBin = 'ffmpeg') {
    this.ffmpegBin = ffmpegBin;
  }

  validateCompatibility(
    container: OutputContainer,
    videoCodec: VideoCodec,
    audioCodecs: AudioCodec[]
  ): ContainerCompatibilityResult {
    const warnings: string[] = [];

    if (container === 'flv') {
      if (videoCodec !== 'h264') {
        return { ok: false, reason: 'FLV container supports H.264 video only in standard RTMP workflows.', warnings };
      }
      if (audioCodecs.some((c) => c !== 'aac')) {
        return { ok: false, reason: 'FLV container requires AAC audio.', warnings };
      }
    }

    if (container === 'mp4') {
      if (audioCodecs.includes('pcm_s16le')) {
        return { ok: false, reason: 'MP4 does not safely support uncompressed PCM audio; use MKV or MOV.', warnings };
      }
      warnings.push('Recording directly to MP4 risks file corruption on sudden power loss. MKV + auto-remux is safer.');
    }

    if (container === 'mov' && videoCodec === 'av1') {
      return { ok: false, reason: 'AV1 inside MOV has poor player compatibility; choose MKV or MP4.', warnings };
    }

    return { ok: true, reason: null, warnings };
  }

  buildMuxerFlags(container: OutputContainer): string[] {
    if (container === 'mp4' || container === 'mov') {
      return ['-movflags', '+faststart', '-avoid_negative_ts', 'make_zero', '-max_muxing_queue_size', '1024'];
    }
    if (container === 'flv') {
      return ['-f', 'flv', '-avoid_negative_ts', 'make_zero', '-max_muxing_queue_size', '1024'];
    }
    return ['-avoid_negative_ts', 'make_zero', '-max_muxing_queue_size', '1024'];
  }

  async remuxLossless(
    inputPath: string,
    outputPath: string,
    targetContainer: 'mkv' | 'mp4' | 'mov'
  ): Promise<{ ok: boolean; stderr: string }> {
    const args = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-fflags',
      '+genpts',
      '-i',
      inputPath,
      '-map',
      '0:v:0',
      '-map',
      '0:a?',
      '-c',
      'copy',
      ...(targetContainer === 'mp4' || targetContainer === 'mov' ? ['-movflags', '+faststart'] : []),
      outputPath,
    ];
    const res = await runFfmpegJob(this.ffmpegBin, args, 120_000);
    return { ok: res.ok, stderr: res.stderr };
  }
}
