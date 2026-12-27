/**
 * Phase 7: MediaPlaylistManager
 *
 * Manages video/audio playback playlists with loop, auto-advance, pause/resume/
 * stop, and single-shot deduplicated `playback-completed` notifications so a
 * finished clip never fires duplicate scene transitions.
 */

import crypto from 'node:crypto';
import type { MediaPlaylistItem, MediaPlaylistState } from './../scenes/types.ts';

export class MediaPlaylistManager {
  private state: MediaPlaylistState;

  constructor(initial?: MediaPlaylistState | null) {
    if (initial && Array.isArray(initial.items)) {
      this.state = {
        ...initial,
        items: initial.items.map((i) => ({ ...i })),
      };
    } else {
      this.state = {
        items: [],
        currentIndex: 0,
        status: 'stopped',
        loop: false,
        autoAdvance: true,
        playbackGeneration: 0,
        lastCompletedGeneration: -1,
        updatedAt: Date.now(),
      };
    }
  }

  getState(): MediaPlaylistState {
    return {
      ...this.state,
      items: this.state.items.map((i) => ({ ...i })),
    };
  }

  addItem(input: Omit<MediaPlaylistItem, 'id' | 'order'>): MediaPlaylistItem {
    const item: MediaPlaylistItem = {
      ...input,
      id: `mp_${crypto.randomBytes(4).toString('hex')}`,
      order: this.state.items.length,
    };
    this.state.items.push(item);
    this.state.updatedAt = Date.now();
    return { ...item };
  }

  removeItem(id: string): boolean {
    const before = this.state.items.length;
    this.state.items = this.state.items.filter((i) => i.id !== id);
    this.state.items.forEach((i, idx) => {
      i.order = idx;
    });
    if (this.state.currentIndex >= this.state.items.length) {
      this.state.currentIndex = Math.max(0, this.state.items.length - 1);
    }
    this.state.updatedAt = Date.now();
    return this.state.items.length !== before;
  }

  setOptions(patch: { loop?: boolean; autoAdvance?: boolean }): MediaPlaylistState {
    if (patch.loop !== undefined) this.state.loop = Boolean(patch.loop);
    if (patch.autoAdvance !== undefined) this.state.autoAdvance = Boolean(patch.autoAdvance);
    this.state.updatedAt = Date.now();
    return this.getState();
  }

  play(index?: number): MediaPlaylistItem | null {
    if (this.state.items.length === 0) return null;
    if (index !== undefined && index >= 0 && index < this.state.items.length) {
      this.state.currentIndex = index;
    }
    this.state.status = 'playing';
    this.state.playbackGeneration++;
    this.state.updatedAt = Date.now();
    return { ...this.state.items[this.state.currentIndex] };
  }

  pause(): MediaPlaylistState {
    if (this.state.status === 'playing') {
      this.state.status = 'paused';
      this.state.updatedAt = Date.now();
    }
    return this.getState();
  }

  resume(): MediaPlaylistState {
    if (this.state.status === 'paused') {
      this.state.status = 'playing';
      this.state.updatedAt = Date.now();
    }
    return this.getState();
  }

  stop(): MediaPlaylistState {
    this.state.status = 'stopped';
    this.state.updatedAt = Date.now();
    return this.getState();
  }

  /**
   * Reliable deduplicated completion handler: returns the completed item and
   * optional next item ONLY ONCE per `playbackGeneration`.
   */
  notifyCompleted(generation: number): {
    accepted: boolean;
    completedItem: MediaPlaylistItem | null;
    nextItem: MediaPlaylistItem | null;
    nextSceneId: string | null;
  } {
    if (generation <= this.state.lastCompletedGeneration || generation !== this.state.playbackGeneration) {
      return { accepted: false, completedItem: null, nextItem: null, nextSceneId: null };
    }
    this.state.lastCompletedGeneration = generation;
    const completed = this.state.items[this.state.currentIndex] ?? null;
    const nextSceneId = completed?.nextSceneId ?? null;
    let nextItem: MediaPlaylistItem | null = null;

    if (this.state.autoAdvance && this.state.items.length > 0) {
      const nextIdx = this.state.currentIndex + 1;
      if (nextIdx < this.state.items.length) {
        this.state.currentIndex = nextIdx;
        nextItem = this.play(nextIdx);
      } else if (this.state.loop) {
        this.state.currentIndex = 0;
        nextItem = this.play(0);
      } else {
        this.state.status = 'stopped';
      }
    } else {
      this.state.status = 'stopped';
    }
    this.state.updatedAt = Date.now();
    return { accepted: true, completedItem: completed, nextItem, nextSceneId };
  }
}
