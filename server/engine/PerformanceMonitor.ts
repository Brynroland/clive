import { execFile } from 'node:child_process';
import os from 'node:os';
import type { PerformanceSnapshot, RecordingLifecycleState, StreamingLifecycleState } from './types.ts';

interface CpuTimesSnapshot {
  idle: number;
  total: number;
}

function readCpuTimes(): CpuTimesSnapshot {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

export interface PerformanceSources {
  getRenderingStats: () => {
    renderingFps: number;
    renderingLag: boolean;
    droppedRenderFrames: number;
  };
  getEncodingStats: () => {
    encodingFps: number;
    droppedFrames: number;
    encodingLag: boolean;
    activeEncoder: string | null;
    recordingStatus: RecordingLifecycleState;
    streamingStatus: StreamingLifecycleState;
  };
  getActiveCameraCount: () => number;
}

/**
 * Lightweight asynchronous performance monitor sampling OS CPU/RAM,
 * optional NVIDIA GPU/VRAM via nvidia-smi (when available), and live pipeline telemetry.
 */
export class PerformanceMonitor {
  private readonly sources: PerformanceSources;
  private prevCpu: CpuTimesSnapshot = readCpuTimes();
  private lastGpuSampleAt = 0;
  private gpuCache: {
    gpuPercent: number | null;
    gpuName: string | null;
    vramUsedBytes: number | null;
    vramTotalBytes: number | null;
  } = {
    gpuPercent: null,
    gpuName: null,
    vramUsedBytes: null,
    vramTotalBytes: null,
  };
  private nvidiaSmiAvailable: boolean | null = null;
  private gpuProbeInFlight = false;

  constructor(sources: PerformanceSources) {
    this.sources = sources;
  }

  private sampleGpuAsync(): void {
    if (this.nvidiaSmiAvailable === false || this.gpuProbeInFlight) return;
    const now = Date.now();
    if (now - this.lastGpuSampleAt < 5000) return;
    this.lastGpuSampleAt = now;
    this.gpuProbeInFlight = true;

    execFile(
      'nvidia-smi',
      [
        '--query-gpu=name,utilization.gpu,memory.used,memory.total',
        '--format=csv,noheader,nounits',
      ],
      { timeout: 2000 },
      (err, stdout) => {
        this.gpuProbeInFlight = false;
        if (err || !stdout.trim()) {
          this.nvidiaSmiAvailable = false;
          return;
        }
        this.nvidiaSmiAvailable = true;
        const line = stdout.trim().split(/\r?\n/)[0];
        const parts = line.split(',').map((s) => s.trim());
        if (parts.length >= 4) {
          this.gpuCache = {
            gpuName: parts[0] || null,
            gpuPercent: Number.isFinite(Number(parts[1])) ? Number(parts[1]) : null,
            vramUsedBytes: Number.isFinite(Number(parts[2])) ? Number(parts[2]) * 1024 * 1024 : null,
            vramTotalBytes: Number.isFinite(Number(parts[3])) ? Number(parts[3]) * 1024 * 1024 : null,
          };
        }
      }
    );
  }

  sample(): PerformanceSnapshot {
    const currCpu = readCpuTimes();
    const idleDelta = currCpu.idle - this.prevCpu.idle;
    const totalDelta = currCpu.total - this.prevCpu.total;
    this.prevCpu = currCpu;
    const cpuPercent =
      totalDelta > 0
        ? Math.max(0, Math.min(100, Math.round(((totalDelta - idleDelta) / totalDelta) * 1000) / 10))
        : 0;

    this.sampleGpuAsync();

    const ramTotalBytes = os.totalmem();
    const ramFreeBytes = os.freemem();
    const mem = process.memoryUsage();
    const render = this.sources.getRenderingStats();
    const encode = this.sources.getEncodingStats();

    return {
      timestamp: new Date().toISOString(),
      cpuPercent,
      cpuCores: os.cpus().length || 1,
      ramTotalBytes,
      ramUsedBytes: Math.max(0, ramTotalBytes - ramFreeBytes),
      ramFreeBytes,
      processRssBytes: mem.rss,
      processHeapUsedBytes: mem.heapUsed,
      gpuPercent: this.gpuCache.gpuPercent,
      gpuName: this.gpuCache.gpuName,
      vramUsedBytes: this.gpuCache.vramUsedBytes,
      vramTotalBytes: this.gpuCache.vramTotalBytes,
      renderingFps: render.renderingFps,
      outputFps: encode.encodingFps > 0 ? encode.encodingFps : render.renderingFps,
      encodingFps: encode.encodingFps,
      droppedFrames: render.droppedRenderFrames + encode.droppedFrames,
      renderingLag: render.renderingLag,
      encodingLag: encode.encodingLag,
      activeCameraCount: this.sources.getActiveCameraCount(),
      activeEncoder: encode.activeEncoder,
      recordingStatus: encode.recordingStatus,
      streamingStatus: encode.streamingStatus,
    };
  }
}
