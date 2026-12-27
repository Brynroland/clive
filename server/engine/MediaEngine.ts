import { EventEmitter } from 'node:events';
import { AudioCaptureManager } from './AudioCaptureManager.ts';
import { AudioMixer } from './audio/AudioMixer.ts';
import { DeviceManager } from './DeviceManager.ts';
import { EncoderManager } from './EncoderManager.ts';
import { OutputPipeline } from './encoding/OutputPipeline.ts';
import { GraphicsManager } from './graphics/GraphicsManager.ts';
import { SceneStateManager } from './scenes/SceneStateManager.ts';
import { AutomationManager } from './automation/AutomationManager.ts';
import { InputManager } from './InputManager.ts';
import { PerformanceMonitor } from './PerformanceMonitor.ts';
import { PreviewManager } from './PreviewManager.ts';
import { ProgramManager } from './ProgramManager.ts';
import { RecordingManager } from './RecordingManager.ts';
import { SceneManager } from './SceneManager.ts';
import { SourceRegistry } from './SourceRegistry.ts';
import { MultiDestinationManager } from './streaming/MultiDestinationManager.ts';
import { StreamingManager } from './StreamingManager.ts';
import { VideoCaptureManager } from './VideoCaptureManager.ts';
import { VideoCompositor } from './VideoCompositor.ts';
import { VideoFramePipeline } from './VideoFramePipeline.ts';
import { VideoRenderer } from './VideoRenderer.ts';
import type {
  CanvasConfig,
  MediaEngineEvent,
  MediaEngineStatusSnapshot,
  TransitionMode,
} from './types.ts';

export interface MediaEngineOptions {
  ffmpegBin?: string;
  ffprobeBin?: string;
  recordingsDir: string;
  registryPath?: string | null;
  canvas?: Partial<CanvasConfig>;
}

/**
 * Central Phase 1 MediaEngine facade wiring all 14 broadcast subsystems
 * with strict one-way dependencies (no circular imports), completely independent
 * of React and Electron's renderer process.
 */
export class MediaEngine {
  readonly events = new EventEmitter();
  readonly devices: DeviceManager;
  readonly framePipeline: VideoFramePipeline;
  readonly videoCapture: VideoCaptureManager;
  readonly audioCapture: AudioCaptureManager;
  readonly audioMixer: AudioMixer;
  readonly inputs: InputManager;
  readonly scenes: SceneManager;
  readonly sources: SourceRegistry;
  readonly preview: PreviewManager;
  readonly program: ProgramManager;
  readonly compositor: VideoCompositor;
  readonly renderer: VideoRenderer;
  readonly encoders: EncoderManager;
  readonly encoding: OutputPipeline;
  readonly recording: RecordingManager;
  readonly streaming: StreamingManager;
  readonly multiStream: MultiDestinationManager;
  readonly graphics: GraphicsManager;
  readonly sceneState: SceneStateManager;
  readonly automation: AutomationManager;
  readonly performance: PerformanceMonitor;

  private initialized = false;

  constructor(options: MediaEngineOptions) {
    const ffmpegBin = options.ffmpegBin ?? 'ffmpeg';
    const ffprobeBin = options.ffprobeBin ?? 'ffprobe';

    this.devices = new DeviceManager(ffmpegBin);
    this.compositor = new VideoCompositor(options.canvas);
    this.renderer = new VideoRenderer();
    this.framePipeline = new VideoFramePipeline({
      capacityFrames: 6,
      maxMemoryBytes: 64 * 1024 * 1024,
      targetFps: this.compositor.getConfig().fps,
    });

    this.videoCapture = new VideoCaptureManager({
      ffmpegBin,
      pipeline: this.framePipeline,
      onStateChange: (inputId, state, info) => {
        this.inputs.updateInputState(inputId, state, info);
      },
    });
    this.audioCapture = new AudioCaptureManager(ffmpegBin);
    this.audioMixer = new AudioMixer({
      sampleRate: 48000,
      bufferSize: 256,
      deviceManager: this.devices,
      captureManager: this.audioCapture,
    });
    this.inputs = new InputManager({
      videoCapture: this.videoCapture,
      audioCapture: this.audioCapture,
      onChange: (input) => {
        this.sources?.syncFromManagedInput(input);
        this.emitEvent('input-state', input);
      },
    });

    this.scenes = new SceneManager();
    this.sources = new SourceRegistry({
      storagePath: options.registryPath ?? null,
      inputManager: this.inputs,
      sceneManager: this.scenes,
      onChange: (sources) => this.emitEvent('scene-updated', { sources }),
    });
    const defaultProgramScene = this.scenes.createScene('Program Scene', 'scene-program');
    const defaultPreviewScene = this.scenes.createScene('Preview Scene', 'scene-preview');

    this.preview = new PreviewManager(defaultPreviewScene.id);
    this.program = new ProgramManager(defaultProgramScene.id);
    this.program.onTransitionComplete((finalSceneId, previousSceneId) => {
      this.composeCurrentFrame();
      this.emitEvent('program-changed', { activeSceneId: finalSceneId, previousSceneId });
    });

    this.encoders = new EncoderManager(ffmpegBin);
    this.encoding = new OutputPipeline({
      ffmpegBin,
      ffprobeBin,
      recordingsDir: options.recordingsDir,
    });
    this.recording = new RecordingManager({
      encoderManager: this.encoders,
      ffprobeBin,
      defaultOutputDir: options.recordingsDir,
      onStateChange: (snap) => this.emitEvent('recording-state', snap),
    });
    this.streaming = new StreamingManager({
      encoderManager: this.encoders,
      onStateChange: (snap) => this.emitEvent('streaming-state', snap),
    });
    this.multiStream = new MultiDestinationManager({
      ffmpegBin,
      outputPipeline: this.encoding,
      destinationsPath: options.registryPath
        ? `${options.registryPath}.destinations.json`
        : null,
      keyVaultPath: options.registryPath
        ? `${options.registryPath}.streamkeys.enc.json`
        : null,
    });
    this.graphics = new GraphicsManager({
      baseDir: process.cwd(),
      ffprobeBin,
    });
    this.sceneState = new SceneStateManager({
      previewManager: this.preview,
      programManager: this.program,
      graphicsManager: this.graphics,
      storagePath: options.registryPath ? `${options.registryPath}.scenes.json` : null,
    });
    this.automation = new AutomationManager({
      scenes: this.sceneState,
      graphics: this.graphics,
      audioMixer: this.audioMixer,
      recording: this.recording,
      getIsLive: () => this.streaming.getStatus().state === 'live',
    });

    this.performance = new PerformanceMonitor({
      getRenderingStats: () => this.renderer.getStats(),
      getEncodingStats: () => {
        const rec = this.recording.getStatus();
        const str = this.streaming.getStatus();
        return {
          encodingFps: rec.encodingFps || str.fps,
          droppedFrames: rec.droppedFrames + str.droppedFrames,
          encodingLag: rec.encodingLag,
          activeEncoder: rec.encoder ?? str.encoder,
          recordingStatus: rec.state,
          streamingStatus: str.state,
        };
      },
      getActiveCameraCount: () => this.inputs.getActiveCameraCount(),
    });
  }

  async init(): Promise<MediaEngineStatusSnapshot> {
    if (!this.initialized) {
      await Promise.all([this.encoders.detectEncoders(), this.devices.refreshDevices()]);
      this.initialized = true;
      this.composeCurrentFrame();
    }
    return this.getStatus();
  }

  composeCurrentFrame(): ReturnType<VideoCompositor['composeFrame']> {
    const tr = this.program.getTransitionState();
    const activeSceneId = tr.active ? tr.fromSceneId : this.program.getActiveSceneId();
    const incomingSceneId = tr.active ? tr.toSceneId : null;
    const plan = this.compositor.composeFrame({
      programScene: activeSceneId ? this.scenes.getScene(activeSceneId) : null,
      incomingScene: incomingSceneId ? this.scenes.getScene(incomingSceneId) : null,
      transitionType: tr.type,
      transitionProgress: tr.progress,
    });
    this.renderer.submitFramePlan(plan, this.compositor.getConfig());
    return plan;
  }

  cutPreviewToProgram(): { previewSceneId: string | null; programSceneId: string | null } {
    const nextProgram = this.preview.getActiveSceneId();
    const { previousSceneId } = this.program.cutTo(nextProgram);
    this.preview.setActiveSceneId(previousSceneId);
    this.composeCurrentFrame();
    this.emitEvent('preview-changed', { activeSceneId: this.preview.getActiveSceneId() });
    return {
      previewSceneId: this.preview.getActiveSceneId(),
      programSceneId: this.program.getActiveSceneId(),
    };
  }

  transitionPreviewToProgram(type: TransitionMode, durationMs = 600) {
    const target = this.preview.getActiveSceneId();
    const state = this.program.startTransition(target, type, durationMs);
    this.composeCurrentFrame();
    this.emitEvent('transition-updated', state);
    return state;
  }

  getActiveChildProcessCount(): number {
    return (
      this.videoCapture.getActiveCount() +
      this.audioCapture.getActiveCount() +
      this.encoders.getActivePids().length +
      this.encoding.getActivePids().length +
      this.multiStream.getActivePids().length
    );
  }

  getStatus(): MediaEngineStatusSnapshot {
    const counts = this.devices.getCounts();
    return {
      initialized: this.initialized,
      platform: this.devices.getPlatform(),
      canvas: this.compositor.getConfig(),
      renderer: this.renderer.getCapabilities(),
      encoders: this.encoders.getAvailability(),
      devices: {
        ...counts,
        lastScannedAt: this.devices.getLastScannedAt(),
        scanning: this.devices.isScanning(),
      },
      inputs: this.inputs.listInputs(),
      scenes: this.scenes.listScenes(),
      previewSceneId: this.preview.getActiveSceneId(),
      programSceneId: this.program.getActiveSceneId(),
      transition: this.program.getTransitionState(),
      recording: this.recording.getStatus(),
      streaming: this.streaming.getStatus(),
      performance: this.performance.sample(),
      activeChildProcesses: this.getActiveChildProcessCount(),
    };
  }

  async shutdown(): Promise<void> {
    this.program.dispose();
    await Promise.all([
      this.recording.stopRecording().catch(() => undefined),
      this.streaming.stopStream().catch(() => undefined),
      this.encoding.stopAll().catch(() => undefined),
      this.multiStream.stopAll().catch(() => undefined),
      this.inputs.shutdown(),
      this.encoders.stopAll(),
    ]);
    this.automation.dispose();
    this.graphics.dispose();
    this.framePipeline.clear();
    this.initialized = false;
  }

  private emitEvent(type: MediaEngineEvent['type'], payload: unknown): void {
    const event: MediaEngineEvent = {
      type,
      timestamp: new Date().toISOString(),
      payload,
    };
    this.events.emit(type, event);
    this.events.emit('event', event);
  }
}
