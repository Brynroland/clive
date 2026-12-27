import type { AudioTrackAssignment } from './types.ts';

/**
 * Builds multi-track FFmpeg audio mapping and encoding arguments while keeping
 * 48 kHz timestamp sync via `aresample=async=1000:first_pts=0`.
 */
export class AudioEncoder {
  buildArgs(tracks: AudioTrackAssignment[]): string[] {
    if (!tracks.length) {
      return ['-an'];
    }

    const args: string[] = [];
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      const srcIdx = Math.max(0, t.trackIndex - 1);
      args.push('-map', `0:a:${srcIdx}?`);
      args.push(`-c:a:${i}`, t.codec);
      if (t.codec === 'aac' || t.codec === 'opus') {
        args.push(`-b:a:${i}`, `${Math.max(64, Math.min(512, Math.round(t.bitrateKbps)))}k`);
      }
      args.push(`-ar:a:${i}`, String(t.sampleRate === 44100 ? 44100 : 48000));
      args.push(`-ac:a:${i}`, String(t.channels === 1 ? 1 : 2));
      if (t.label) {
        args.push(`-metadata:s:a:${i}`, `title=${t.label.slice(0, 48)}`);
      }
    }
    args.push('-af', 'aresample=async=1000:first_pts=0');
    return args;
  }
}
