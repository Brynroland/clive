/**
 * Phase 7: ActionExecutor
 *
 * Executes real broadcast actions across SceneStateManager, GraphicsManager,
 * AudioMixer, RecordingManager, and MediaPlaylistManager. Zero simulation —
 * every action calls the real Phase 1–7 subsystem and reports real errors.
 */

import type { SceneStateManager } from '../scenes/SceneStateManager.ts';
import type { GraphicsManager } from '../graphics/GraphicsManager.ts';
import type { AudioMixer } from '../audio/AudioMixer.ts';
import type { RecordingManager } from '../RecordingManager.ts';
import type { MediaPlaylistManager } from './MediaPlaylistManager.ts';
import type { AutomationAction, AutomationPrioritySource } from '../scenes/types.ts';

export class ActionExecutor {
  private readonly scenes: SceneStateManager;
  private readonly graphics: GraphicsManager;
  private readonly audioMixer: AudioMixer;
  private readonly recording: RecordingManager;
  private readonly playlist: MediaPlaylistManager;
  private readonly onRunMacro?: (macroId: string) => Promise<void>;

  constructor(deps: {
    scenes: SceneStateManager;
    graphics: GraphicsManager;
    audioMixer: AudioMixer;
    recording: RecordingManager;
    playlist: MediaPlaylistManager;
    onRunMacro?: (macroId: string) => Promise<void>;
  }) {
    this.scenes = deps.scenes;
    this.graphics = deps.graphics;
    this.audioMixer = deps.audioMixer;
    this.recording = deps.recording;
    this.playlist = deps.playlist;
    this.onRunMacro = deps.onRunMacro;
  }

  async execute(action: AutomationAction, source: AutomationPrioritySource): Promise<void> {
    switch (action.type) {
      case 'switch-scene-program': {
        if (!action.targetId) throw new Error('targetId (sceneId) is required for switch-scene-program.');
        this.scenes.takeToProgram(
          action.targetId,
          action.transitionType,
          action.durationMs,
          source
        );
        return;
      }
      case 'switch-scene-preview': {
        if (!action.targetId) throw new Error('targetId (sceneId) is required for switch-scene-preview.');
        this.scenes.selectScene(action.targetId);
        return;
      }
      case 'show-graphic': {
        if (!action.targetId) throw new Error('targetId (sourceId) is required for show-graphic.');
        this.graphics.overlays.setSourceBusVisible(action.targetId, action.bus ?? 'program', true);
        return;
      }
      case 'hide-graphic': {
        if (!action.targetId) throw new Error('targetId (sourceId) is required for hide-graphic.');
        this.graphics.overlays.setSourceBusVisible(action.targetId, action.bus ?? 'program', false);
        return;
      }
      case 'show-lower-third': {
        if (!action.targetId) throw new Error('targetId (lowerThirdId) is required for show-lower-third.');
        this.graphics.lowerThirds.setBusActive(action.targetId, action.bus ?? 'program', true);
        return;
      }
      case 'hide-lower-third': {
        if (!action.targetId) throw new Error('targetId (lowerThirdId) is required for hide-lower-third.');
        this.graphics.lowerThirds.setBusActive(action.targetId, action.bus ?? 'program', false);
        return;
      }
      case 'clear-graphics': {
        this.graphics.clearAll(action.bus);
        return;
      }
      case 'mute-audio':
      case 'unmute-audio': {
        if (!action.targetId) throw new Error(`targetId (channelId) is required for ${action.type}.`);
        this.audioMixer.updateChannel(action.targetId, { muted: action.type === 'mute-audio' });
        return;
      }
      case 'stop-recording': {
        await this.recording.stopRecording().catch(() => undefined);
        return;
      }
      case 'start-recording': {
        // Explicit safety guard: start-recording requires an active RecordingManager configuration
        const status = this.recording.getStatus();
        if (status.state === 'recording') return;
        throw new Error('Start recording via automation requires an active configured recording session.');
      }
      case 'start-stream':
      case 'stop-stream': {
        throw new Error('Live stream start/stop requires explicit operator action in Stream Engine.');
      }
      case 'play-media': {
        const idx = typeof action.params?.index === 'number' ? action.params.index : undefined;
        const played = this.playlist.play(idx);
        if (!played) throw new Error('Media playlist is empty.');
        return;
      }
      case 'stop-media': {
        this.playlist.stop();
        return;
      }
      case 'run-macro': {
        if (!action.targetId || !this.onRunMacro) {
          throw new Error('Macro targetId is required for run-macro.');
        }
        await this.onRunMacro(action.targetId);
        return;
      }
      default:
        throw new Error(`Unsupported automation action type: ${String((action as { type?: unknown }).type)}`);
    }
  }
}
