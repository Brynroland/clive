/**
 * Phase 7: AutoCameraSwitcher
 *
 * Intelligent multi-camera switcher driven by real AudioActivityDetector signals.
 * Enforces activation delay, hold time, hysteresis, minimum scene duration,
 * cooldown, priority ranking, safe fallback scene, and unconditional manual
 * operator override. Never enters rapid-switching loops.
 */

import { AudioActivityDetector } from './AudioActivityDetector.ts';
import type { AutoSwitchConfig, AutoSwitchStatus, MicChannelConfig } from './../scenes/types.ts';

export class AutoCameraSwitcher {
  readonly detector = new AudioActivityDetector();
  private config: AutoSwitchConfig;
  private manualOverrideActive = false;
  private manualOverrideSceneId: string | null = null;
  private activeMicId: string | null = null;
  private currentSceneId: string | null = null;
  private lastSceneChangeAt = 0;
  private lastAutoSwitchAt: number | null = null;
  private lastSpeakerActivityAt = 0;
  private totalAutoSwitches = 0;
  private suppressedSwitches = 0;
  private lastDecisionReason = 'Automation idle.';

  private readonly onSwitchScene: (
    sceneId: string,
    transitionType: AutoSwitchConfig['transitionType'],
    durationMs: number,
    reason: string
  ) => void;

  constructor(options: {
    initialConfig?: Partial<AutoSwitchConfig>;
    onSwitchScene: (
      sceneId: string,
      transitionType: AutoSwitchConfig['transitionType'],
      durationMs: number,
      reason: string
    ) => void;
  }) {
    this.onSwitchScene = options.onSwitchScene;
    this.config = {
      enabled: options.initialConfig?.enabled ?? false,
      paused: options.initialConfig?.paused ?? false,
      activationDelayMs: options.initialConfig?.activationDelayMs ?? 350,
      holdTimeMs: options.initialConfig?.holdTimeMs ?? 2000,
      minSceneDurationMs: options.initialConfig?.minSceneDurationMs ?? 1500,
      cooldownMs: options.initialConfig?.cooldownMs ?? 1200,
      fallbackSceneId: options.initialConfig?.fallbackSceneId ?? 'scn_wide',
      transitionType: options.initialConfig?.transitionType ?? 'cut',
      transitionDurationMs: options.initialConfig?.transitionDurationMs ?? 300,
      mics: options.initialConfig?.mics ?? [
        {
          micId: 'mic-presenter',
          label: 'Presenter Mic',
          enabled: true,
          mappedSceneId: 'scn_cam1',
          priority: 100,
          activationThresholdDb: -38,
          releaseThresholdDb: -45,
          sensitivityGainDb: 0,
          detectionWindowMs: 50,
          signalLossTimeoutMs: 5000,
        },
        {
          micId: 'mic-guest',
          label: 'Guest Mic',
          enabled: true,
          mappedSceneId: 'scn_cam2',
          priority: 80,
          activationThresholdDb: -38,
          releaseThresholdDb: -45,
          sensitivityGainDb: 0,
          detectionWindowMs: 50,
          signalLossTimeoutMs: 5000,
        },
        {
          micId: 'mic-audience',
          label: 'Audience Mic',
          enabled: true,
          mappedSceneId: 'scn_wide',
          priority: 40,
          activationThresholdDb: -34,
          releaseThresholdDb: -42,
          sensitivityGainDb: 0,
          detectionWindowMs: 100,
          signalLossTimeoutMs: 5000,
        },
      ],
    };
  }

  getConfig(): AutoSwitchConfig {
    return {
      ...this.config,
      mics: this.config.mics.map((m) => ({ ...m })),
    };
  }

  updateConfig(patch: Partial<AutoSwitchConfig>): AutoSwitchConfig {
    this.config = {
      ...this.config,
      ...patch,
      activationDelayMs: Math.max(0, Math.min(10_000, Number(patch.activationDelayMs ?? this.config.activationDelayMs))),
      holdTimeMs: Math.max(200, Math.min(60_000, Number(patch.holdTimeMs ?? this.config.holdTimeMs))),
      minSceneDurationMs: Math.max(200, Math.min(60_000, Number(patch.minSceneDurationMs ?? this.config.minSceneDurationMs))),
      cooldownMs: Math.max(0, Math.min(30_000, Number(patch.cooldownMs ?? this.config.cooldownMs))),
      mics: Array.isArray(patch.mics) ? patch.mics.map((m) => ({ ...m })) : this.config.mics,
    };
    return this.getConfig();
  }

  /**
   * Manual operator override always takes immediate priority over automation.
   */
  applyManualOverride(sceneId: string, nowMs: number = Date.now()): void {
    this.manualOverrideActive = true;
    this.manualOverrideSceneId = sceneId;
    this.currentSceneId = sceneId;
    this.lastSceneChangeAt = nowMs;
    this.lastDecisionReason = `Manual override active on ${sceneId}.`;
  }

  clearManualOverride(): void {
    this.manualOverrideActive = false;
    this.manualOverrideSceneId = null;
    this.lastDecisionReason = 'Manual override cleared; automation resumed.';
  }

  setPaused(paused: boolean): void {
    this.config.paused = Boolean(paused);
    this.lastDecisionReason = paused ? 'Auto-switching paused.' : 'Auto-switching active.';
  }

  /**
   * Feeds a real PCM buffer for a specific microphone and evaluates whether
   * a safe camera switch should occur.
   */
  processMicSamples(micId: string, samples: Float32Array | Int16Array, nowMs: number = Date.now()): AutoSwitchStatus {
    const micCfg = this.config.mics.find((m) => m.micId === micId);
    if (!micCfg) return this.getStatus();
    this.detector.ingestSamples(micCfg, samples, nowMs);
    return this.evaluate(nowMs);
  }

  /**
   * Feeds measured dBFS levels for a microphone and evaluates switching rules.
   */
  processMicLevel(micId: string, rmsDb: number, peakDb: number = rmsDb, nowMs: number = Date.now()): AutoSwitchStatus {
    const micCfg = this.config.mics.find((m) => m.micId === micId);
    if (!micCfg) return this.getStatus();
    this.detector.ingestLevels(micCfg, rmsDb, peakDb, nowMs);
    return this.evaluate(nowMs);
  }

  /**
   * Core anti-loop, priority-based camera switching decision engine.
   */
  evaluate(nowMs: number = Date.now()): AutoSwitchStatus {
    const micStates = this.detector.checkSignalLoss(this.config.mics, nowMs);
    if (this.lastSpeakerActivityAt === 0) {
      this.lastSpeakerActivityAt = nowMs;
    }
    if (!this.config.enabled || this.config.paused) {
      this.lastDecisionReason = !this.config.enabled ? 'Auto-switching disabled.' : 'Auto-switching paused.';
      return this.getStatus(micStates);
    }
    if (this.manualOverrideActive) {
      this.lastDecisionReason = `Blocked by manual override (${this.manualOverrideSceneId}).`;
      return this.getStatus(micStates);
    }

    // Find all eligible active mics whose activationDelay has elapsed
    const candidates: Array<{ cfg: MicChannelConfig; activeSince: number }> = [];
    let anyMicPendingDelay = false;
    for (const cfg of this.config.mics) {
      if (!cfg.enabled || !cfg.mappedSceneId) continue;
      const st = micStates.find((s) => s.micId === cfg.micId);
      if (!st || !st.active || st.signalLost) continue;
      const activeSince = st.aboveThresholdSince ?? nowMs;
      if (nowMs - activeSince >= this.config.activationDelayMs) {
        candidates.push({ cfg, activeSince });
      } else {
        anyMicPendingDelay = true;
      }
    }

    // Highest priority mic wins; break ties by longest sustained speech
    candidates.sort((a, b) => b.cfg.priority - a.cfg.priority || a.activeSince - b.activeSince);
    const winner = candidates[0];

    let targetSceneId: string | null = null;
    let nextMicId: string | null = null;
    let reason = '';

    if (winner && winner.cfg.mappedSceneId) {
      this.lastSpeakerActivityAt = nowMs;
      targetSceneId = winner.cfg.mappedSceneId;
      nextMicId = winner.cfg.micId;
      reason = `Audio active on ${winner.cfg.label} (priority ${winner.cfg.priority}).`;
    } else if (anyMicPendingDelay) {
      this.lastDecisionReason = 'Stabilizing active microphone (activation delay).';
      return this.getStatus(micStates);
    } else if (
      this.config.fallbackSceneId &&
      nowMs - this.lastSpeakerActivityAt >= this.config.holdTimeMs
    ) {
      targetSceneId = this.config.fallbackSceneId;
      nextMicId = null;
      reason = 'No active microphones after hold time — returning to safe fallback scene.';
    } else {
      this.lastDecisionReason = 'Holding current scene (waiting for hold time or activation delay).';
      return this.getStatus(micStates);
    }

    if (targetSceneId === this.currentSceneId) {
      this.activeMicId = nextMicId;
      this.lastDecisionReason = reason;
      return this.getStatus(micStates);
    }

    // Enforce minimum scene duration and switching cooldown (anti-loop safety!)
    if (this.lastSceneChangeAt > 0 && nowMs - this.lastSceneChangeAt < this.config.minSceneDurationMs) {
      this.suppressedSwitches++;
      this.lastDecisionReason = 'Switch deferred: minimum scene duration not yet elapsed.';
      return this.getStatus(micStates);
    }
    if (this.lastAutoSwitchAt !== null && nowMs - this.lastAutoSwitchAt < this.config.cooldownMs) {
      this.suppressedSwitches++;
      this.lastDecisionReason = 'Switch deferred: switching cooldown active.';
      return this.getStatus(micStates);
    }

    this.activeMicId = nextMicId;
    this.currentSceneId = targetSceneId;
    this.lastSceneChangeAt = nowMs;
    this.lastAutoSwitchAt = nowMs;
    this.totalAutoSwitches++;
    this.lastDecisionReason = reason;

    this.onSwitchScene(
      targetSceneId,
      this.config.transitionType,
      this.config.transitionDurationMs,
      reason
    );
    return this.getStatus(micStates);
  }

  getStatus(precomputedStates?: ReturnType<AudioActivityDetector['getStates']>): AutoSwitchStatus {
    return {
      enabled: this.config.enabled,
      paused: this.config.paused,
      manualOverrideActive: this.manualOverrideActive,
      manualOverrideSceneId: this.manualOverrideSceneId,
      activeMicId: this.activeMicId,
      activeSceneId: this.currentSceneId,
      lastAutoSwitchAt: this.lastAutoSwitchAt,
      totalAutoSwitches: this.totalAutoSwitches,
      suppressedSwitches: this.suppressedSwitches,
      lastDecisionReason: this.lastDecisionReason,
      micStates: precomputedStates ?? this.detector.getStates(this.config.mics),
    };
  }
}
