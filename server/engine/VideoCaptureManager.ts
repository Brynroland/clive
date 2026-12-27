import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import type { InputDeviceConfig, VideoPixelFormat } from './types.ts';
import type { VideoFramePipeline } from './VideoFramePipeline.ts';

export interface VideoCaptureSession {
  inputId: string;
  config: InputDeviceConfig;
  proc: ChildProcessByStdio<null, Readable, Readable>;
  pid: number | null;
  startedAt: number;
  framesReceived: number;
  lastError: string | null;
  errorCode: string | null;
  stopping: boolean;
}

export function classifyCaptureError(stderr: string): { code: string; message: string } {
  const s = stderr.toLowerCase();
  if (s.includes('device or resource busy') || s.includes('could not open video device') || s.includes('already in use')) {
    return {
      code: 'CAPTURE_DEVICE_BUSY',
      message: 'The camera or capture card is currently in use by another application.',
    };
  }
  if (s.includes('permission denied') || s.includes('access is denied')) {
    return {
      code: 'CAPTURE_PERMISSION_DENIED',
      message: 'Permission to access the camera was denied by the operating system.',
    };
  }
  if (s.includes('no such file or directory') || s.includes('cannot find') || s.includes('not found')) {
    return {
      code: 'CAPTURE_DEVICE_NOT_FOUND',
      message: 'The selected camera device is disconnected or unavailable.',
    };
  }
  if (s.includes('invalid argument') || s.includes('unsupported') || s.includes('could not set')) {
    return {
      code: 'CAPTURE_UNSUPPORTED_MODE',
      message: 'The selected resolution, frame rate, or pixel format is not supported by this device.',
    };
  }
  return {
    code: 'CAPTURE_ERROR',
    message: stderr.trim().split(/\r?\n/).slice(-2).join(' ') || 'Camera capture failed.',
  };
}

export function buildVideoCaptureArgs(config: InputDeviceConfig): string[] {
  const width = Math.max(160, Math.round(config.width ?? 1280));
  const height = Math.max(90, Math.round(config.height ?? 720));
  const fps = Math.max(1, Math.min(120, Math.round(config.fps ?? 30)));
  const args = ['-hide_banner', '-loglevel', 'error', '-fflags', 'nobuffer', '-flags', 'low_delay'];

  if (config.backend === 'dshow') {
    args.push('-f', 'dshow', '-video_size', `${width}x${height}`, '-framerate', String(fps));
    if (config.pixelFormat) {
      args.push('-pixel_format', config.pixelFormat);
    }
    args.push('-i', `video=${config.deviceName}`);
  } else if (config.backend === 'v4l2') {
    const devPath = config.deviceId.replace(/^v4l2:/, '') || config.deviceName;
    args.push('-f', 'v4l2', '-video_size', `${width}x${height}`, '-framerate', String(fps));
    if (config.pixelFormat) {
      args.push('-input_format', config.pixelFormat);
    }
    args.push('-i', devPath);
  } else if (config.backend === 'avfoundation') {
    args.push('-f', 'avfoundation', '-video_size', `${width}x${height}`, '-framerate', String(fps), '-i', `${config.deviceName}:none`);
  } else if (config.backend === 'mediafoundation') {
    throw new Error(
      'Native Media Foundation capture requires the Windows C++ capture addon. Select DirectShow (dshow) in this build.'
    );
  } else if (config.backend === 'test-pattern') {
    // Explicit test-only backend used strictly by automated tests — never exposed as a fake camera.
    args.push('-f', 'lavfi', '-i', `testsrc=size=${width}x${height}:rate=${fps}`);
  } else {
    throw new Error(`Unsupported video capture backend: ${config.backend}`);
  }

  args.push('-an', '-pix_fmt', 'yuv420p', '-f', 'rawvideo', 'pipe:1');
  return args;
}

/**
 * Manages real OS-level video capture processes independently of React/Electron renderer.
 * Enforces strict single-owner lifecycle so camera handles are always released on stop/remove.
 */
export class VideoCaptureManager {
  private readonly ffmpegBin: string;
  private readonly pipeline: VideoFramePipeline;
  private readonly sessions = new Map<string, VideoCaptureSession>();
  private readonly onStateChange: (
    inputId: string,
    state: 'connecting' | 'live' | 'error' | 'disconnected',
    info?: { errorCode?: string; errorMessage?: string }
  ) => void;

  constructor(options: {
    ffmpegBin?: string;
    pipeline: VideoFramePipeline;
    onStateChange?: VideoCaptureManager['onStateChange'];
  }) {
    this.ffmpegBin = options.ffmpegBin ?? 'ffmpeg';
    this.pipeline = options.pipeline;
    this.onStateChange = options.onStateChange ?? (() => undefined);
  }

  getActiveCount(): number {
    return this.sessions.size;
  }

  getActivePids(): number[] {
    const pids: number[] = [];
    for (const session of this.sessions.values()) {
      if (session.pid !== null) pids.push(session.pid);
    }
    return pids;
  }

  getSession(inputId: string): VideoCaptureSession | null {
    return this.sessions.get(inputId) ?? null;
  }

  async startCapture(config: InputDeviceConfig): Promise<VideoCaptureSession> {
    if (this.sessions.has(config.id)) {
      await this.stopCapture(config.id);
    }

    const args = buildVideoCaptureArgs(config);
    const width = Math.max(160, Math.round(config.width ?? 1280));
    const height = Math.max(90, Math.round(config.height ?? 720));
    const frameByteSize = Math.floor((width * height * 3) / 2); // yuv420p

    this.onStateChange(config.id, 'connecting');

    const proc = spawn(this.ffmpegBin, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const session: VideoCaptureSession = {
      inputId: config.id,
      config,
      proc,
      pid: proc.pid ?? null,
      startedAt: Date.now(),
      framesReceived: 0,
      lastError: null,
      errorCode: null,
      stopping: false,
    };
    this.sessions.set(config.id, session);

    let stderrBuf = '';
    let remainder: Uint8Array = Buffer.alloc(0);
    let markedLive = false;

    proc.stdout.on('data', (chunk: Buffer) => {
      if (session.stopping) return;
      remainder = remainder.length === 0 ? chunk : Buffer.concat([remainder, chunk]);
      while (remainder.length >= frameByteSize) {
        const frameBuf = remainder.subarray(0, frameByteSize);
        remainder = remainder.subarray(frameByteSize);
        session.framesReceived += 1;
        if (!markedLive) {
          markedLive = true;
          this.onStateChange(config.id, 'live');
        }
        this.pipeline.acquireAndPush({
          sourceId: config.id,
          width,
          height,
          pixelFormat: 'yuv420p' as VideoPixelFormat,
          data: new Uint8Array(frameBuf),
          gpuBacked: false,
        });
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < 16_384) {
        stderrBuf += chunk.toString('utf8');
      }
    });

    proc.on('error', (err) => {
      if (this.sessions.get(config.id) === session) {
        this.sessions.delete(config.id);
      }
      session.errorCode = 'CAPTURE_SPAWN_ERROR';
      session.lastError = err.message;
      this.onStateChange(config.id, 'error', {
        errorCode: session.errorCode,
        errorMessage: session.lastError,
      });
    });

    proc.on('close', (code) => {
      if (this.sessions.get(config.id) === session) {
        this.sessions.delete(config.id);
      }
      if (session.stopping) {
        this.onStateChange(config.id, 'disconnected');
        return;
      }
      const classified = classifyCaptureError(stderrBuf || `Capture process exited with code ${code}.`);
      session.errorCode = classified.code;
      session.lastError = classified.message;
      this.onStateChange(config.id, code === 0 ? 'disconnected' : 'error', {
        errorCode: classified.code,
        errorMessage: classified.message,
      });
    });

    return session;
  }

  async stopCapture(inputId: string): Promise<void> {
    const session = this.sessions.get(inputId);
    if (!session) return;
    session.stopping = true;
    this.sessions.delete(inputId);

    const proc = session.proc;
    if (proc.exitCode !== null || proc.signalCode !== null) {
      this.onStateChange(inputId, 'disconnected');
      return;
    }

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
      }, 2500);
      if (typeof killTimer.unref === 'function') killTimer.unref();
    });
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    await Promise.all(ids.map((id) => this.stopCapture(id)));
  }
}
