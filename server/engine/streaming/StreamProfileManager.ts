import type { PlatformLimits, StreamProfile, StreamProfilePresetId } from './types.ts';

export const STREAM_PROFILES: Record<StreamProfilePresetId, StreamProfile> = {
  '720p30': {
    id: '720p30',
    label: '720p 30fps',
    description: 'Reliable low-bandwidth HD stream for standard church broadband.',
    videoCodec: 'h264',
    width: 1280,
    height: 720,
    fps: 30,
    videoBitrateKbps: 3000,
    rateControl: 'cbr',
    keyframeIntervalSeconds: 2,
    profile: 'main',
    preset: 'performance',
    audioCodec: 'aac',
    audioBitrateKbps: 128,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
  '720p60': {
    id: '720p60',
    label: '720p 60fps',
    description: 'Smooth motion at moderate bitrate.',
    videoCodec: 'h264',
    width: 1280,
    height: 720,
    fps: 60,
    videoBitrateKbps: 4500,
    rateControl: 'cbr',
    keyframeIntervalSeconds: 2,
    profile: 'high',
    preset: 'balanced',
    audioCodec: 'aac',
    audioBitrateKbps: 160,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
  '1080p30': {
    id: '1080p30',
    label: '1080p 30fps',
    description: 'Recommended broadcast quality for worship services and sermons.',
    videoCodec: 'h264',
    width: 1920,
    height: 1080,
    fps: 30,
    videoBitrateKbps: 4500,
    rateControl: 'cbr',
    keyframeIntervalSeconds: 2,
    profile: 'high',
    preset: 'balanced',
    audioCodec: 'aac',
    audioBitrateKbps: 160,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
  '1080p60': {
    id: '1080p60',
    label: '1080p 60fps',
    description: 'Full HD high-motion streaming (6,000–8,000 kbps recommended).',
    videoCodec: 'h264',
    width: 1920,
    height: 1080,
    fps: 60,
    videoBitrateKbps: 6000,
    rateControl: 'cbr',
    keyframeIntervalSeconds: 2,
    profile: 'high',
    preset: 'balanced',
    audioCodec: 'aac',
    audioBitrateKbps: 160,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
  '1440p60': {
    id: '1440p60',
    label: '1440p 60fps',
    description: 'High-bitrate QHD streaming for supported platforms (YouTube/Custom).',
    videoCodec: 'h264',
    width: 2560,
    height: 1440,
    fps: 60,
    videoBitrateKbps: 12000,
    rateControl: 'cbr',
    keyframeIntervalSeconds: 2,
    profile: 'high',
    preset: 'quality',
    audioCodec: 'aac',
    audioBitrateKbps: 192,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
  '4k60': {
    id: '4k60',
    label: '4K 60fps',
    description: 'Ultra HD streaming for high-uplink YouTube/Custom pipelines only.',
    videoCodec: 'h264',
    width: 3840,
    height: 2160,
    fps: 60,
    videoBitrateKbps: 20000,
    rateControl: 'cbr',
    keyframeIntervalSeconds: 2,
    profile: 'high',
    preset: 'quality',
    audioCodec: 'aac',
    audioBitrateKbps: 192,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
  custom: {
    id: 'custom',
    label: 'Custom',
    description: 'Fully user-defined streaming video and audio parameters.',
    videoCodec: 'h264',
    width: 1920,
    height: 1080,
    fps: 30,
    videoBitrateKbps: 4500,
    rateControl: 'cbr',
    keyframeIntervalSeconds: 2,
    profile: 'high',
    preset: 'balanced',
    audioCodec: 'aac',
    audioBitrateKbps: 160,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
};

export class StreamProfileManager {
  listProfiles(): StreamProfile[] {
    return Object.values(STREAM_PROFILES).map((p) => ({ ...p }));
  }

  getProfile(id: StreamProfilePresetId): StreamProfile {
    return { ...(STREAM_PROFILES[id] ?? STREAM_PROFILES['1080p30']) };
  }

  validateAgainstPlatform(profile: StreamProfile, limits: PlatformLimits): { ok: boolean; errors: string[]; warnings: string[] } {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!limits.supportedCodecs.includes(profile.videoCodec)) {
      errors.push(`${limits.label} does not support ${profile.videoCodec.toUpperCase()} on this ingest path.`);
    }
    if (profile.width > limits.maxWidth || profile.height > limits.maxHeight) {
      errors.push(`${limits.label} max resolution is ${limits.maxWidth}×${limits.maxHeight} (selected ${profile.width}×${profile.height}).`);
    }
    if (profile.fps > limits.maxFps) {
      errors.push(`${limits.label} max frame rate is ${limits.maxFps} fps.`);
    }
    if (profile.videoBitrateKbps < limits.minVideoBitrateKbps) {
      warnings.push(`Bitrate ${profile.videoBitrateKbps} kbps is below ${limits.label}'s recommended minimum (${limits.minVideoBitrateKbps} kbps).`);
    }
    if (profile.videoBitrateKbps > limits.maxVideoBitrateKbps) {
      errors.push(`Bitrate ${profile.videoBitrateKbps} kbps exceeds ${limits.label}'s limit (${limits.maxVideoBitrateKbps} kbps).`);
    }
    if (profile.keyframeIntervalSeconds !== limits.recommendedKeyframeSeconds) {
      warnings.push(`${limits.label} recommends a ${limits.recommendedKeyframeSeconds}-second keyframe interval.`);
    }
    if (profile.rateControl !== 'cbr') {
      warnings.push('Live streaming platforms strongly recommend CBR rate control for stable ingest.');
    }

    return { ok: errors.length === 0, errors, warnings };
  }
}
