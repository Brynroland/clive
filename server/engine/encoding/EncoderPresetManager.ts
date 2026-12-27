import type { EncoderPresetDefinition, EncoderPresetId } from './types.ts';

export const ENCODER_PRESETS: Record<EncoderPresetId, EncoderPresetDefinition> = {
  performance: {
    id: 'performance',
    label: 'Performance',
    description: 'Minimal CPU/GPU load for older laptops or multi-camera productions.',
    x264Preset: 'ultrafast',
    nvencPreset: 'p2',
    qsvPreset: 'veryfast',
    amfQuality: 'speed',
    rateControl: 'crf',
    crfOrQp: 24,
    bitrateKbps1080p: 4500,
    bFrames: 0,
    lookaheadFrames: 0,
    profile: 'main',
    multipass: false,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Recommended OBS-style balance of visual clarity and smooth encoding.',
    x264Preset: 'veryfast',
    nvencPreset: 'p4',
    qsvPreset: 'medium',
    amfQuality: 'balanced',
    rateControl: 'crf',
    crfOrQp: 20,
    bitrateKbps1080p: 6500,
    bFrames: 2,
    lookaheadFrames: 12,
    profile: 'high',
    multipass: false,
  },
  quality: {
    id: 'quality',
    label: 'Quality',
    description: 'Sharper detail and cleaner dark sanctuary scenes at higher compute cost.',
    x264Preset: 'faster',
    nvencPreset: 'p5',
    qsvPreset: 'slow',
    amfQuality: 'quality',
    rateControl: 'crf',
    crfOrQp: 18,
    bitrateKbps1080p: 9000,
    bFrames: 2,
    lookaheadFrames: 20,
    profile: 'high',
    multipass: true,
  },
  'max-quality': {
    id: 'max-quality',
    label: 'Maximum Quality',
    description: 'Archival master quality with deeper lookahead and 3 B-frames.',
    x264Preset: 'fast',
    nvencPreset: 'p7',
    qsvPreset: 'slower',
    amfQuality: 'quality',
    rateControl: 'crf',
    crfOrQp: 16,
    bitrateKbps1080p: 14000,
    bFrames: 3,
    lookaheadFrames: 32,
    profile: 'high',
    multipass: true,
  },
  custom: {
    id: 'custom',
    label: 'Custom',
    description: 'User-defined codec, rate control, profile, B-frames, and color pipeline.',
    x264Preset: 'veryfast',
    nvencPreset: 'p4',
    qsvPreset: 'medium',
    amfQuality: 'balanced',
    rateControl: 'crf',
    crfOrQp: 20,
    bitrateKbps1080p: 6500,
    bFrames: 2,
    lookaheadFrames: 12,
    profile: 'high',
    multipass: false,
  },
};

export class EncoderPresetManager {
  listPresets(): EncoderPresetDefinition[] {
    return Object.values(ENCODER_PRESETS).map((p) => ({ ...p }));
  }

  getPreset(id: EncoderPresetId): EncoderPresetDefinition {
    return { ...(ENCODER_PRESETS[id] ?? ENCODER_PRESETS.balanced) };
  }
}
