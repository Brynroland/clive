import fs from 'node:fs';
import { probeMediaFile, runFfmpegJob } from '../../mediaEngine.ts';

export interface RecoveryReport {
  ok: boolean;
  inputPath: string;
  outputPath: string;
  playable: boolean;
  durationSeconds: number;
  message: string;
}

/**
 * Recovers truncated/interrupted MKV/MP4 recordings without re-encoding
 * using FFmpeg stream copy and error-tolerant demuxing.
 */
export class OutputRecoveryManager {
  private readonly ffmpegBin: string;
  private readonly ffprobeBin: string;

  constructor(ffmpegBin = 'ffmpeg', ffprobeBin = 'ffprobe') {
    this.ffmpegBin = ffmpegBin;
    this.ffprobeBin = ffprobeBin;
  }

  async recoverRecording(inputPath: string, outputPath: string): Promise<RecoveryReport> {
    if (!fs.existsSync(inputPath)) {
      return {
        ok: false,
        inputPath,
        outputPath,
        playable: false,
        durationSeconds: 0,
        message: 'Input recording file does not exist.',
      };
    }

    const args = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-err_detect',
      'ignore_err',
      '-fflags',
      '+genpts+discardcorrupt',
      '-i',
      inputPath,
      '-map',
      '0:v:0?',
      '-map',
      '0:a?',
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      outputPath,
    ];

    const res = await runFfmpegJob(this.ffmpegBin, args, 120_000);
    if (!res.ok || !fs.existsSync(outputPath)) {
      return {
        ok: false,
        inputPath,
        outputPath,
        playable: false,
        durationSeconds: 0,
        message: res.stderr.trim().slice(-240) || 'Recovery remux failed.',
      };
    }

    const probe = await probeMediaFile(this.ffprobeBin, outputPath);
    return {
      ok: probe.playable,
      inputPath,
      outputPath,
      playable: probe.playable,
      durationSeconds: probe.durationSeconds,
      message: probe.playable
        ? `Recovered playable file (${probe.durationSeconds.toFixed(1)}s).`
        : 'Recovery output could not be verified as playable.',
    };
  }
}
