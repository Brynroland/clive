import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OBS_REFERENCE_RECORDING_CONFIG,
  createIntelligentQualityConfig,
  createAutomaticPerformanceConfig,
  restoreRecordingConfiguration,
} from './recordingPreset';

test('OBS reference preset preserves the proven recording values', () => {
  assert.deepEqual(OBS_REFERENCE_RECORDING_CONFIG, {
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
  });
});

test('restores legacy OBS defaults to the verified quality settings', () => {
  const config = restoreRecordingConfiguration({
    ...OBS_REFERENCE_RECORDING_CONFIG,
    resolution: '1280x720',
    audioBitrateKbps: 192,
  });
  assert.equal(config.resolution, '1920x1080');
  assert.equal(config.audioBitrateKbps, 160);

  const customized = restoreRecordingConfiguration({
    ...OBS_REFERENCE_RECORDING_CONFIG,
    resolution: '1280x720',
  });
  assert.equal(customized.resolution, '1280x720');
});

test('intelligent quality selects encoder-specific quality rate control', () => {
  assert.equal(createIntelligentQualityConfig('qsv').rateControl, 'icq');
  assert.equal(createIntelligentQualityConfig('nvenc').rateControl, 'cqp');
  assert.equal(createIntelligentQualityConfig('x264').rateControl, 'crf');
});

test('automatic performance applies measured resolution and workload', () => {
  const config = createAutomaticPerformanceConfig(
    { recordResolution: '1920x1080', recordBitrateKbps: 8000 },
    'qsv'
  );
  assert.equal(config.resolution, '1920x1080');
  assert.equal(config.bitrateKbps, 8000);
  assert.equal(config.encodingWorkload, 'balanced');
});
