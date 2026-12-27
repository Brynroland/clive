/**
 * Phase 7: Scene Management, Automation, Macros & Broadcast Control — Types
 *
 * Pure TypeScript (no enums, no constructor parameter properties) compatible
 * with Node v22 native type stripping and esbuild/tsc.
 */

export type SceneTransitionType = 'cut' | 'fade' | 'dissolve' | 'wipe' | 'stinger';

export interface SceneSourceBinding {
  id: string;
  sourceId: string;
  label: string;
  visible: boolean;
  muted: boolean;
  locked: boolean;
  zIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  fitMode: 'cover' | 'contain' | 'stretch';
}

export interface ManagedScene {
  id: string;
  name: string;
  group: string;
  order: number;
  hotkey: string | null;
  cameraRole: 'cam1' | 'cam2' | 'cam3' | 'cam4' | 'wide' | 'closeup' | 'custom';
  thumbnailDataUrl: string | null;
  transitionOverride: {
    type: SceneTransitionType;
    durationMs: number;
  } | null;
  sources: SceneSourceBinding[];
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface SceneCollection {
  id: string;
  name: string;
  description: string;
  schemaVersion: 1;
  scenes: ManagedScene[];
  groups: string[];
  activePreviewSceneId: string | null;
  activeProgramSceneId: string | null;
  defaultTransition: SceneTransitionType;
  defaultTransitionDurationMs: number;
  autoTakeOnSelect: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ScenePerformanceMetrics {
  switchCount: number;
  lastSwitchLatencyMs: number;
  avgSwitchLatencyMs: number;
  maxSwitchLatencyMs: number;
  totalScenes: number;
  totalBindings: number;
  estimatedMemoryBytes: number;
  updatedAt: number;
}

// ---- Audio Activity Detection & Automatic Camera Switching ----

export interface MicChannelConfig {
  micId: string;
  label: string;
  enabled: boolean;
  mappedSceneId: string | null;
  priority: number; // higher wins when multiple mics active
  activationThresholdDb: number; // e.g. -38 dBFS
  releaseThresholdDb: number; // hysteresis e.g. -44 dBFS (must be <= activation)
  sensitivityGainDb: number; // per-mic offset
  detectionWindowMs: number; // smoothing window
  signalLossTimeoutMs: number; // ms without samples -> signal lost
}

export interface MicActivityState {
  micId: string;
  rmsDb: number;
  peakDb: number;
  active: boolean;
  signalLost: boolean;
  lastSampleAt: number;
  aboveThresholdSince: number | null;
  belowReleaseSince: number | null;
}

export interface AutoSwitchConfig {
  enabled: boolean;
  paused: boolean;
  activationDelayMs: number; // prevent accidental transient pops
  holdTimeMs: number; // stay on speaker scene after speech drops
  minSceneDurationMs: number; // minimum time on any scene before auto-switch
  cooldownMs: number; // minimum time between consecutive auto-switches
  fallbackSceneId: string | null; // safe fallback when no mic active / signal lost
  transitionType: SceneTransitionType;
  transitionDurationMs: number;
  mics: MicChannelConfig[];
}

export interface AutoSwitchStatus {
  enabled: boolean;
  paused: boolean;
  manualOverrideActive: boolean;
  manualOverrideSceneId: string | null;
  activeMicId: string | null;
  activeSceneId: string | null;
  lastAutoSwitchAt: number | null;
  totalAutoSwitches: number;
  suppressedSwitches: number;
  lastDecisionReason: string;
  micStates: MicActivityState[];
}

// ---- Automation Rules (Trigger -> Condition -> Action) ----

export type AutomationTriggerType =
  | 'schedule'
  | 'mic-active'
  | 'video-ended'
  | 'stream-started'
  | 'stream-ended'
  | 'recording-started'
  | 'recording-stopped'
  | 'source-disconnected'
  | 'countdown-zero';

export type AutomationActionType =
  | 'switch-scene-program'
  | 'switch-scene-preview'
  | 'show-graphic'
  | 'hide-graphic'
  | 'show-lower-third'
  | 'hide-lower-third'
  | 'clear-graphics'
  | 'start-recording'
  | 'stop-recording'
  | 'start-stream'
  | 'stop-stream'
  | 'mute-audio'
  | 'unmute-audio'
  | 'play-media'
  | 'stop-media'
  | 'run-macro';

export type AutomationPrioritySource =
  | 'manual'
  | 'safety-fallback'
  | 'macro'
  | 'schedule'
  | 'audio-switch'
  | 'media-event'
  | 'remote';

export interface AutomationAction {
  type: AutomationActionType;
  targetId?: string;
  bus?: 'preview' | 'program';
  transitionType?: SceneTransitionType;
  durationMs?: number;
  params?: Record<string, string | number | boolean>;
  critical?: boolean; // for macros: abort remaining steps if true and fails
}

export interface AutomationCondition {
  onlyWhenLive?: boolean;
  onlyWhenRecording?: boolean;
  activeSceneId?: string;
  minLevelDb?: number;
  sourceId?: string;
}

export interface AutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  priority: number; // higher wins on conflicts
  trigger: {
    type: AutomationTriggerType;
    targetId?: string; // micId, sourceId, playlistItemId, etc.
  };
  condition?: AutomationCondition;
  action: AutomationAction;
  lastTriggeredAt: number | null;
  triggerCount: number;
  createdAt: number;
  updatedAt: number;
}

// ---- Time-Based Schedules ----

export interface ScheduleEntry {
  id: string;
  name: string;
  enabled: boolean;
  mode: 'one-time' | 'repeat';
  startTime: string; // HH:mm (24h)
  endTime: string | null; // HH:mm optional
  dateIso: string | null; // YYYY-MM-DD for one-time
  daysOfWeek: number[]; // 0=Sun..6=Sat for repeat
  timeZone: string; // IANA TZ or system local default
  sceneId: string | null;
  graphicAction?: AutomationAction | null;
  mediaAction?: AutomationAction | null;
  autoRecord: boolean;
  autoStream: boolean; // explicit opt-in only!
  allowAutoStreamOnRestart: boolean; // defaults to false for broadcast safety
  status: 'pending' | 'running' | 'completed' | 'missed' | 'skipped';
  lastExecutedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

// ---- Macros ----

export interface MacroStep {
  id: string;
  label: string;
  action: AutomationAction;
  delayBeforeMs: number;
  critical: boolean;
}

export interface MacroDefinition {
  id: string;
  name: string;
  description: string;
  hotkey: string | null;
  steps: MacroStep[];
  lastRunAt: number | null;
  lastRunStatus: 'idle' | 'running' | 'succeeded' | 'failed' | 'aborted';
  lastRunError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface MacroExecutionResult {
  macroId: string;
  macroName: string;
  status: 'succeeded' | 'failed' | 'aborted';
  executedSteps: Array<{
    stepId: string;
    label: string;
    status: 'ok' | 'failed' | 'skipped';
    error?: string;
    durationMs: number;
  }>;
  error: string | null;
  startedAt: number;
  finishedAt: number;
}

// ---- Media Playback Automation ----

export interface MediaPlaylistItem {
  id: string;
  title: string;
  kind: 'video' | 'audio';
  sourceId: string;
  durationMs: number;
  nextSceneId: string | null;
  order: number;
}

export interface MediaPlaylistState {
  items: MediaPlaylistItem[];
  currentIndex: number;
  status: 'stopped' | 'playing' | 'paused';
  loop: boolean;
  autoAdvance: boolean;
  playbackGeneration: number;
  lastCompletedGeneration: number;
  updatedAt: number;
}

// ---- Automation History ----

export interface AutomationHistoryEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'warn' | 'error';
  source: AutomationPrioritySource | 'system';
  action: string;
  message: string;
  details?: Record<string, string | number | boolean | null>;
}

// ---- Remote Control Auth ----

export type RemotePermissionScope =
  | 'read'
  | 'scene'
  | 'macro'
  | 'graphics'
  | 'recording'
  | 'automation';

export interface RemoteTokenRecord {
  id: string;
  label: string;
  tokenHash: string; // SHA-256 hex (plaintext token shown once at creation)
  scopes: RemotePermissionScope[];
  allowRemoteIp: boolean; // false = localhost only
  createdAt: number;
  lastUsedAt: number | null;
  revoked: boolean;
}

export interface RemoteTokenPublic {
  id: string;
  label: string;
  scopes: RemotePermissionScope[];
  allowRemoteIp: boolean;
  createdAt: number;
  lastUsedAt: number | null;
  revoked: boolean;
}

// ---- Consolidated Snapshots ----

export interface SceneWorkspaceSnapshot {
  activeCollectionId: string;
  collections: Array<{
    id: string;
    name: string;
    description: string;
    sceneCount: number;
    updatedAt: number;
  }>;
  scenes: ManagedScene[];
  groups: string[];
  previewSceneId: string | null;
  programSceneId: string | null;
  defaultTransition: SceneTransitionType;
  defaultTransitionDurationMs: number;
  autoTakeOnSelect: boolean;
  performance: ScenePerformanceMetrics;
  updatedAt: number;
}

export interface AutomationSnapshot {
  globalPaused: boolean;
  locked: boolean;
  autoSwitch: AutoSwitchStatus;
  autoSwitchConfig: AutoSwitchConfig;
  rules: AutomationRule[];
  schedules: ScheduleEntry[];
  macros: MacroDefinition[];
  playlist: MediaPlaylistState;
  history: AutomationHistoryEntry[];
  remoteTokens: RemoteTokenPublic[];
  updatedAt: number;
}
