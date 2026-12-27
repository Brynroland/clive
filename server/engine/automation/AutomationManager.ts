/**
 * Phase 7: AutomationManager (Central Facade)
 *
 * Orchestrates all Phase 7 automation subsystems independently from React,
 * Electron rendering, and FFmpeg encoding loops. Persists collections, rules,
 * schedules, macros, and playlists atomically and reconciles missed schedules
 * safely on startup.
 */

import type { SceneStateManager } from '../scenes/SceneStateManager.ts';
import type { GraphicsManager } from '../graphics/GraphicsManager.ts';
import type { AudioMixer } from '../audio/AudioMixer.ts';
import type { RecordingManager } from '../RecordingManager.ts';
import { AutomationHistory } from './AutomationHistory.ts';
import { AutomationSafetyManager } from './AutomationSafetyManager.ts';
import { AutomationRuleManager } from './AutomationRuleManager.ts';
import { ScheduleManager } from './ScheduleManager.ts';
import { MacroEngine } from './MacroEngine.ts';
import { MediaPlaylistManager } from './MediaPlaylistManager.ts';
import { AutoCameraSwitcher } from './AutoCameraSwitcher.ts';
import { ActionExecutor } from './ActionExecutor.ts';
import { EventTriggerManager } from './EventTriggerManager.ts';
import { RemoteControlAuth } from './RemoteControlAuth.ts';
import type { AutomationSnapshot, MacroExecutionResult } from '../scenes/types.ts';

export class AutomationManager {
  readonly scenes: SceneStateManager;
  readonly history: AutomationHistory;
  readonly safety: AutomationSafetyManager;
  readonly rules: AutomationRuleManager;
  readonly schedules: ScheduleManager;
  readonly macros: MacroEngine;
  readonly playlist: MediaPlaylistManager;
  readonly autoSwitcher: AutoCameraSwitcher;
  readonly executor: ActionExecutor;
  readonly triggers: EventTriggerManager;
  readonly remoteAuth: RemoteControlAuth;

  private readonly graphics: GraphicsManager;
  private readonly recording: RecordingManager;
  private scheduleTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(deps: {
    scenes: SceneStateManager;
    graphics: GraphicsManager;
    audioMixer: AudioMixer;
    recording: RecordingManager;
    getIsLive?: () => boolean;
  }) {
    this.scenes = deps.scenes;
    this.graphics = deps.graphics;
    this.recording = deps.recording;

    const loaded = this.scenes.persistence.load();
    this.history = new AutomationHistory();
    this.safety = new AutomationSafetyManager(500);
    this.rules = new AutomationRuleManager(loaded?.rules);
    this.schedules = new ScheduleManager(loaded?.schedules);
    this.macros = new MacroEngine(loaded?.macros);
    this.playlist = new MediaPlaylistManager(loaded?.playlist);
    this.remoteAuth = new RemoteControlAuth();

    this.autoSwitcher = new AutoCameraSwitcher({
      initialConfig: loaded?.autoSwitchConfig ?? undefined,
      onSwitchScene: (sceneId, transitionType, durationMs, reason) => {
        const check = this.safety.canExecute('audio-switch');
        if (!check.allowed) {
          this.history.record('info', 'audio-switch', 'auto-switch:suppressed', check.reason ?? 'Blocked');
          return;
        }
        try {
          this.scenes.takeToProgram(sceneId, transitionType, durationMs, 'audio-switch');
          this.history.record('info', 'audio-switch', 'switch-scene-program', reason, { sceneId });
        } catch (err) {
          this.history.record('error', 'audio-switch', 'switch-scene-program', err instanceof Error ? err.message : 'Auto-switch failed');
        }
      },
    });

    this.executor = new ActionExecutor({
      scenes: this.scenes,
      graphics: this.graphics,
      audioMixer: this.audioMixerRef(deps.audioMixer),
      recording: this.recording,
      playlist: this.playlist,
      onRunMacro: async (macroId) => {
        await this.runMacro(macroId, 'macro');
      },
    });

    this.triggers = new EventTriggerManager({
      rules: this.rules,
      safety: this.safety,
      history: this.history,
      executor: this.executor,
      getContext: () => ({
        isLive: deps.getIsLive ? deps.getIsLive() : false,
        isRecording: this.recording.getStatus().state === 'recording',
        programSceneId: this.scenes.program.getSceneId(),
      }),
    });

    // Safe startup reconciliation: never auto-start missed live streams
    const missed = this.schedules.reconcileMissedOnStartup();
    if (missed.length > 0) {
      for (const s of missed) {
        this.history.record('warn', 'schedule', 'schedule:missed', `Marked missed schedule "${s.name}" safely after restart.`);
      }
    }

    // Lightweight 15s clock check for scheduled actions (no aggressive polling)
    this.scheduleTimer = setInterval(() => {
      void this.tickSchedules();
    }, 15_000);
    if (typeof this.scheduleTimer.unref === 'function') {
      this.scheduleTimer.unref();
    }
  }

  private audioMixerRef(m: AudioMixer): AudioMixer {
    return m;
  }

  async tickSchedules(nowMs: number = Date.now()): Promise<number> {
    if (this.disposed || this.safety.isPaused()) return 0;
    const due = this.schedules.collectDue(nowMs);
    let executed = 0;
    for (const s of due) {
      try {
        if (s.sceneId) {
          this.scenes.takeToProgram(s.sceneId, undefined, undefined, 'schedule');
        }
        if (s.graphicAction) {
          await this.executor.execute(s.graphicAction, 'schedule');
        }
        if (s.mediaAction) {
          await this.executor.execute(s.mediaAction, 'schedule');
        }
        executed++;
        this.history.record('info', 'schedule', 'schedule:execute', `Executed schedule "${s.name}".`, {
          scheduleId: s.id,
        });
      } catch (err) {
        this.history.record('error', 'schedule', 'schedule:error', `Schedule "${s.name}" failed: ${err instanceof Error ? err.message : 'Error'}`);
      }
    }
    return executed;
  }

  async runMacro(macroId: string, source: 'manual' | 'macro' | 'remote' = 'manual'): Promise<MacroExecutionResult> {
    const check = this.safety.canExecute(source);
    if (!check.allowed) {
      throw new Error(check.reason || 'Automation paused.');
    }
    const result = await this.macros.execute(macroId, async (action) => {
      await this.executor.execute(action, source);
    });
    this.history.record(
      result.status === 'succeeded' ? 'info' : 'error',
      source,
      `macro:${result.status}`,
      `Macro "${result.macroName}" finished (${result.status}).`,
      { macroId: result.macroId, steps: result.executedSteps.length }
    );
    return result;
  }

  manualSwitchScene(sceneId: string, type?: 'cut' | 'fade' | 'dissolve' | 'wipe' | 'stinger', durationMs?: number) {
    this.autoSwitcher.applyManualOverride(sceneId);
    const res = this.scenes.takeToProgram(sceneId, type, durationMs, 'manual');
    this.history.record('info', 'manual', 'switch-scene-program', `Manual override switched to ${sceneId}.`, { sceneId });
    return res;
  }

  persist(): boolean {
    return this.scenes.persistence.save({
      schemaVersion: 1,
      savedAt: Date.now(),
      activeCollectionId: this.scenes.collections.getActiveCollectionId(),
      collections: this.scenes.collections.listCollections(),
      rules: this.rules.list(),
      schedules: this.schedules.list(),
      macros: this.macros.list(),
      autoSwitchConfig: this.autoSwitcher.getConfig(),
      playlist: this.playlist.getState(),
    });
  }

  getSnapshot(): AutomationSnapshot {
    return {
      globalPaused: this.safety.isPaused(),
      locked: this.safety.isLocked(),
      autoSwitch: this.autoSwitcher.getStatus(),
      autoSwitchConfig: this.autoSwitcher.getConfig(),
      rules: this.rules.list(),
      schedules: this.schedules.list(),
      macros: this.macros.list(),
      playlist: this.playlist.getState(),
      history: this.history.list(80),
      remoteTokens: this.remoteAuth.listTokens(),
      updatedAt: Date.now(),
    };
  }

  dispose(): void {
    this.disposed = true;
    if (this.scheduleTimer) {
      clearInterval(this.scheduleTimer);
      this.scheduleTimer = null;
    }
    this.macros.stopRunning();
    this.persist();
  }
}
