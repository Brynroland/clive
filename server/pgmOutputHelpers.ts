import { buildSrtOutputUrl } from '../src/utils/srtUrl.ts';

export type PgmOutputId = 'rtmp' | 'srt';
export type PgmOutputEncoder = 'auto' | 'software' | 'nvenc' | 'qsv' | 'amf';
export type PgmOutputPreset = 'fast' | 'balanced' | 'quality';
export type PgmSrtMode = 'caller' | 'listener' | 'rendezvous';

export interface ValidatedPgmOutput {
  id: PgmOutputId;
  protocol: PgmOutputId;
  outputUrl: string;
  secret: string;
  width: number;
  height: number;
  fps: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  encoder: PgmOutputEncoder;
  preset: PgmOutputPreset;
  reconnectLimit: number;
}

export type PgmOutputValidation =
  | { ok: true; value: ValidatedPgmOutput }
  | { ok: false; error: string };

const STREAM_KEY_PATTERN = /^[A-Za-z0-9._~!$&'()*+,;=:@%-]{1,256}$/;
const FPS_OPTIONS = [25, 30, 50, 60];
const ENCODERS: PgmOutputEncoder[] = ['auto', 'software', 'nvenc', 'qsv', 'amf'];
const PRESETS: PgmOutputPreset[] = ['fast', 'balanced', 'quality'];
const SRT_MODES: PgmSrtMode[] = ['caller', 'listener', 'rendezvous'];

export function validatePgmOutputConfig(input: unknown): PgmOutputValidation {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Output configuration is required.' };
  }
  const config = input as Record<string, unknown>;
  const id = config['id'];
  if (id !== 'rtmp' && id !== 'srt') {
    return { ok: false, error: 'Select RTMP or SRT output.' };
  }

  const fps = Number(config['fps']);
  if (!FPS_OPTIONS.includes(fps)) {
    return { ok: false, error: 'Frame rate must be 25, 30, 50, or 60 FPS.' };
  }
  const resolution = config['resolution'];
  if (resolution !== '1280x720' && resolution !== '1920x1080') {
    return { ok: false, error: 'Output resolution must be 1280×720 or 1920×1080.' };
  }
  const videoBitrateKbps = Number(config['videoBitrateKbps']);
  if (!Number.isInteger(videoBitrateKbps) || videoBitrateKbps < 2500 || videoBitrateKbps > 25000) {
    return { ok: false, error: 'Video bitrate must be between 2,500 and 25,000 Kbps.' };
  }
  const audioBitrateKbps = Number(config['audioBitrateKbps']);
  if (!Number.isInteger(audioBitrateKbps) || audioBitrateKbps < 128 || audioBitrateKbps > 320) {
    return { ok: false, error: 'Audio bitrate must be between 128 and 320 Kbps.' };
  }

  const encoder = ENCODERS.includes(config['encoder'] as PgmOutputEncoder)
    ? (config['encoder'] as PgmOutputEncoder)
    : 'auto';
  const requestedPreset = config['preset'] ?? config['encoderPreset'];
  const preset = PRESETS.includes(requestedPreset as PgmOutputPreset)
    ? (requestedPreset as PgmOutputPreset)
    : 'balanced';

  let outputUrl = '';
  let secret = '';
  if (id === 'rtmp') {
    const rawUrl = config['rtmpUrl'];
    const rawKey = config['streamKey'];
    if (typeof rawUrl !== 'string' || typeof rawKey !== 'string') {
      return { ok: false, error: 'RTMP server URL and stream key are required.' };
    }
    secret = rawKey.trim();
    if (!STREAM_KEY_PATTERN.test(secret)) {
      return { ok: false, error: 'Enter a valid RTMP stream key.' };
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      return { ok: false, error: 'Enter a valid RTMP or RTMPS server URL.' };
    }
    if (
      (parsed.protocol !== 'rtmp:' && parsed.protocol !== 'rtmps:') ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash ||
      !parsed.pathname ||
      parsed.pathname === '/'
    ) {
      return {
        ok: false,
        error:
          'RTMP URL must include a server and application path, without embedded credentials or query parameters.',
      };
    }
    const path = parsed.pathname.replace(/\/+$/, '');
    outputUrl = `${parsed.protocol}//${parsed.host}${path}/${encodeURIComponent(secret)}`;
  } else {
    const address = config['srtAddress'];
    const port = Number(config['srtPort']);
    const mode = config['srtMode'];
    const latencyMs = Number(config['srtLatencyMs']);
    const streamId = config['srtStreamId'];
    const passphrase = config['srtPassphrase'];
    if (
      typeof address !== 'string' ||
      !address.trim() ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    ) {
      return { ok: false, error: 'Enter a valid SRT address and port (1–65535).' };
    }
    if (!SRT_MODES.includes(mode as PgmSrtMode)) {
      return { ok: false, error: 'SRT mode must be Caller, Listener, or Rendezvous.' };
    }
    if (!Number.isInteger(latencyMs) || latencyMs < 20 || latencyMs > 8000) {
      return { ok: false, error: 'SRT latency must be between 20 and 8,000 milliseconds.' };
    }
    if (
      streamId !== undefined &&
      (typeof streamId !== 'string' || streamId.length > 512 || /[\r\n\0]/.test(streamId))
    ) {
      return { ok: false, error: 'SRT Stream ID must be at most 512 characters with no control characters.' };
    }
    if (
      passphrase !== undefined &&
      (typeof passphrase !== 'string' ||
        (passphrase.length > 0 &&
          (Buffer.byteLength(passphrase, 'utf8') < 10 ||
            Buffer.byteLength(passphrase, 'utf8') > 79 ||
            /[\r\n\0]/.test(passphrase))))
    ) {
      return { ok: false, error: 'SRT passphrase must be 10–79 UTF-8 bytes with no control characters.' };
    }

    const host = address.trim();
    const urlHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
    let parsed: URL;
    try {
      parsed = new URL(`srt://${urlHost}:${port}`);
    } catch {
      return { ok: false, error: 'Enter a valid SRT hostname or IP address.' };
    }
    if (
      !parsed.hostname ||
      parsed.username ||
      parsed.password ||
      (parsed.pathname !== '' && parsed.pathname !== '/') ||
      parsed.search ||
      parsed.hash
    ) {
      return { ok: false, error: 'Enter only an SRT hostname or IP address.' };
    }
    outputUrl = buildSrtOutputUrl(
      address,
      port,
      mode as PgmSrtMode,
      latencyMs,
      typeof streamId === 'string' ? streamId : '',
      typeof passphrase === 'string' ? passphrase : ''
    );
    secret = typeof passphrase === 'string' ? passphrase : '';
  }

  return {
    ok: true,
    value: {
      id,
      protocol: id,
      outputUrl,
      secret,
      width: resolution === '1920x1080' ? 1920 : 1280,
      height: resolution === '1920x1080' ? 1080 : 720,
      fps,
      videoBitrateKbps,
      audioBitrateKbps,
      encoder,
      preset,
      reconnectLimit: 3,
    },
  };
}
