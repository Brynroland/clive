import type {
  AudioBusId,
  AudioOutputTarget,
  AudioRoutingMatrix,
} from './types.ts';
import type { AudioBusManager } from './AudioBusManager.ts';

export const ALL_OUTPUT_TARGETS: AudioOutputTarget[] = [
  'program',
  'recording',
  'streaming',
  'monitoring',
  'aux1',
  'aux2',
];

/**
 * Routing matrix controlling which channels & buses feed Program, Recording,
 * Streaming, Monitoring, Auxiliary outputs, and independent recording tracks (1..6).
 * Changes apply dynamically in-memory with zero interruption to video capture.
 */
export class AudioRoutingManager {
  private readonly channelOutputs = new Map<string, Set<AudioOutputTarget>>();
  private readonly channelTracks = new Map<string, Set<number>>();
  private readonly busManager: AudioBusManager;

  constructor(busManager: AudioBusManager) {
    this.busManager = busManager;
  }

  ensureChannel(
    channelId: string,
    defaultOutputs: AudioOutputTarget[] = ['program', 'recording', 'streaming'],
    defaultTracks: number[] = [1]
  ): void {
    if (!this.channelOutputs.has(channelId)) {
      this.channelOutputs.set(channelId, new Set(defaultOutputs));
    }
    if (!this.channelTracks.has(channelId)) {
      this.channelTracks.set(channelId, new Set(defaultTracks));
    }
  }

  removeChannel(channelId: string): void {
    this.channelOutputs.delete(channelId);
    this.channelTracks.delete(channelId);
  }

  setChannelOutputs(channelId: string, targets: AudioOutputTarget[]): AudioOutputTarget[] {
    const valid = targets.filter((t) => ALL_OUTPUT_TARGETS.includes(t));
    this.channelOutputs.set(channelId, new Set(valid));
    return Array.from(this.channelOutputs.get(channelId)!);
  }

  getChannelOutputs(channelId: string): AudioOutputTarget[] {
    return Array.from(this.channelOutputs.get(channelId) ?? []);
  }

  setChannelTracks(channelId: string, tracks: number[]): number[] {
    const valid = tracks
      .map((t) => Math.round(t))
      .filter((t) => t >= 1 && t <= 6);
    this.channelTracks.set(channelId, new Set(valid));
    return Array.from(this.channelTracks.get(channelId)!).sort((a, b) => a - b);
  }

  getChannelTracks(channelId: string): number[] {
    return Array.from(this.channelTracks.get(channelId) ?? []).sort((a, b) => a - b);
  }

  setBusOutputs(busId: AudioBusId, targets: AudioOutputTarget[]): AudioOutputTarget[] {
    const valid = targets.filter((t) => ALL_OUTPUT_TARGETS.includes(t));
    return this.busManager.setOutputTargets(busId, valid).outputTargets;
  }

  getMatrix(): AudioRoutingMatrix {
    const chOut: Record<string, AudioOutputTarget[]> = {};
    for (const [id, set] of this.channelOutputs.entries()) {
      chOut[id] = Array.from(set);
    }
    const chTracks: Record<string, number[]> = {};
    for (const [id, set] of this.channelTracks.entries()) {
      chTracks[id] = Array.from(set).sort((a, b) => a - b);
    }
    const busOut = {} as Record<AudioBusId, AudioOutputTarget[]>;
    for (const bus of this.busManager.list()) {
      busOut[bus.id] = [...bus.outputTargets];
    }
    return {
      channelOutputs: chOut,
      channelTracks: chTracks,
      busOutputs: busOut,
    };
  }
}
