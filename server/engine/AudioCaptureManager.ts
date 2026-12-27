import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import type { InputDeviceConfig } from './types.ts';

export interface AudioCaptureSession {
  inputId: string;
  config: InputDeviceConfig;
  proc: ChildProcessByStdio<null, Readable, Readable>;
  pid: number | null;
  gain: number;
  muted: boolean;
  stopping: boolean;
  lastError: string | null;
}

export function buildAudioCaptureArgs(config: InputDeviceConfig): string[] {
  const sampleRate = 48000;
  const channels = 2;
  const args = ['-hide_banner', '-loglevel', 'error', '-fflags', 'nobuffer'];

  if (config.backend === 'dshow') {
    args.push('-f', 'dshow', '-i', `audio=${config.deviceName}`);
  } else if (config.backend === 'alsa') {
    const hwId = config.deviceId.replace(/^alsa:/, '') || 'default';
    args.push('-f', 'alsa', '-i', hwId);
  } else if (config.backend === 'pulse') {
    args.push('-f', 'pulse', '-i', config.deviceName || 'default');
  } else if (config.backend === 'avfoundation') {
    args.push('-f', 'avfoundation', '-i', `:${config.deviceName}`);
  } else if (config.backend === 'wasapi') {
    throw new Error(
      'Native WASAPI capture requires the Windows C++ audio addon. Select DirectShow (dshow) in this build.'
    );
  } else {
    throw new Error(`Unsupported audio capture backend: ${config.backend}`);
  }

  args.push('-vn', '-acodec', 'pcm_s16le', '-ar', String(sampleRate), '-ac', String(channels), '-f', 's16le', 'pipe:1');
  return args;
}

/**
 * Dedicated 48 kHz stereo audio capture pipeline with per-channel gain/mute
 * and guaranteed handle release when audio inputs are removed.
 */
export class AudioCaptureManager {
  private readonly ffmpegBin: string;
  private readonly sessions = new Map<string, AudioCaptureSession>();

  constructor(ffmpegBin = 'ffmpeg') {
    this.ffmpegBin = ffmpegBin;
  }

  getActivePids(): number[] {
    const pids: number[] = [];
    for (const s of this.sessions.values()) {
      if (s.pid !== null) pids.push(s.pid);
    }
    return pids;
  }

  getActiveCount(): number {
    return this.sessions.size;
  }

  async startCapture(config: InputDeviceConfig): Promise<AudioCaptureSession> {
    if (this.sessions.has(config.id)) {
      await this.stopCapture(config.id);
    }

    const args = buildAudioCaptureArgs(config);
    const proc = spawn(this.ffmpegBin, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const session: AudioCaptureSession = {
      inputId: config.id,
      config,
      proc,
      pid: proc.pid ?? null,
      gain: 1,
      muted: false,
      stopping: false,
      lastError: null,
    };
    this.sessions.set(config.id, session);

    proc.stdout.resume(); // Drain to prevent pipe blocking while consumer attaches.
    proc.stderr.on('data', (chunk: Buffer) => {
      session.lastError = chunk.toString('utf8').slice(-400);
    });
    proc.on('close', () => {
      if (this.sessions.get(config.id) === session) {
        this.sessions.delete(config.id);
      }
    });
    proc.on('error', (err) => {
      session.lastError = err.message;
      if (this.sessions.get(config.id) === session) {
        this.sessions.delete(config.id);
      }
    });

    return session;
  }

  setGain(inputId: string, gain: number): boolean {
    const s = this.sessions.get(inputId);
    if (!s) return false;
    s.gain = Math.max(0, Math.min(2, Number.isFinite(gain) ? gain : 1));
    return true;
  }

  setMuted(inputId: string, muted: boolean): boolean {
    const s = this.sessions.get(inputId);
    if (!s) return false;
    s.muted = muted;
    return true;
  }

  async stopCapture(inputId: string): Promise<void> {
    const session = this.sessions.get(inputId);
    if (!session) return;
    session.stopping = true;
    this.sessions.delete(inputId);

    const proc = session.proc;
    if (proc.exitCode !== null || proc.signalCode !== null) return;

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        resolve();
      };
      proc.once('close', done);
      try {
        proc.kill('SIGTERM');
      } catch {
        done();
      }
      const killTimer = setTimeout(() => {
        if (proc.exitCode === null && proc.signalCode === null) {
          try {
            proc.kill('SIGKILL');
          } catch {}
        }
        done();
      }, 2000);
      if (typeof killTimer.unref === 'function') killTimer.unref();
    });
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    await Promise.all(ids.map((id) => this.stopCapture(id)));
  }
}
