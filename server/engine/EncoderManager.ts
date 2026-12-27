import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import {
  buildObsRecordingFfmpegArgs,
  selectRecordingEncoder,
  type ObsRecordingContainer,
  type ObsRecordingEncoderName,
} from '../recordingEncoder.ts';
import type {
  EncoderAvailability,
  EncoderFamily,
  EncoderSessionConfig,
  EncoderSessionSnapshot,
  EncoderSessionState,
  EncoderSessionStats,
} from './types.ts';

interface InternalEncoderSession {
  config: EncoderSessionConfig;
  encoderName: ObsRecordingEncoderName;
  proc: ChildProcessByStdio<Writable, null, Readable> | null;
  state: EncoderSessionState;
  startedAt: string | null;
  stoppedAt: string | null;
  stats: EncoderSessionStats;
  lastError: string | null;
  stderrTail: string;
  exitPromise: Promise<{ code: number | null; stderr: string }> | null;
}

function runProbe(ffmpegBin: string, args: string[], timeoutMs = 6000): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let proc;
    try {
      proc = spawn(ffmpegBin, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: err instanceof Error ? err.message : String(err) });
      return;
    }
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill('SIGKILL');
      } catch {}
      resolve({ code: -1, stdout, stderr });
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    proc.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < 512_000) stdout += chunk.toString('utf8');
    });
    proc.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 512_000) stderr += chunk.toString('utf8');
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({ code: -1, stdout, stderr: err.message });
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({ code, stdout, stderr });
    });
  });
}

function buildStreamingFfmpegArgs(
  config: EncoderSessionConfig,
  encoderName: ObsRecordingEncoderName
): string[] {
  const inputPath = config.inputPath ?? 'pipe:0';
  const gop = Math.max(config.fps, config.fps * Math.max(1, config.keyframeIntervalSeconds));
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-stats',
    '-fflags',
    '+genpts+discardcorrupt',
  ];

  if (inputPath === 'pipe:0') {
    args.push('-probesize', '128k', '-analyzeduration', '1000000', '-thread_queue_size', '1024');
  }
  args.push('-i', inputPath);

  args.push(
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    `scale=${config.width}:${config.height}:force_original_aspect_ratio=decrease:flags=fast_bilinear,pad=${config.width}:${config.height}:(ow-iw)/2:(oh-ih)/2`,
    '-r',
    String(config.fps),
    '-vsync',
    'cfr',
    '-c:v',
    encoderName,
    '-pix_fmt',
    'yuv420p',
    '-profile:v',
    config.profile,
    '-g',
    String(gop),
    '-keyint_min',
    String(gop),
    '-sc_threshold',
    '0',
    '-b:v',
    `${config.bitrateKbps}k`,
    '-minrate',
    `${config.bitrateKbps}k`,
    '-maxrate',
    `${config.bitrateKbps}k`,
    '-bufsize',
    `${config.bitrateKbps * 2}k`
  );

  if (encoderName === 'libx264') {
    args.push('-preset', 'veryfast', '-tune', 'zerolatency', '-threads', '0');
  } else if (encoderName === 'h264_nvenc') {
    args.push('-preset', 'p4', '-tune', 'ull', '-rc', 'cbr');
  } else if (encoderName === 'h264_qsv') {
    args.push('-preset', 'veryfast', '-look_ahead', '0');
  } else if (encoderName === 'h264_amf') {
    args.push('-quality', 'speed', '-rc', 'cbr');
  }

  args.push(
    '-af',
    'aresample=async=1000:first_pts=0',
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-b:a',
    `${config.audioBitrateKbps}k`,
    '-avoid_negative_ts',
    'make_zero',
    '-max_muxing_queue_size',
    '1024',
    '-f',
    config.container === 'mpegts' ? 'mpegts' : 'flv',
    config.outputTarget
  );

  return args;
}

/**
 * Runtime encoder discovery and independent session manager.
 * Each output (recording, streaming) owns its own encoder configuration and FFmpeg process.
 */
export class EncoderManager {
  private readonly ffmpegBin: string;
  private availability: EncoderAvailability = {
    ffmpegAvailable: false,
    ffmpegVersion: '',
    software: false,
    nvenc: false,
    qsv: false,
    amf: false,
    aac: false,
    opus: false,
    rtmp: false,
    srt: false,
    preferredHardware: null,
    checkedAt: null,
  };
  private readonly sessions = new Map<string, InternalEncoderSession>();

  constructor(ffmpegBin = 'ffmpeg') {
    this.ffmpegBin = ffmpegBin;
  }

  getAvailability(): EncoderAvailability {
    return { ...this.availability };
  }

  async detectEncoders(): Promise<EncoderAvailability> {
    const ver = await runProbe(this.ffmpegBin, ['-version'], 5000);
    if (ver.code !== 0) {
      this.availability = {
        ...this.availability,
        ffmpegAvailable: false,
        checkedAt: new Date().toISOString(),
      };
      return this.getAvailability();
    }

    const ffmpegVersion = (ver.stdout.split('\n')[0] || '').trim();
    const [encRes, protoRes] = await Promise.all([
      runProbe(this.ffmpegBin, ['-hide_banner', '-encoders'], 6000),
      runProbe(this.ffmpegBin, ['-hide_banner', '-protocols'], 5000),
    ]);

    const encText = `${encRes.stdout}\n${encRes.stderr}`;
    const protoOutput = (`${protoRes.stdout}\n${protoRes.stderr}`).split(/\bOutput:\s*/).pop() ?? '';

    const compiled = {
      software: /\blibx264\b/.test(encText),
      nvenc: /\bh264_nvenc\b/.test(encText),
      qsv: /\bh264_qsv\b/.test(encText),
      amf: /\bh264_amf\b/.test(encText),
      aac: /\baac\b/.test(encText),
      opus: /\blibopus\b/.test(encText),
    };

    // Actually test-encode 1 frame to confirm real hardware + driver support (not just compiled flag).
    const testHw = async (name: 'h264_nvenc' | 'h264_qsv' | 'h264_amf'): Promise<boolean> => {
      const r = await runProbe(
        this.ffmpegBin,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=c=black:s=128x128:r=1',
          '-frames:v',
          '1',
          '-c:v',
          name,
          '-f',
          'null',
          '-',
        ],
        6000
      );
      return r.code === 0;
    };

    const [nvenc, qsv, amf] = await Promise.all([
      compiled.nvenc ? testHw('h264_nvenc') : false,
      compiled.qsv ? testHw('h264_qsv') : false,
      compiled.amf ? testHw('h264_amf') : false,
    ]);

    const preferredHardware: EncoderFamily | null = nvenc
      ? 'nvenc'
      : qsv
      ? 'qsv'
      : amf
      ? 'amf'
      : null;

    this.availability = {
      ffmpegAvailable: true,
      ffmpegVersion,
      software: compiled.software,
      nvenc,
      qsv,
      amf,
      aac: compiled.aac,
      opus: compiled.opus,
      rtmp: protoRes.code === 0 && /^\s*rtmp\s*$/m.test(protoOutput),
      srt: protoRes.code === 0 && /^\s*srt\s*$/m.test(protoOutput),
      preferredHardware,
      checkedAt: new Date().toISOString(),
    };

    return this.getAvailability();
  }

  resolveEncoderName(requested: 'auto' | EncoderFamily): ObsRecordingEncoderName {
    return selectRecordingEncoder(requested, {
      software: this.availability.software,
      nvenc: this.availability.nvenc,
      qsv: this.availability.qsv,
      amf: this.availability.amf,
    });
  }

  startSession(config: EncoderSessionConfig): EncoderSessionSnapshot {
    if (this.sessions.has(config.id)) {
      throw new Error(`Encoder session "${config.id}" already exists.`);
    }
    const encoderName = this.resolveEncoderName(config.requestedEncoder);
    const args =
      config.purpose === 'streaming'
        ? buildStreamingFfmpegArgs(config, encoderName)
        : buildObsRecordingFfmpegArgs({
            inputPath: config.inputPath ?? 'pipe:0',
            outputPath: config.outputTarget,
            format: (config.container === 'flv' || config.container === 'mpegts'
              ? 'mkv'
              : config.container) as ObsRecordingContainer,
            presetMode: config.presetMode,
            encoderName,
            rateControl: config.rateControl,
            bitrateKbps: config.bitrateKbps,
            qualityLevel: config.qualityLevel,
            targetUsage: config.targetUsage,
            profile: config.profile,
            keyframeSeconds: config.keyframeIntervalSeconds,
            latency: config.latency,
            bFrames: config.bFrames,
            audioTrack: 1,
            audioBitrateKbps: config.audioBitrateKbps,
            width: config.width,
            height: config.height,
            fps: config.fps,
          });

    const logIdx = args.indexOf('-loglevel');
    if (logIdx >= 0 && !args.includes('-stats')) {
      args.splice(logIdx + 2, 0, '-stats');
    }

    const session: InternalEncoderSession = {
      config: { ...config },
      encoderName,
      proc: null,
      state: 'starting',
      startedAt: new Date().toISOString(),
      stoppedAt: null,
      stats: {
        framesEncoded: 0,
        fps: 0,
        bitrateKbps: 0,
        droppedFrames: 0,
        dupFrames: 0,
        bytesWritten: 0,
        encodingLag: false,
      },
      lastError: null,
      stderrTail: '',
      exitPromise: null,
    };

    const proc = spawn(this.ffmpegBin, args, {
      shell: false,
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    session.proc = proc;
    session.state = 'running';

    let stderrBuf = '';
    proc.stdin.on('error', () => {
      // Ignore EPIPE during flush/shutdown.
    });
    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (stderrBuf.length < 32_768) {
        stderrBuf += text;
      } else {
        stderrBuf = text.slice(-4096);
      }
      session.stderrTail = (session.stderrTail + text).slice(-4096);
      const lines = stderrBuf.split(/[\r\n]+/);
      stderrBuf = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        const frameM = line.match(/frame=\s*(\d+)/);
        const fpsM = line.match(/fps=\s*([\d.]+)/);
        const brM = line.match(/bitrate=\s*([\d.]+)\s*kbits\/s/);
        const dropM = line.match(/drop=\s*(\d+)/);
        const dupM = line.match(/dup=\s*(\d+)/);
        const sizeM = line.match(/size=\s*(\d+)\s*kB/i);
        if (frameM || fpsM || brM || dropM || dupM || sizeM) {
          if (frameM) session.stats.framesEncoded = Number(frameM[1]);
          if (fpsM) {
            session.stats.fps = Number(fpsM[1]);
            session.stats.encodingLag =
              session.stats.fps > 0 && session.stats.fps < config.fps * 0.85;
          }
          if (brM) session.stats.bitrateKbps = Math.round(Number(brM[1]));
          if (dropM) session.stats.droppedFrames = Number(dropM[1]);
          if (dupM) session.stats.dupFrames = Number(dupM[1]);
          if (sizeM) session.stats.bytesWritten = Number(sizeM[1]) * 1024;
        }
      }
    });

    session.exitPromise = new Promise<{ code: number | null; stderr: string }>((resolve) => {
      proc.on('error', (err) => {
        session.state = 'error';
        session.lastError = err.message;
        session.stoppedAt = new Date().toISOString();
        this.sessions.delete(config.id);
        resolve({ code: -1, stderr: err.message });
      });
      proc.on('close', (code) => {
        session.stoppedAt = new Date().toISOString();
        session.state = code === 0 ? 'stopped' : session.state === 'flushing' ? 'stopped' : 'error';
        if (code !== 0 && !session.lastError) {
          session.lastError = session.stderrTail.trim().slice(-400) || `FFmpeg exited with code ${code}.`;
        }
        this.sessions.delete(config.id);
        resolve({ code, stderr: session.stderrTail });
      });
    });

    this.sessions.set(config.id, session);
    return this.toSnapshot(session);
  }

  writeChunk(sessionId: string, chunk: Buffer | Uint8Array): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || !session.proc || session.state !== 'running') return false;
    if (session.proc.stdin.destroyed || !session.proc.stdin.writable) return false;
    // Apply backpressure limit (16 MB) to prevent unbounded memory growth.
    if (session.proc.stdin.writableLength > 16 * 1024 * 1024) {
      session.stats.droppedFrames += 1;
      session.stats.encodingLag = true;
      return false;
    }
    session.proc.stdin.write(chunk);
    return true;
  }

  async flushAndStop(
    sessionId: string,
    timeoutMs = 8000
  ): Promise<{ ok: boolean; code: number | null; stderr: string; snapshot: EncoderSessionSnapshot | null }> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { ok: true, code: 0, stderr: '', snapshot: null };
    }

    session.state = 'flushing';
    const proc = session.proc;
    if (proc && !proc.stdin.destroyed) {
      try {
        proc.stdin.end();
      } catch {}
    }

    const waitExit = session.exitPromise ?? Promise.resolve({ code: 0, stderr: '' });
    let timer: ReturnType<typeof setTimeout> | null = null;
    const outcome = await Promise.race([
      waitExit,
      new Promise<{ code: number | null; stderr: string }>((resolve) => {
        timer = setTimeout(() => {
          if (proc && proc.exitCode === null && proc.signalCode === null) {
            try {
              proc.kill('SIGTERM');
            } catch {}
            const hardKill = setTimeout(() => {
              if (proc.exitCode === null && proc.signalCode === null) {
                try {
                  proc.kill('SIGKILL');
                } catch {}
              }
            }, 2000);
            if (typeof hardKill.unref === 'function') hardKill.unref();
          }
          resolve({ code: -1, stderr: 'Encoder flush timed out and was terminated.' });
        }, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
    if (timer) clearTimeout(timer);
    this.sessions.delete(sessionId);

    return {
      ok: outcome.code === 0,
      code: outcome.code,
      stderr: outcome.stderr,
      snapshot: this.toSnapshot(session),
    };
  }

  getSessionSnapshot(sessionId: string): EncoderSessionSnapshot | null {
    const session = this.sessions.get(sessionId);
    return session ? this.toSnapshot(session) : null;
  }

  listActiveSessions(): EncoderSessionSnapshot[] {
    return Array.from(this.sessions.values()).map((s) => this.toSnapshot(s));
  }

  getActivePids(): number[] {
    const pids: number[] = [];
    for (const s of this.sessions.values()) {
      if (s.proc?.pid) pids.push(s.proc.pid);
    }
    return pids;
  }

  async waitForExit(sessionId: string): Promise<{ code: number | null; stderr: string }> {
    const session = this.sessions.get(sessionId);
    if (!session?.exitPromise) return { code: 0, stderr: '' };
    return session.exitPromise;
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    await Promise.all(ids.map((id) => this.flushAndStop(id, 4000)));
  }

  private toSnapshot(session: InternalEncoderSession): EncoderSessionSnapshot {
    return {
      id: session.config.id,
      purpose: session.config.purpose,
      encoderName: session.encoderName,
      state: session.state,
      outputTarget: session.config.outputTarget,
      startedAt: session.startedAt,
      stoppedAt: session.stoppedAt,
      stats: { ...session.stats },
      lastError: session.lastError,
      pid: session.proc?.pid ?? null,
    };
  }
}
