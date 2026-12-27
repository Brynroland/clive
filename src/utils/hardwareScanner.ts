import { HardwareScanResult } from '../types/broadcast';

function detectGpuInfo(): { vendor: string; renderer: string } {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) {
      return { vendor: 'Unavailable', renderer: 'Software Renderer' };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const vendor = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || 'Unknown GPU Vendor');
      const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || 'Unknown GPU');
      return { vendor, renderer };
    }
    return {
      vendor: String(gl.getParameter(gl.VENDOR) || 'Standard WebGL'),
      renderer: String(gl.getParameter(gl.RENDERER) || 'Hardware Accelerated'),
    };
  } catch {
    return { vendor: 'Unavailable', renderer: 'Standard Graphics' };
  }
}

function runCanvasBenchmarkFps(): number {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 30;

    const iterations = 18;
    const start = performance.now();
    for (let i = 0; i < iterations; i++) {
      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(1, '#334155');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#d97706';
      ctx.fillRect((i * 40) % 1600, 820, 420, 110);
      ctx.globalAlpha = 1;
      ctx.font = '600 42px sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('Brynetic Church Live Benchmark Frame', 120, 890);
    }
    const elapsedMs = Math.max(1, performance.now() - start);
    const fps = (iterations / elapsedMs) * 1000;
    return Math.round(Math.min(240, Math.max(15, fps)));
  } catch {
    return 30;
  }
}

export async function scanHardwareAndOptimize(): Promise<HardwareScanResult> {
  // Brief yield so UI updates scanning state smoothly
  await new Promise((r) => setTimeout(r, 250));

  const cpuCores = navigator.hardwareConcurrency || 4;
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { effectiveType?: string; downlink?: number };
  };
  const ramGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const networkType = nav.connection?.effectiveType || 'Unknown';
  const downlinkMbps =
    typeof nav.connection?.downlink === 'number' ? nav.connection.downlink : null;

  const gpu = detectGpuInfo();
  const benchmarkFps = runCanvasBenchmarkFps();

  const isDedicatedGpu = /nvidia|geforce|rtx|gtx|radeon|rx\s?\d|apple m[1-9]|intel arc/i.test(
    gpu.renderer
  );
  const effectiveRam = ramGb ?? 8;

  // Score system capability realistically
  let score = 0;
  if (cpuCores >= 12) score += 3;
  else if (cpuCores >= 8) score += 2;
  else if (cpuCores >= 4) score += 1;

  if (effectiveRam >= 16) score += 3;
  else if (effectiveRam >= 8) score += 2;
  else score += 1;

  if (isDedicatedGpu) score += 2;
  if (benchmarkFps >= 95) score += 2;
  else if (benchmarkFps >= 55) score += 1;

  // Cap streaming bitrate gently if downlink looks low
  const networkCapKbps =
    downlinkMbps !== null && downlinkMbps > 0
      ? Math.max(1800, Math.round(downlinkMbps * 1000 * 0.55))
      : 10000;

  let tier: HardwareScanResult['tier'] = 'Balanced';
  let resolution: '1280x720' | '1920x1080' = '1280x720';
  let fps: 30 | 60 = 30;
  let videoBitrateKbps = 4500;
  let audioBitrateKbps = 160;
  let recordResolution: '1280x720' | '1920x1080' = '1280x720';
  let recordBitrateKbps = 6000;
  let summary = '';

  if (score >= 8) {
    tier = 'Pro FHD';
    resolution = '1920x1080';
    fps = 60;
    videoBitrateKbps = Math.min(12000, networkCapKbps);
    audioBitrateKbps = 192;
    recordResolution = '1920x1080';
    recordBitrateKbps = 16000;
    summary = 'Strong GPU/CPU headroom detected. 1080p 60fps streaming and high-bitrate recording recommended.';
  } else if (score >= 6) {
    tier = 'Studio HD';
    resolution = '1920x1080';
    fps = 30;
    videoBitrateKbps = Math.min(6000, networkCapKbps);
    audioBitrateKbps = 160;
    recordResolution = '1920x1080';
    recordBitrateKbps = 8000;
    summary = 'Capable workstation detected. Crisp 1080p 30fps keeps sermon text and worship slides sharp with smooth encoding.';
  } else if (score >= 4) {
    tier = 'Balanced';
    resolution = '1280x720';
    fps = 30;
    videoBitrateKbps = Math.min(4500, networkCapKbps);
    audioBitrateKbps = 160;
    recordResolution = '1280x720';
    recordBitrateKbps = 6000;
    summary = 'Balanced setup detected. 720p 30fps delivers reliable live streaming without dropped frames during multi-cam switches.';
  } else {
    tier = 'Performance';
    resolution = '1280x720';
    fps = 30;
    videoBitrateKbps = Math.min(3000, networkCapKbps);
    audioBitrateKbps = 128;
    recordResolution = '1280x720';
    recordBitrateKbps = 4000;
    summary = 'Lightweight hardware detected. Conservative 720p 30fps bitrate prevents stutter and keeps CPU temperature low.';
  }

  // Round bitrate to clean preset steps
  const snapBitrate = (val: number) => {
    const steps = [2500, 3000, 4000, 4500, 6000, 8000, 12000, 16000, 20000, 25000];
    return steps.reduce((best, cur) => (Math.abs(cur - val) < Math.abs(best - val) ? cur : best), steps[0]);
  };

  videoBitrateKbps = snapBitrate(videoBitrateKbps);

  return {
    cpuCores,
    ramGb,
    gpuVendor: gpu.vendor,
    gpuRenderer: gpu.renderer.replace(/^ANGLE \((.*)\)$/, '$1').slice(0, 72),
    networkType,
    downlinkMbps,
    benchmarkFps,
    tier,
    summary,
    recommended: {
      resolution,
      fps,
      videoBitrateKbps,
      audioBitrateKbps,
      recordResolution,
      recordBitrateKbps,
    },
    scannedAt: new Date().toISOString(),
  };
}
