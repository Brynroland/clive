import type { DeviceManager } from '../DeviceManager.ts';
import type { MediaDeviceInfo } from '../types.ts';
import type { AudioBackendInfo } from './types.ts';

/**
 * Evaluates platform audio backends honestly (WASAPI shared/exclusive, ASIO,
 * DirectShow, AVFoundation, ALSA, PulseAudio, Web Audio, and synthetic PCM)
 * and surfaces audio input/output devices discovered by DeviceManager.
 */
export class AudioDeviceManager {
  private readonly deviceManager: DeviceManager | null;
  private readonly platform: NodeJS.Platform;

  constructor(deviceManager?: DeviceManager | null, platform: NodeJS.Platform = process.platform) {
    this.deviceManager = deviceManager ?? null;
    this.platform = platform;
  }

  evaluateBackends(): AudioBackendInfo[] {
    const isWin = this.platform === 'win32';
    const isMac = this.platform === 'darwin';
    const isLinux = this.platform === 'linux';

    return [
      {
        id: 'wasapi-shared',
        label: 'Windows WASAPI (Shared)',
        supported: false,
        exclusiveModeSupported: false,
        availability: 'requires-addon',
        notes: isWin
          ? 'Requires the native Windows C++ audio addon for low-latency WASAPI shared capture/loopback.'
          : 'Windows-only backend (not available on this host OS).',
      },
      {
        id: 'wasapi-exclusive',
        label: 'Windows WASAPI (Exclusive)',
        supported: false,
        exclusiveModeSupported: true,
        availability: 'requires-addon',
        notes: isWin
          ? 'Requires the native Windows C++ audio addon and exclusive device ownership.'
          : 'Windows-only backend (not available on this host OS).',
      },
      {
        id: 'asio',
        label: 'Steinberg ASIO',
        supported: false,
        exclusiveModeSupported: true,
        availability: 'requires-addon',
        notes: 'Requires the licensed Steinberg ASIO SDK and a signed native addon built separately.',
      },
      {
        id: 'dshow',
        label: 'DirectShow Audio',
        supported: isWin,
        exclusiveModeSupported: false,
        availability: isWin ? 'available' : 'requires-addon',
        notes: isWin
          ? 'Available through FFmpeg DirectShow input discovery.'
          : 'Windows-only backend.',
      },
      {
        id: 'avfoundation',
        label: 'macOS AVFoundation Audio',
        supported: isMac,
        exclusiveModeSupported: false,
        availability: isMac ? 'available' : 'requires-addon',
        notes: isMac ? 'Available through FFmpeg AVFoundation.' : 'macOS-only backend.',
      },
      {
        id: 'alsa',
        label: 'Linux ALSA',
        supported: isLinux,
        exclusiveModeSupported: false,
        availability: isLinux ? 'available' : 'requires-addon',
        notes: isLinux ? 'Available when ALSA capture devices exist on the host.' : 'Linux-only backend.',
      },
      {
        id: 'pulse',
        label: 'Linux PulseAudio / PipeWire',
        supported: isLinux,
        exclusiveModeSupported: false,
        availability: isLinux ? 'available' : 'requires-addon',
        notes: isLinux ? 'Available when PulseAudio/PipeWire server is running.' : 'Linux-only backend.',
      },
      {
        id: 'browser-webaudio',
        label: 'Web Audio API (48 kHz)',
        supported: true,
        exclusiveModeSupported: false,
        availability: 'browser-only',
        notes: 'Runs live microphone, capture-card, display loopback, and media audio DSP directly in Electron/browser.',
      },
      {
        id: 'synthetic',
        label: 'Synthetic PCM Engine',
        supported: true,
        exclusiveModeSupported: false,
        availability: 'available',
        notes: 'Deterministic 48 kHz Float32 PCM signal path used for automated DSP and soak verification.',
      },
    ];
  }

  getAudioInputDevices(): MediaDeviceInfo[] {
    if (!this.deviceManager) return [];
    return this.deviceManager.getDevices().filter((d) => d.kind === 'audio-input');
  }

  getAudioOutputDevices(): MediaDeviceInfo[] {
    if (!this.deviceManager) return [];
    return this.deviceManager.getDevices().filter((d) => d.kind === 'audio-output');
  }

  async refreshDevices(): Promise<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }> {
    if (this.deviceManager) {
      await this.deviceManager.refreshDevices();
    }
    return {
      inputs: this.getAudioInputDevices(),
      outputs: this.getAudioOutputDevices(),
    };
  }
}
