import {
  FLOOR_DB,
  MAX_DB,
  clamp,
  createEmptyMeter,
  type AudioBusConfig,
  type AudioBusId,
  type AudioFilterNodeConfig,
  type AudioMeterSnapshot,
  type AudioOutputTarget,
} from './types.ts';

export const STANDARD_BUS_IDS: AudioBusId[] = ['master', 'mic', 'music', 'media', 'aux1', 'aux2'];

const BUS_LABELS: Record<AudioBusId, string> = {
  master: 'Master Bus',
  mic: 'Mic Bus',
  music: 'Music Bus',
  media: 'Media Bus',
  aux1: 'Auxiliary Bus 1',
  aux2: 'Auxiliary Bus 2',
};

/**
 * Manages the 6 independent broadcast audio buses with DFS cycle detection
 * to guarantee circular bus-to-bus routing can never create a feedback loop.
 */
export class AudioBusManager {
  private readonly buses = new Map<AudioBusId, AudioBusConfig>();

  constructor() {
    for (const id of STANDARD_BUS_IDS) {
      const defaultTargets: AudioOutputTarget[] =
        id === 'master'
          ? ['program', 'recording', 'streaming']
          : id === 'aux1'
          ? ['aux1']
          : id === 'aux2'
          ? ['aux2']
          : [];
      const defaultFeeds: AudioBusId[] =
        id === 'mic' || id === 'music' || id === 'media' ? ['master'] : [];

      this.buses.set(id, {
        id,
        label: BUS_LABELS[id],
        volumeDb: 0,
        muted: false,
        filters: [],
        outputTargets: defaultTargets,
        feedsBuses: defaultFeeds,
        meter: createEmptyMeter(),
      });
    }
  }

  list(): AudioBusConfig[] {
    return STANDARD_BUS_IDS.map((id) => this.clone(this.buses.get(id)!));
  }

  get(id: AudioBusId): AudioBusConfig | null {
    const b = this.buses.get(id);
    return b ? this.clone(b) : null;
  }

  getInternal(id: AudioBusId): AudioBusConfig | undefined {
    return this.buses.get(id);
  }

  setVolumeDb(id: AudioBusId, volumeDb: number): AudioBusConfig {
    const b = this.buses.get(id);
    if (!b) throw new Error(`Unknown audio bus: ${id}`);
    b.volumeDb = clamp(volumeDb, FLOOR_DB, MAX_DB);
    return this.clone(b);
  }

  setMuted(id: AudioBusId, muted: boolean): AudioBusConfig {
    const b = this.buses.get(id);
    if (!b) throw new Error(`Unknown audio bus: ${id}`);
    b.muted = Boolean(muted);
    return this.clone(b);
  }

  setFilters(id: AudioBusId, filters: AudioFilterNodeConfig[]): AudioBusConfig {
    const b = this.buses.get(id);
    if (!b) throw new Error(`Unknown audio bus: ${id}`);
    b.filters = filters.map((f) => ({ ...f, params: structuredClone(f.params) }));
    return this.clone(b);
  }

  setOutputTargets(id: AudioBusId, targets: AudioOutputTarget[]): AudioBusConfig {
    const b = this.buses.get(id);
    if (!b) throw new Error(`Unknown audio bus: ${id}`);
    b.outputTargets = Array.from(new Set(targets));
    return this.clone(b);
  }

  wouldCreateCycle(sourceBusId: AudioBusId, targetBusId: AudioBusId): boolean {
    if (sourceBusId === targetBusId) return true;
    const visited = new Set<AudioBusId>();
    const stack: AudioBusId[] = [targetBusId];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === sourceBusId) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      const bus = this.buses.get(current);
      if (!bus) continue;
      for (const next of bus.feedsBuses) {
        if (!visited.has(next)) stack.push(next);
      }
    }
    return false;
  }

  setBusFeeds(sourceBusId: AudioBusId, feedsBuses: AudioBusId[]): AudioBusConfig {
    const b = this.buses.get(sourceBusId);
    if (!b) throw new Error(`Unknown audio bus: ${sourceBusId}`);
    const unique = Array.from(new Set(feedsBuses)).filter((id) => this.buses.has(id));
    for (const target of unique) {
      if (this.wouldCreateCycle(sourceBusId, target)) {
        throw new Error(`Circular audio routing blocked: ${sourceBusId} -> ${target} would create a feedback loop.`);
      }
    }
    b.feedsBuses = unique;
    return this.clone(b);
  }

  /**
   * Returns buses ordered from upstream (sources) to downstream (master/outputs).
   */
  getProcessingOrder(): AudioBusId[] {
    const visited = new Set<AudioBusId>();
    const temp = new Set<AudioBusId>();
    const result: AudioBusId[] = [];

    const visit = (id: AudioBusId) => {
      if (visited.has(id) || temp.has(id)) return;
      temp.add(id);
      const b = this.buses.get(id);
      if (b) {
        for (const next of b.feedsBuses) {
          visit(next);
        }
      }
      temp.delete(id);
      visited.add(id);
      result.push(id);
    };

    for (const id of STANDARD_BUS_IDS) {
      visit(id);
    }
    // Reverse post-order so upstream buses run before the buses they feed
    return result.reverse();
  }

  updateMeter(id: AudioBusId, meter: AudioMeterSnapshot): void {
    const b = this.buses.get(id);
    if (b) b.meter = meter;
  }

  private clone(b: AudioBusConfig): AudioBusConfig {
    return {
      ...b,
      filters: b.filters.map((f) => ({ ...f, params: structuredClone(f.params) })),
      outputTargets: [...b.outputTargets],
      feedsBuses: [...b.feedsBuses],
      meter: { ...b.meter },
    };
  }
}
