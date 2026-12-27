import {
  RecordingConfiguration,
  RecordingEncoder,
  RecordingPresetMode,
  RecordingRateControl,
  RecordingResolution,
} from '../types/broadcast';

export const OBS_REFERENCE_RECORDING_CONFIG: RecordingConfiguration = {
  presetMode: 'obs-reference',
  encoder: 'qsv',
  rateControl: 'cbr',
  bitrateKbps: 5000,
  qualityLevel: 20,
  targetUsage: 'tu4',
  profile: 'high',
  keyframeIntervalSeconds: 2,
  latency: 'normal',
  bFrames: 3,
  format: 'mkv',
  audioTrack: 1,
  audioEncoder: 'ffmpeg-aac',
  audioBitrateKbps: 160,
  resolution: '1920x1080',
  fps: 30,
  automaticFileSplitting: false,
  previewQuality: 'high',
  encodingWorkload: 'balanced',
};

export function restoreRecordingConfiguration(
  saved: Partial<RecordingConfiguration> | null
): RecordingConfiguration {
  if (!saved) return { ...OBS_REFERENCE_RECORDING_CONFIG };

  if (
    saved.presetMode === 'obs-reference' &&
    saved.resolution === '1280x720' &&
    saved.audioBitrateKbps === 192
  ) {
    return { ...OBS_REFERENCE_RECORDING_CONFIG };
  }

  return { ...OBS_REFERENCE_RECORDING_CONFIG, ...saved };
}

export function createIntelligentQualityConfig(
  encoder: RecordingEncoder,
  resolution: RecordingResolution = '1280x720'
): RecordingConfiguration {
  const rateControl: RecordingRateControl =
    encoder === 'qsv' ? 'icq'
      : encoder === 'nvenc' ? 'cqp'
        : encoder === 'amf' ? 'cqp'
          : encoder === 'x264' ? 'crf'
            : 'icq';
  return {
    ...OBS_REFERENCE_RECORDING_CONFIG,
    presetMode: 'intelligent-quality',
    encoder,
    rateControl,
    qualityLevel: encoder === 'x264' ? 18 : 20,
    format: encoder === 'x264' ? 'mkv' : OBS_REFERENCE_RECORDING_CONFIG.format,
    resolution,
    previewQuality: 'high',
  };
}

export function createAutomaticPerformanceConfig(
  hardware: { recordResolution: RecordingResolution; recordBitrateKbps: number } | undefined,
  encoder: RecordingEncoder
): RecordingConfiguration {
  const resolution = hardware?.recordResolution ?? '1280x720';
  return {
    ...OBS_REFERENCE_RECORDING_CONFIG,
    presetMode: 'automatic-performance',
    encoder,
    rateControl: encoder === 'x264' ? 'crf' : encoder === 'nvenc' ? 'cqp' : encoder === 'qsv' ? 'icq' : 'cqp',
    bitrateKbps: hardware?.recordBitrateKbps ?? 5000,
    qualityLevel: 20,
    resolution,
    previewQuality: resolution === '1920x1080' ? 'balanced' : 'performance',
    encodingWorkload: resolution === '1920x1080' ? 'balanced' : 'low',
  };
}
