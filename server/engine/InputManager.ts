import type { AudioCaptureManager } from './AudioCaptureManager.ts';
import type { InputDeviceConfig, InputLifecycleState, ManagedInput } from './types.ts';
import type { VideoCaptureManager } from './VideoCaptureManager.ts';

function cloneInput(item: ManagedInput): ManagedInput {
  return {
    config: {
      ...item.config,
      properties: item.config.properties ? { ...item.config.properties } : undefined,
    },
    state: item.state,
    connectedAt: item.connectedAt,
    lastError: item.lastError,
    errorCode: item.errorCode,
    reconnectAttempts: item.reconnectAttempts,
    stats: { ...item.stats },
  };
}

/**
 * Coordinates input registration, connection, disconnection, lifecycle tracking,
 * and strict resource release across VideoCaptureManager and AudioCaptureManager.
 */
export class InputManager {
  private readonly inputs = new Map<string, ManagedInput>();
  private readonly videoCapture: VideoCaptureManager;
  private readonly audioCapture: AudioCaptureManager;
  private readonly onChange: (input: ManagedInput) => void;

  constructor(options: {
    videoCapture: VideoCaptureManager;
    audioCapture: AudioCaptureManager;
    onChange?: (input: ManagedInput) => void;
  }) {
    this.videoCapture = options.videoCapture;
    this.audioCapture = options.audioCapture;
    this.onChange = options.onChange ?? (() => undefined);
  }

  registerInput(config: InputDeviceConfig): ManagedInput {
    const existing = this.inputs.get(config.id);
    const entry: ManagedInput = existing
      ? {
          ...existing,
          config: { ...config },
        }
      : {
          config: { ...config },
          state: 'idle',
          connectedAt: null,
          lastError: null,
          errorCode: null,
          reconnectAttempts: 0,
          stats: {
            framesReceived: 0,
            framesDropped: 0,
            lastFrameTimestampMs: 0,
            measuredFps: 0,
          },
        };
    this.inputs.set(config.id, entry);
    this.onChange(cloneInput(entry));
    return cloneInput(entry);
  }

  updateInputState(
    inputId: string,
    state: InputLifecycleState,
    info?: { errorCode?: string; errorMessage?: string }
  ): void {
    const entry = this.inputs.get(inputId);
    if (!entry) return;
    entry.state = state;
    if (state === 'live') {
      entry.connectedAt = entry.connectedAt ?? new Date().toISOString();
      entry.lastError = null;
      entry.errorCode = null;
    } else if (state === 'error') {
      entry.errorCode = info?.errorCode ?? 'CAPTURE_ERROR';
      entry.lastError = info?.errorMessage ?? 'Input capture failed.';
    } else if (state === 'disconnected' || state === 'idle') {
      entry.connectedAt = null;
    }
    this.onChange(cloneInput(entry));
  }

  async connectInput(config: InputDeviceConfig): Promise<ManagedInput> {
    this.registerInput(config);
    const entry = this.inputs.get(config.id)!;
    entry.state = 'connecting';
    this.onChange(cloneInput(entry));

    try {
      if (config.kind === 'video') {
        await this.videoCapture.startCapture(config);
      } else {
        await this.audioCapture.startCapture(config);
        this.updateInputState(config.id, 'live');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.updateInputState(config.id, 'error', {
        errorCode: 'CAPTURE_INIT_ERROR',
        errorMessage: msg,
      });
    }
    return cloneInput(entry);
  }

  async disconnectInput(inputId: string): Promise<boolean> {
    const entry = this.inputs.get(inputId);
    if (!entry) return false;
    if (entry.config.kind === 'video') {
      await this.videoCapture.stopCapture(inputId);
    } else {
      await this.audioCapture.stopCapture(inputId);
    }
    this.updateInputState(inputId, 'disconnected');
    return true;
  }

  async removeInput(inputId: string): Promise<boolean> {
    const entry = this.inputs.get(inputId);
    if (!entry) return false;
    await this.disconnectInput(inputId);
    this.inputs.delete(inputId);
    return true;
  }

  listInputs(): ManagedInput[] {
    return Array.from(this.inputs.values()).map(cloneInput);
  }

  getInput(inputId: string): ManagedInput | null {
    const found = this.inputs.get(inputId);
    return found ? cloneInput(found) : null;
  }

  getActiveCameraCount(): number {
    let count = 0;
    for (const item of this.inputs.values()) {
      if (item.config.kind === 'video' && (item.state === 'live' || item.state === 'connecting')) {
        count += 1;
      }
    }
    return count;
  }

  async shutdown(): Promise<void> {
    await Promise.all([this.videoCapture.stopAll(), this.audioCapture.stopAll()]);
    for (const entry of this.inputs.values()) {
      entry.state = 'disconnected';
      entry.connectedAt = null;
    }
  }
}
