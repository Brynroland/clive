import type { OutputPipeline } from '../encoding/OutputPipeline.ts';
import type { EncoderSelectionResult, VideoEncodingConfig } from '../encoding/types.ts';
import type { StreamDestinationRecord } from './types.ts';

/**
 * Builds real FFmpeg CBR FLV streaming encoder arguments by reusing Phase 4's
 * hardware-first detector and encoder builders (never duplicates Phase 4 logic).
 */
export class StreamEncoderManager {
  private readonly outputPipeline: OutputPipeline;

  constructor(outputPipeline: OutputPipeline) {
    this.outputPipeline = outputPipeline;
  }

  computeEncodingSignature(dest: StreamDestinationRecord): string {
    const p = dest.profile;
    return [
      p.videoCodec,
      dest.requestedEncoder,
      p.width,
      p.height,
      p.fps,
      p.rateControl,
      p.videoBitrateKbps,
      p.keyframeIntervalSeconds,
      p.profile,
      p.preset,
      p.audioCodec,
      p.audioBitrateKbps,
      p.audioSampleRate,
      p.audioChannels,
    ].join('|');
  }

  selectEncoder(dest: StreamDestinationRecord): EncoderSelectionResult {
    const videoConfig = this.toVideoEncodingConfig(dest);
    return this.outputPipeline.selectEncoder(videoConfig);
  }

  buildFfmpegArgs(options: {
    dest: StreamDestinationRecord;
    inputPath: string;
    targetUrl: string;
    selection: EncoderSelectionResult;
    realtime?: boolean;
  }): string[] {
    const { dest, inputPath, targetUrl, selection } = options;
    const p = dest.profile;
    const videoConfig = this.toVideoEncodingConfig(dest);
    const isPipe = inputPath === 'pipe:0';

    const args: string[] = [
      '-hide_banner',
      '-loglevel',
      'warning',
      '-stats',
      '-fflags',
      '+genpts+discardcorrupt',
      ...(options.realtime && !isPipe ? ['-re'] : []),
      ...(isPipe ? ['-probesize', '128k', '-analyzeduration', '1000000', '-thread_queue_size', '1024'] : []),
      '-i',
      inputPath,
      '-map',
      '0:v:0',
      ...this.outputPipeline.videoEncoder.buildArgs(
        selection.encoderId,
        selection.hardwareAccelerated,
        videoConfig
      ),
      ...this.outputPipeline.audioEncoder.buildArgs([
        {
          trackIndex: 1,
          label: 'Stream Master',
          sourceBus: 'master',
          codec: 'aac',
          sampleRate: p.audioSampleRate,
          channels: p.audioChannels,
          bitrateKbps: p.audioBitrateKbps,
        },
      ]),
      '-flvflags',
      'no_duration_filesize',
      '-f',
      'flv',
      targetUrl,
    ];

    return args;
  }

  private toVideoEncodingConfig(dest: StreamDestinationRecord): VideoEncodingConfig {
    const p = dest.profile;
    return {
      codec: p.videoCodec,
      requestedEncoder: dest.requestedEncoder || 'auto',
      preset: p.preset,
      width: p.width,
      height: p.height,
      fps: p.fps,
      rateControl: p.rateControl,
      bitrateKbps: p.videoBitrateKbps,
      maxBitrateKbps: p.videoBitrateKbps,
      qualityLevel: 23,
      keyframeIntervalSeconds: p.keyframeIntervalSeconds,
      profile: p.profile,
      bFrames: p.fps === 60 ? 2 : 2,
      lookahead: false,
      lookaheadFrames: 0,
      multipass: false,
      pixelFormat: 'yuv420p',
      colorSpace: 'bt709',
      colorRange: 'tv',
    };
  }
}
