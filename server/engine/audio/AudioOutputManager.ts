import { clamp, type AudioOutputProfile } from './types.ts';

/**
 * Manages independent recording and streaming audio output configurations
 * (mono / stereo / multichannel, AAC, PCM s16le/s24le/f32le, Opus)
 * and builds single-resample FFmpeg encoding arguments.
 */
export class AudioOutputManager {
  private recordingProfile: AudioOutputProfile = {
    layout: 'stereo',
    channels: 2,
    sampleRate: 48000,
    codec: 'aac',
    bitrateKbps: 192,
  };

  private streamingProfile: AudioOutputProfile = {
    layout: 'stereo',
    channels: 2,
    sampleRate: 48000,
    codec: 'aac',
    bitrateKbps: 160,
  };

  getRecordingProfile(): AudioOutputProfile {
    return { ...this.recordingProfile };
  }

  getStreamingProfile(): AudioOutputProfile {
    return { ...this.streamingProfile };
  }

  updateRecordingProfile(patch: Partial<AudioOutputProfile>): AudioOutputProfile {
    this.recordingProfile = this.normalizeProfile(this.recordingProfile, patch);
    return this.getRecordingProfile();
  }

  updateStreamingProfile(patch: Partial<AudioOutputProfile>): AudioOutputProfile {
    this.streamingProfile = this.normalizeProfile(this.streamingProfile, patch);
    return this.getStreamingProfile();
  }

  buildFfmpegAudioArgs(profile: AudioOutputProfile): string[] {
    const args: string[] = ['-c:a', profile.codec];
    if (profile.codec === 'aac' || profile.codec === 'opus') {
      args.push('-b:a', `${clamp(Math.round(profile.bitrateKbps), 64, 512)}k`);
    }
    args.push('-ar', String(profile.sampleRate), '-ac', String(profile.channels));
    return args;
  }

  /**
   * Encodes stereo Float32Arrays to interleaved 16-bit PCM Buffer (little-endian)
   * for direct WAV/FFmpeg piping without intermediate resampling.
   */
  encodeInterleavedS16Le(left: Float32Array, right: Float32Array, mono = false): Buffer {
    const n = Math.min(left.length, right.length);
    const out = Buffer.allocUnsafe(n * (mono ? 2 : 4));
    for (let i = 0; i < n; i++) {
      if (mono) {
        const m = clamp(0.5 * (left[i] + right[i]), -1, 1);
        out.writeInt16LE(Math.round(m * 32767), i * 2);
      } else {
        const sL = clamp(left[i], -1, 1);
        const sR = clamp(right[i], -1, 1);
        out.writeInt16LE(Math.round(sL * 32767), i * 4);
        out.writeInt16LE(Math.round(sR * 32767), i * 4 + 2);
      }
    }
    return out;
  }

  private normalizeProfile(
    base: AudioOutputProfile,
    patch: Partial<AudioOutputProfile>
  ): AudioOutputProfile {
    const layout = patch.layout ?? base.layout;
    const channels: AudioOutputProfile['channels'] =
      layout === 'mono' ? 1 : layout === 'multichannel' ? (patch.channels === 6 ? 6 : 4) : 2;
    const sampleRate: 44100 | 48000 =
      (patch.sampleRate ?? base.sampleRate) === 44100 ? 44100 : 48000;
    const codec = patch.codec ?? base.codec;
    const bitrateKbps = clamp(Math.round(patch.bitrateKbps ?? base.bitrateKbps), 64, 512);
    return { layout, channels, sampleRate, codec, bitrateKbps };
  }
}
