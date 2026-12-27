import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import type {
  CaptureBackend,
  CapturePlatform,
  MediaDeviceInfo,
  MediaDeviceType,
  VideoMode,
} from './types.ts';

function classifyVideoDeviceType(name: string): MediaDeviceType {
  const lower = name.toLowerCase();
  if (/\bsdi\b|decklink|aja|ultrastudio/.test(lower)) return 'sdi-capture';
  if (/\bhdmi\b|cam link|elgato|magewell|avermedia|capture|uvc|bmd|blackmagic/.test(lower)) {
    return 'hdmi-capture';
  }
  if (/\bintegrated\b|\binternal\b|\bfacetime\b|\bbuilt-in\b|\blaptop\b/.test(lower)) {
    return 'webcam';
  }
  return 'usb-camera';
}

function classifyAudioDeviceType(name: string, isOutput: boolean): MediaDeviceType {
  if (isOutput) return 'audio-output';
  const lower = name.toLowerCase();
  if (/interface|focusrite|scarlett|behringer|motu|presonus|yamaha|mackie|allen|line in|xlr|usb audio/.test(lower)) {
    return 'audio-interface';
  }
  return 'microphone';
}

export function parseDshowDevicesOutput(stderr: string): MediaDeviceInfo[] {
  const devices: MediaDeviceInfo[] = [];
  let section: 'video' | 'audio' | null = null;
  const seen = new Set<string>();

  for (const rawLine of stderr.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/directshow video devices/i.test(line)) {
      section = 'video';
      continue;
    }
    if (/directshow audio devices/i.test(line)) {
      section = 'audio';
      continue;
    }
    if (/alternative name/i.test(line)) continue;
    const match = line.match(/"([^"]+)"\s*(\((video|audio)\))?/i);
    if (!match) continue;
    const name = match[1].trim();
    if (!name || name === 'none') continue;
    const inferredKind = match[3]?.toLowerCase() === 'audio' ? 'audio-input' : match[3]?.toLowerCase() === 'video' ? 'video' : section === 'audio' ? 'audio-input' : section === 'video' ? 'video' : null;
    if (!inferredKind) continue;
    const key = `${inferredKind}:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);

    devices.push({
      id: `dshow:${inferredKind}:${name}`,
      name,
      type:
        inferredKind === 'video'
          ? classifyVideoDeviceType(name)
          : classifyAudioDeviceType(name, false),
      kind: inferredKind,
      backend: 'dshow',
      supportedResolutions: [],
      supportedFrameRates: [],
      supportedPixelFormats: [],
      modes: [],
      status: 'available',
    });
  }
  return devices;
}

export function parseDshowModesOutput(stderr: string): VideoMode[] {
  const modes: VideoMode[] = [];
  const seen = new Set<string>();

  for (const rawLine of stderr.split(/\r?\n/)) {
    const pixMatch = rawLine.match(/(?:pixel_format|vcodec)=([a-z0-9_]+)/i);
    const minMaxMatch = rawLine.match(
      /min\s+s=(\d+)x(\d+)\s+fps=([\d.]+)\s+max\s+s=(\d+)x(\d+)\s+fps=([\d.]+)/i
    );
    if (!minMaxMatch) continue;
    const width = Number(minMaxMatch[4]);
    const height = Number(minMaxMatch[5]);
    const fps = Math.round(Number(minMaxMatch[6]));
    const pixelFormat = pixMatch ? pixMatch[1].toLowerCase() : 'unknown';
    if (!width || !height || !fps) continue;
    const key = `${width}x${height}@${fps}:${pixelFormat}`;
    if (seen.has(key)) continue;
    seen.add(key);
    modes.push({ width, height, fps, pixelFormat });
  }
  return modes;
}

export function parseAvfoundationDevicesOutput(stderr: string): MediaDeviceInfo[] {
  const devices: MediaDeviceInfo[] = [];
  let section: 'video' | 'audio' | null = null;

  for (const rawLine of stderr.split(/\r?\n/)) {
    if (/avfoundation video devices/i.test(rawLine)) {
      section = 'video';
      continue;
    }
    if (/avfoundation audio devices/i.test(rawLine)) {
      section = 'audio';
      continue;
    }
    const match = rawLine.match(/\[(\d+)\]\s+(.+)$/);
    if (!match || !section) continue;
    const idx = match[1];
    const name = match[2].trim();
    const kind = section === 'video' ? 'video' : 'audio-input';
    devices.push({
      id: `avfoundation:${kind}:${idx}`,
      name,
      type: kind === 'video' ? classifyVideoDeviceType(name) : classifyAudioDeviceType(name, false),
      kind,
      backend: 'avfoundation',
      supportedResolutions: [],
      supportedFrameRates: [],
      supportedPixelFormats: [],
      modes: [],
      status: 'available',
    });
  }
  return devices;
}

function summarizeModes(modes: VideoMode[]): Pick<
  MediaDeviceInfo,
  'supportedResolutions' | 'supportedFrameRates' | 'supportedPixelFormats'
> {
  const resMap = new Map<string, { width: number; height: number }>();
  const fpsSet = new Set<number>();
  const pixSet = new Set<string>();
  for (const mode of modes) {
    resMap.set(`${mode.width}x${mode.height}`, { width: mode.width, height: mode.height });
    fpsSet.add(mode.fps);
    if (mode.pixelFormat && mode.pixelFormat !== 'unknown') pixSet.add(mode.pixelFormat);
  }
  return {
    supportedResolutions: Array.from(resMap.values()).sort(
      (a, b) => b.width * b.height - a.width * a.height
    ),
    supportedFrameRates: Array.from(fpsSet).sort((a, b) => b - a),
    supportedPixelFormats: Array.from(pixSet),
  };
}

function runCommandCapture(
  cmd: string,
  args: string[],
  timeoutMs = 5000
): Promise<{ code: number | null; stdout: string; stderr: string; error?: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let proc;
    try {
      proc = spawn(cmd, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({
        code: -1,
        stdout: '',
        stderr: '',
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill('SIGKILL');
      } catch {}
      resolve({ code: -1, stdout, stderr, error: `Command timed out after ${timeoutMs}ms` });
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    proc.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < 256_000) stdout += chunk.toString('utf8');
    });
    proc.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 256_000) stderr += chunk.toString('utf8');
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({ code: -1, stdout, stderr, error: err.message });
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({ code, stdout, stderr });
    });
  });
}

export class DeviceManager {
  private readonly ffmpegBin: string;
  private readonly platform: CapturePlatform;
  private devices: MediaDeviceInfo[] = [];
  private scanning = false;
  private lastScannedAt: string | null = null;
  private lastError: string | null = null;
  private scanInFlight: Promise<MediaDeviceInfo[]> | null = null;

  constructor(ffmpegBin = 'ffmpeg') {
    this.ffmpegBin = ffmpegBin;
    const rawPlatform = os.platform();
    this.platform =
      rawPlatform === 'win32' || rawPlatform === 'linux' || rawPlatform === 'darwin'
        ? rawPlatform
        : 'other';
  }

  getPlatform(): CapturePlatform {
    return this.platform;
  }

  getDefaultVideoBackend(): CaptureBackend {
    if (this.platform === 'win32') return 'dshow';
    if (this.platform === 'darwin') return 'avfoundation';
    return 'v4l2';
  }

  getDefaultAudioBackend(): CaptureBackend {
    if (this.platform === 'win32') return 'dshow';
    if (this.platform === 'darwin') return 'avfoundation';
    return 'pulse';
  }

  isScanning(): boolean {
    return this.scanning;
  }

  getLastScannedAt(): string | null {
    return this.lastScannedAt;
  }

  getLastError(): string | null {
    return this.lastError;
  }

  getDevices(): MediaDeviceInfo[] {
    return this.devices.map((d) => ({
      ...d,
      supportedResolutions: [...d.supportedResolutions],
      supportedFrameRates: [...d.supportedFrameRates],
      supportedPixelFormats: [...d.supportedPixelFormats],
      modes: d.modes.map((m) => ({ ...m })),
    }));
  }

  getDeviceById(deviceId: string): MediaDeviceInfo | null {
    const found = this.devices.find((d) => d.id === deviceId);
    return found ? { ...found, modes: found.modes.map((m) => ({ ...m })) } : null;
  }

  getCounts(): { videoCount: number; audioInputCount: number; audioOutputCount: number } {
    let videoCount = 0;
    let audioInputCount = 0;
    let audioOutputCount = 0;
    for (const d of this.devices) {
      if (d.kind === 'video') videoCount += 1;
      else if (d.kind === 'audio-input') audioInputCount += 1;
      else audioOutputCount += 1;
    }
    return { videoCount, audioInputCount, audioOutputCount };
  }

  async refreshDevices(): Promise<MediaDeviceInfo[]> {
    if (this.scanInFlight) return this.scanInFlight;
    this.scanning = true;
    this.lastError = null;
    this.scanInFlight = (async () => {
      try {
        let discovered: MediaDeviceInfo[] = [];
        if (this.platform === 'win32') {
          discovered = await this.scanWindowsDshow();
        } else if (this.platform === 'darwin') {
          discovered = await this.scanMacAvfoundation();
        } else if (this.platform === 'linux') {
          discovered = await this.scanLinuxDevices();
        }
        this.devices = discovered;
        this.lastScannedAt = new Date().toISOString();
        return this.getDevices();
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
        return this.getDevices();
      } finally {
        this.scanning = false;
        this.scanInFlight = null;
      }
    })();
    return this.scanInFlight;
  }

  async probeDeviceModes(deviceId: string): Promise<VideoMode[]> {
    const device = this.devices.find((d) => d.id === deviceId);
    if (!device || device.kind !== 'video') return [];

    let modes: VideoMode[] = [];
    if (device.backend === 'dshow' && this.platform === 'win32') {
      const res = await runCommandCapture(
        this.ffmpegBin,
        ['-hide_banner', '-list_options', 'true', '-f', 'dshow', '-i', `video=${device.name}`],
        6000
      );
      modes = parseDshowModesOutput(res.stderr);
    } else if (device.backend === 'v4l2' && this.platform === 'linux') {
      const devPath = device.id.replace(/^v4l2:/, '');
      const res = await runCommandCapture('v4l2-ctl', ['--device', devPath, '--list-formats-ext'], 4000);
      if (res.code === 0) {
        modes = this.parseV4l2Modes(res.stdout);
      }
    }

    if (modes.length > 0) {
      device.modes = modes;
      const summary = summarizeModes(modes);
      device.supportedResolutions = summary.supportedResolutions;
      device.supportedFrameRates = summary.supportedFrameRates;
      device.supportedPixelFormats = summary.supportedPixelFormats;
    }
    return modes;
  }

  private async scanWindowsDshow(): Promise<MediaDeviceInfo[]> {
    const res = await runCommandCapture(
      this.ffmpegBin,
      ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'],
      6000
    );
    const devices = parseDshowDevicesOutput(res.stderr);
    // Keep scanning non-blocking: return immediately without probing every device synchronously.
    return devices;
  }

  private async scanMacAvfoundation(): Promise<MediaDeviceInfo[]> {
    const res = await runCommandCapture(
      this.ffmpegBin,
      ['-hide_banner', '-f', 'avfoundation', '-list_devices', 'true', '-i', ''],
      6000
    );
    return parseAvfoundationDevicesOutput(res.stderr);
  }

  private async scanLinuxDevices(): Promise<MediaDeviceInfo[]> {
    const found: MediaDeviceInfo[] = [];

    // Real V4L2 video capture devices under /dev/video*
    try {
      const entries = await fs.promises.readdir('/dev');
      const videoNodes = entries.filter((name) => /^video\d+$/.test(name)).sort();
      for (const node of videoNodes) {
        const devPath = `/dev/${node}`;
        let label = devPath;
        const sysNamePath = `/sys/class/video4linux/${node}/name`;
        try {
          label = (await fs.promises.readFile(sysNamePath, 'utf8')).trim() || devPath;
        } catch {}
        found.push({
          id: `v4l2:${devPath}`,
          name: label,
          type: classifyVideoDeviceType(label),
          kind: 'video',
          backend: 'v4l2',
          supportedResolutions: [],
          supportedFrameRates: [],
          supportedPixelFormats: [],
          modes: [],
          status: 'available',
        });
      }
    } catch {
      // No /dev/video* nodes available in this container.
    }

    // Real ALSA capture/playback devices if arecord/aplay exist.
    const arecord = await runCommandCapture('arecord', ['-l'], 3000);
    if (arecord.code === 0) {
      for (const line of arecord.stdout.split(/\r?\n/)) {
        const match = line.match(/^card\s+(\d+):\s*([^,]+),\s*device\s+(\d+):\s*(.+)$/i);
        if (!match) continue;
        const card = match[1];
        const cardName = match[2].trim();
        const dev = match[3];
        const devName = match[4].trim();
        const name = `${cardName} — ${devName}`;
        found.push({
          id: `alsa:hw:${card},${dev}`,
          name,
          type: classifyAudioDeviceType(name, false),
          kind: 'audio-input',
          backend: 'alsa',
          supportedResolutions: [],
          supportedFrameRates: [],
          supportedPixelFormats: [],
          modes: [],
          status: 'available',
        });
      }
    }

    const aplay = await runCommandCapture('aplay', ['-l'], 3000);
    if (aplay.code === 0) {
      for (const line of aplay.stdout.split(/\r?\n/)) {
        const match = line.match(/^card\s+(\d+):\s*([^,]+),\s*device\s+(\d+):\s*(.+)$/i);
        if (!match) continue;
        const card = match[1];
        const cardName = match[2].trim();
        const dev = match[3];
        const devName = match[4].trim();
        const name = `${cardName} — ${devName}`;
        found.push({
          id: `alsa-out:hw:${card},${dev}`,
          name,
          type: 'audio-output',
          kind: 'audio-output',
          backend: 'alsa',
          supportedResolutions: [],
          supportedFrameRates: [],
          supportedPixelFormats: [],
          modes: [],
          status: 'available',
        });
      }
    }

    return found;
  }

  private parseV4l2Modes(stdout: string): VideoMode[] {
    const modes: VideoMode[] = [];
    const seen = new Set<string>();
    let currentFormat = 'unknown';
    let currentSize: { width: number; height: number } | null = null;

    for (const rawLine of stdout.split(/\r?\n/)) {
      const fmtMatch = rawLine.match(/'([A-Z0-9]{4})'/);
      if (fmtMatch && /\[[0-9]+\]/.test(rawLine)) {
        currentFormat = fmtMatch[1].toLowerCase();
        continue;
      }
      const sizeMatch = rawLine.match(/Size:\s+Discrete\s+(\d+)x(\d+)/i);
      if (sizeMatch) {
        currentSize = { width: Number(sizeMatch[1]), height: Number(sizeMatch[2]) };
        continue;
      }
      const fpsMatch = rawLine.match(/\(([\d.]+)\s+fps\)/i);
      if (fpsMatch && currentSize) {
        const fps = Math.round(Number(fpsMatch[1]));
        const key = `${currentSize.width}x${currentSize.height}@${fps}:${currentFormat}`;
        if (!seen.has(key) && fps > 0) {
          seen.add(key);
          modes.push({
            width: currentSize.width,
            height: currentSize.height,
            fps,
            pixelFormat: currentFormat,
          });
        }
      }
    }
    return modes;
  }
}
