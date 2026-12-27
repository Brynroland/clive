export type ObsRecordingEncoderName = 'libx264' | 'h264_qsv' | 'h264_nvenc' | 'h264_amf';
export type ObsRecordingContainer = 'mkv' | 'mp4' | 'mov' | 'webm';
export type ObsRateControl = 'cbr' | 'icq' | 'cqp' | 'crf';
export type ObsTargetUsage = 'tu1' | 'tu2' | 'tu3' | 'tu4' | 'tu5' | 'tu6' | 'tu7';
export type ObsProfile = 'baseline' | 'main' | 'high';
export type ObsLatency = 'normal' | 'low';
export type ObsPresetMode = 'obs-reference' | 'intelligent-quality' | 'automatic-performance';

export interface ObsRecordingEncoderOptions {
  inputPath: string;
  outputPath: string;
  format: ObsRecordingContainer;
  presetMode: ObsPresetMode;
  encoderName: ObsRecordingEncoderName;
  rateControl: ObsRateControl;
  bitrateKbps: number;
  qualityLevel: number;
  targetUsage: ObsTargetUsage;
  profile: ObsProfile;
  keyframeSeconds: number;
  latency: ObsLatency;
  bFrames: number;
  audioTrack: number;
  audioBitrateKbps: number;
  width: number;
  height: number;
  fps: 30 | 60;
  /** Keep scene-cut adaptive keyframes enabled for local recordings (OBS default). */
  allowSceneCuts?: boolean;
  /** Optional ceiling (kbps) to prevent runaway file size on CRF/CQP recordings. */
  maxBitrateKbps?: number;
  /** Optional crash-safe fragmented MP4 moov flags (for power-loss resilience). */
  fragmentedMp4?: boolean;
  /** Optional duration in seconds for automatic segment splitting (0 = disabled). */
  splitByDurationSeconds?: number;
}

const QSV_PRESET_BY_TARGET_USAGE: Record<ObsTargetUsage, string> = {
  // Intel QSV spec: TU1 = highest quality / slowest, TU4 = balanced, TU7 = fastest.
  tu1: 'veryslow',
  tu2: 'slower',
  tu3: 'slow',
  tu4: 'medium',
  tu5: 'fast',
  tu6: 'faster',
  tu7: 'veryfast',
};

const NVENC_PRESET_BY_TARGET_USAGE: Record<ObsTargetUsage, string> = {
  tu1: 'p7',
  tu2: 'p6',
  tu3: 'p5',
  tu4: 'p4',
  tu5: 'p3',
  tu6: 'p2',
  tu7: 'p1',
};

const AMF_QUALITY_BY_TARGET_USAGE: Record<ObsTargetUsage, 'quality' | 'balanced' | 'speed'> = {
  tu1: 'quality',
  tu2: 'quality',
  tu3: 'balanced',
  tu4: 'balanced',
  tu5: 'balanced',
  tu6: 'speed',
  tu7: 'speed',
};

export function selectRecordingEncoder(
  requested: string,
  available: { software: boolean; nvenc: boolean; qsv: boolean; amf: boolean }
): ObsRecordingEncoderName {
  if (requested === 'qsv' && available.qsv) return 'h264_qsv';
  if (requested === 'nvenc' && available.nvenc) return 'h264_nvenc';
  if (requested === 'amf' && available.amf) return 'h264_amf';
  if (requested === 'x264' || requested === 'software') return 'libx264';
  if (requested === 'auto') {
    if (available.nvenc) return 'h264_nvenc';
    if (available.qsv) return 'h264_qsv';
    if (available.amf) return 'h264_amf';
  }
  return 'libx264';
}

export function shouldStreamCopyRecording(options: {
  targetFormat: ObsRecordingContainer;
  sourceContentType: string;
  remuxOnly: boolean;
}): boolean {
  if (options.remuxOnly) return true;
  if (options.targetFormat === 'mkv') {
    return (
      options.sourceContentType.includes('matroska') ||
      options.sourceContentType.includes('mkv')
    );
  }
  if (options.targetFormat === 'mp4') {
    // Only skip re-encoding if explicitly remuxing an already-encoded MP4.
    return false;
  }
  return options.sourceContentType.includes('webm');
}

export function resolveRecordingDimensions(resolution: string): { width: number; height: number } {
  switch (resolution) {
    case '1920x1080':
      return { width: 1920, height: 1080 };
    case '854x480':
      return { width: 854, height: 480 };
    case '640x360':
      return { width: 640, height: 360 };
    case '1280x720':
    default:
      return { width: 1280, height: 720 };
  }
}

export function buildObsRemuxArgs(
  inputPath: string,
  outputPath: string,
  format: ObsRecordingContainer,
  audioTrack = 1
): string[] {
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
    `0:a:${Math.max(0, audioTrack - 1)}?`,
    '-c',
    'copy',
  ];
  if (format === 'mp4' || format === 'mov') {
    args.push('-movflags', '+faststart');
  }
  args.push(outputPath);
  return args;
}

/**
 * Builds OBS-grade FFmpeg recording arguments tuned for maximum visual quality
 * per watt/cycle on low-CPU and low-GPU systems.
 *
 * Key OBS recording principles applied here:
 * - Quality-based rate control (CRF/ICQ/CQP) instead of fixed CBR whenever possible
 * - Adaptive scene-cut keyframes enabled (unlike live streaming's locked GOP)
 * - High Profile + CABAC + B-frames + yuv420p + explicit BT.709 color tags
 * - Accurate hardware encoder flags (no invalid -rc icq on QSV, no -b:v 0 on x264)
 * - Crash-safe MKV output or faststart MP4 output
 */
export function buildObsRecordingFfmpegArgs(options: ObsRecordingEncoderOptions): string[] {
  const {
    inputPath,
    outputPath,
    format,
    presetMode,
    encoderName,
    rateControl,
    bitrateKbps,
    qualityLevel,
    targetUsage,
    profile,
    keyframeSeconds,
    latency,
    bFrames,
    audioTrack,
    audioBitrateKbps,
    width,
    height,
    fps,
  } = options;

  const allowSceneCuts = options.allowSceneCuts ?? presetMode !== 'obs-reference';
  const gopFrames = Math.max(fps, fps * Math.max(1, Math.min(10, keyframeSeconds)));
  const safeQp = Math.max(1, Math.min(51, Math.round(qualityLevel)));
  const safeBitrate = Math.max(250, Math.min(100_000, Math.round(bitrateKbps)));
  const safeAudioBitrate = Math.max(64, Math.min(320, Math.round(audioBitrateKbps)));
  const safeBFrames = Math.max(0, Math.min(4, Math.round(bFrames)));
  const level = width >= 1920 || height >= 1920 || fps >= 60 ? '4.2' : '4.0';

  const isLivePipe = inputPath === 'pipe:0';
  const inputFlags = isLivePipe
    ? [
        '-fflags',
        '+genpts+discardcorrupt',
        '-probesize',
        '128k',
        '-analyzeduration',
        '1000000',
        '-thread_queue_size',
        '1024',
        '-i',
        inputPath,
      ]
    : ['-fflags', '+genpts+discardcorrupt', '-i', inputPath];

  if (format === 'webm') {
    const vp9Crf = Math.max(18, Math.min(40, safeQp + 10));
    const cpuUsed = presetMode === 'automatic-performance' ? '4' : '2';
    return [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      ...inputFlags,
      '-map',
      '0:v:0',
      '-map',
      `0:a:${Math.max(0, audioTrack - 1)}?`,
      '-vf',
      `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=${
        presetMode === 'automatic-performance' ? 'fast_bilinear' : 'bicubic'
      },pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
      '-r',
      String(fps),
      '-vsync',
      'cfr',
      '-c:v',
      'libvpx-vp9',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      String(vp9Crf),
      '-b:v',
      '0',
      '-row-mt',
      '1',
      '-deadline',
      'good',
      '-cpu-used',
      cpuUsed,
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-colorspace',
      'bt709',
      '-af',
      'aresample=async=1000:first_pts=0',
      '-c:a',
      'libopus',
      '-ar',
      '48000',
      '-b:a',
      `${safeAudioBitrate}k`,
      '-avoid_negative_ts',
      'make_zero',
      '-max_muxing_queue_size',
      '1024',
      outputPath,
    ];
  }

  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    ...inputFlags,
    '-map',
    '0:v:0',
    '-map',
    `0:a:${Math.max(0, audioTrack - 1)}?`,
    '-vf',
    `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=${
      presetMode === 'automatic-performance' ? 'fast_bilinear' : 'bicubic'
    },pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
    '-r',
    String(fps),
    '-vsync',
    'cfr',
    '-c:v',
    encoderName,
    '-pix_fmt',
    'yuv420p',
    '-profile:v',
    profile,
    '-g',
    String(gopFrames),
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-colorspace',
    'bt709',
    '-color_range',
    'tv',
  ];

  if (!allowSceneCuts) {
    args.push('-keyint_min', String(gopFrames), '-sc_threshold', '0');
  } else {
    args.push('-keyint_min', String(Math.max(15, Math.round(fps * 0.5))));
  }

  if (profile !== 'baseline' && safeBFrames > 0) {
    args.push('-bf', String(safeBFrames));
  }

  const isLowCpu = presetMode === 'automatic-performance' || latency === 'low';

  if (encoderName === 'libx264') {
    const x264Preset =
      presetMode === 'automatic-performance'
        ? 'veryfast'
        : presetMode === 'intelligent-quality'
        ? 'faster'
        : 'veryfast';

    args.push('-level:v', level, '-preset', x264Preset);
    if (profile !== 'baseline') {
      args.push('-coder', '1');
    }

    if (rateControl === 'cbr') {
      args.push(
        '-b:v',
        `${safeBitrate}k`,
        '-minrate',
        `${safeBitrate}k`,
        '-maxrate',
        `${safeBitrate}k`,
        '-bufsize',
        `${safeBitrate * 2}k`
      );
    } else {
      // Never pass `-b:v 0` to libx264; CRF controls quality directly.
      args.push('-crf', String(safeQp));
      if (options.maxBitrateKbps && options.maxBitrateKbps > 0) {
        const cap = Math.round(options.maxBitrateKbps);
        args.push('-maxrate', `${cap}k`, '-bufsize', `${cap * 2}k`);
      }
    }

    const refs = isLowCpu ? 1 : 2;
    const lookahead = isLowCpu ? 10 : 20;
    const scenecut = allowSceneCuts ? 40 : 0;
    const x264Params = [
      `scenecut=${scenecut}`,
      `rc-lookahead=${lookahead}`,
      `ref=${refs}`,
      'aq-mode=2',
      'aq-strength=0.9',
      'deblock=-1,-1',
      `b-adapt=${isLowCpu ? 1 : 2}`,
      ...(rateControl === 'cbr' ? ['nal-hrd=cbr', 'force-cfr=1'] : []),
    ].join(':');
    args.push('-threads', '0', '-x264-params', x264Params);
  } else if (encoderName === 'h264_qsv') {
    const qsvPreset = QSV_PRESET_BY_TARGET_USAGE[targetUsage] ?? 'medium';
    args.push('-preset', qsvPreset);

    if (rateControl === 'cbr') {
      args.push(
        '-b:v',
        `${safeBitrate}k`,
        '-maxrate',
        `${safeBitrate}k`,
        '-bufsize',
        `${safeBitrate * 2}k`,
        '-look_ahead',
        '0'
      );
    } else {
      // FFmpeg h264_qsv enables ICQ via `-global_quality` (there is no `-rc icq` flag).
      args.push('-global_quality', String(safeQp));
      if (latency !== 'low') {
        args.push('-look_ahead', '1', '-look_ahead_depth', isLowCpu ? '20' : '40', '-extbrc', '1');
      } else {
        args.push('-look_ahead', '0');
      }
    }
  } else if (encoderName === 'h264_nvenc') {
    const nvencPreset =
      presetMode === 'automatic-performance'
        ? 'p3'
        : presetMode === 'intelligent-quality'
        ? 'p5'
        : NVENC_PRESET_BY_TARGET_USAGE[targetUsage] ?? 'p4';
    args.push('-preset', nvencPreset, '-tune', latency === 'low' ? 'ull' : 'hq');

    if (rateControl === 'cbr') {
      args.push(
        '-rc',
        'cbr',
        '-b:v',
        `${safeBitrate}k`,
        '-minrate',
        `${safeBitrate}k`,
        '-maxrate',
        `${safeBitrate}k`,
        '-bufsize',
        `${safeBitrate * 2}k`
      );
    } else {
      args.push('-rc', 'constqp', '-qp', String(safeQp));
    }

    if (latency !== 'low') {
      args.push(
        '-multipass',
        'qres',
        '-rc-lookahead',
        isLowCpu ? '12' : '20',
        '-spatial-aq',
        '1',
        '-temporal-aq',
        '1',
        '-b_ref_mode',
        'middle'
      );
    }
  } else if (encoderName === 'h264_amf') {
    const amfQuality =
      presetMode === 'automatic-performance'
        ? 'speed'
        : presetMode === 'intelligent-quality'
        ? 'quality'
        : AMF_QUALITY_BY_TARGET_USAGE[targetUsage] ?? 'balanced';
    args.push('-usage', 'transcoding', '-quality', amfQuality);

    if (rateControl === 'cbr') {
      args.push(
        '-rc',
        'cbr',
        '-b:v',
        `${safeBitrate}k`,
        '-maxrate',
        `${safeBitrate}k`,
        '-bufsize',
        `${safeBitrate * 2}k`
      );
    } else {
      // AMF CQP uses per-frame quantizer flags rather than generic `-qp`.
      args.push(
        '-rc',
        'cqp',
        '-qp_i',
        String(safeQp),
        '-qp_p',
        String(safeQp),
        '-qp_b',
        String(Math.min(51, safeQp + 2))
      );
    }
  }

  args.push(
    '-af',
    'aresample=async=1000:first_pts=0',
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-b:a',
    `${safeAudioBitrate}k`,
    '-avoid_negative_ts',
    'make_zero',
    '-max_muxing_queue_size',
    '1024'
  );

  if (format === 'mp4' || format === 'mov') {
    if (options.fragmentedMp4 && format === 'mp4') {
      args.push('-movflags', '+frag_keyframe+empty_moov+default_base_moof');
    } else {
      args.push('-movflags', '+faststart');
    }
  }

  if (options.splitByDurationSeconds && options.splitByDurationSeconds >= 10) {
    args.push(
      '-f',
      'segment',
      '-segment_time',
      String(Math.round(options.splitByDurationSeconds)),
      '-reset_timestamps',
      '1'
    );
  }

  args.push(outputPath);
  return args;
}
