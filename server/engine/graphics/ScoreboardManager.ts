/**
 * Phase 6: ScoreboardManager
 *
 * Strictly separates scoreboard match data (names, scores, period, timer,
 * added time, custom labels) from its visual design template ID so changing
 * themes never resets live match state.
 */

import type { GraphicsBus, ScoreboardData, ScoreboardState } from './types.ts';

export type ScoreboardSnapshot = ScoreboardState & {
  elapsedTimerMs: number;
  formattedTimer: string;
};

export class ScoreboardManager {
  private state: ScoreboardState;

  constructor() {
    const now = Date.now();
    this.state = {
      id: 'sb_main',
      name: 'Main Scoreboard',
      templateId: 'tpl_scoreboard_pro',
      data: {
        homeName: 'HOME',
        awayName: 'AWAY',
        homeScore: 0,
        awayScore: 0,
        periodLabel: '1ST HALF',
        addedTimeLabel: '',
        customLabel: '',
        timerRunning: false,
        timerDirection: 'up',
        timerBaseMs: 0,
        timerStartedAt: null,
      },
      previewVisible: false,
      programVisible: false,
      updatedAt: now,
    };
  }

  getState(nowMs: number = Date.now()): ScoreboardSnapshot {
    const elapsedTimerMs = this.getElapsedTimerMs(nowMs);
    return {
      ...this.state,
      data: { ...this.state.data },
      elapsedTimerMs,
      formattedTimer: formatMatchClock(elapsedTimerMs),
    };
  }

  getElapsedTimerMs(nowMs: number = Date.now()): number {
    const { timerBaseMs, timerRunning, timerStartedAt, timerDirection } = this.state.data;
    if (!timerRunning || timerStartedAt === null) {
      return Math.max(0, Math.round(timerBaseMs));
    }
    const delta = Math.max(0, nowMs - timerStartedAt);
    if (timerDirection === 'down') {
      return Math.max(0, Math.round(timerBaseMs - delta));
    }
    return Math.max(0, Math.round(timerBaseMs + delta));
  }

  setTemplate(templateId: string): ScoreboardSnapshot {
    if (!templateId.trim()) throw new Error('Template ID is required.');
    this.state.templateId = templateId.trim();
    this.state.updatedAt = Date.now();
    return this.getState();
  }

  updateData(patch: Partial<Omit<ScoreboardData, 'timerRunning' | 'timerStartedAt'>>): ScoreboardSnapshot {
    const next = { ...this.state.data };
    if (patch.homeName !== undefined) next.homeName = String(patch.homeName).slice(0, 32);
    if (patch.awayName !== undefined) next.awayName = String(patch.awayName).slice(0, 32);
    if (patch.homeLogoAssetId !== undefined) next.homeLogoAssetId = patch.homeLogoAssetId || undefined;
    if (patch.awayLogoAssetId !== undefined) next.awayLogoAssetId = patch.awayLogoAssetId || undefined;
    if (patch.homeScore !== undefined) next.homeScore = Math.max(0, Math.min(9999, Math.round(Number(patch.homeScore) || 0)));
    if (patch.awayScore !== undefined) next.awayScore = Math.max(0, Math.min(9999, Math.round(Number(patch.awayScore) || 0)));
    if (patch.periodLabel !== undefined) next.periodLabel = String(patch.periodLabel).slice(0, 32);
    if (patch.addedTimeLabel !== undefined) next.addedTimeLabel = String(patch.addedTimeLabel).slice(0, 16);
    if (patch.customLabel !== undefined) next.customLabel = String(patch.customLabel).slice(0, 48);
    if (patch.timerDirection === 'up' || patch.timerDirection === 'down') next.timerDirection = patch.timerDirection;
    if (patch.timerBaseMs !== undefined) next.timerBaseMs = Math.max(0, Math.round(Number(patch.timerBaseMs) || 0));
    this.state.data = next;
    this.state.updatedAt = Date.now();
    return this.getState();
  }

  adjustScore(side: 'home' | 'away', delta: number): ScoreboardSnapshot {
    const step = Math.round(delta);
    if (side === 'home') {
      this.state.data.homeScore = Math.max(0, Math.min(9999, this.state.data.homeScore + step));
    } else {
      this.state.data.awayScore = Math.max(0, Math.min(9999, this.state.data.awayScore + step));
    }
    this.state.updatedAt = Date.now();
    return this.getState();
  }

  startTimer(nowMs: number = Date.now()): ScoreboardSnapshot {
    if (!this.state.data.timerRunning) {
      this.state.data.timerRunning = true;
      this.state.data.timerStartedAt = nowMs;
      this.state.updatedAt = nowMs;
    }
    return this.getState(nowMs);
  }

  pauseTimer(nowMs: number = Date.now()): ScoreboardSnapshot {
    if (this.state.data.timerRunning) {
      this.state.data.timerBaseMs = this.getElapsedTimerMs(nowMs);
      this.state.data.timerRunning = false;
      this.state.data.timerStartedAt = null;
      this.state.updatedAt = nowMs;
    }
    return this.getState(nowMs);
  }

  resetTimer(baseMs: number = 0, nowMs: number = Date.now()): ScoreboardSnapshot {
    this.state.data.timerRunning = false;
    this.state.data.timerStartedAt = null;
    this.state.data.timerBaseMs = Math.max(0, Math.round(baseMs));
    this.state.updatedAt = nowMs;
    return this.getState(nowMs);
  }

  setBusVisible(bus: GraphicsBus, visible: boolean): ScoreboardSnapshot {
    if (bus === 'preview') this.state.previewVisible = visible;
    else this.state.programVisible = visible;
    this.state.updatedAt = Date.now();
    return this.getState();
  }
}

export function formatMatchClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
