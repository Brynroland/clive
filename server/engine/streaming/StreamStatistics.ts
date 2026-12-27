import type { StreamStatisticsSnapshot } from './types.ts';

/**
 * Parses real FFmpeg `-stats` stderr telemetry for live streaming outputs.
 */
export class StreamStatistics {
  private readonly targetFps: number;
  private readonly targetBitrateKbps: number;
  private framesEncoded = 0;
  private encodedFps = 0;
  private actualBitrateKbps = 0;
  private bytesSent = 0;
  private droppedFrames = 0;
  private dupFrames = 0;
  private encodingLatencyMs = 0;
  private encodingLag = false;
  private networkLatencyMs: number | null = null;
  private startedAtMs = 0;
  private lastSampleMs = 0;
  private lastBytes = 0;
  private networkThroughputBps = 0;

  constructor(targetFps: number, targetBitrateKbps: number) {
    this.targetFps = Math.max(1, targetFps);
    this.targetBitrateKbps = Math.max(100, targetBitrateKbps);
  }

  markStarted(now = Date.now()): void {
    this.startedAtMs = now;
    this.lastSampleMs = now;
    this.lastBytes = 0;
  }

  setNetworkLatencyMs(latencyMs: number | null): void {
    this.networkLatencyMs = latencyMs;
  }

  recordDroppedFrame(count = 1): void {
    this.droppedFrames += Math.max(1, count);
  }

  ingestStderrChunk(chunk: string, now = Date.now()): boolean {
    let sawFrame = false;
    const frameMatch = chunk.match(/frame=\s*(\d+)/);
    if (frameMatch) {
      const n = Number(frameMatch[1]);
      if (Number.isFinite(n)) {
        this.framesEncoded = n;
        if (n > 0) sawFrame = true;
      }
    }
    const fpsMatch = chunk.match(/fps=\s*([0-9.]+)/);
    if (fpsMatch) {
      const f = Number(fpsMatch[1]);
      if (Number.isFinite(f)) this.encodedFps = f;
    }
    const brMatch = chunk.match(/bitrate=\s*([0-9.]+)\s*kbits\/s/i);
    if (brMatch) {
      const b = Number(brMatch[1]);
      if (Number.isFinite(b)) this.actualBitrateKbps = b;
    }
    const sizeMatch = chunk.match(/size=\s*(\d+)\s*kB/i);
    if (sizeMatch) {
      const kb = Number(sizeMatch[1]);
      if (Number.isFinite(kb)) {
        const nextBytes = kb * 1024;
        const dtSec = Math.max(0.1, (now - this.lastSampleMs) / 1000);
        if (nextBytes >= this.lastBytes) {
          this.networkThroughputBps = Math.round((nextBytes - this.lastBytes) / dtSec);
        }
        this.lastBytes = nextBytes;
        this.lastSampleMs = now;
        this.bytesSent = nextBytes;
      }
    }
    const dropMatch = chunk.match(/drop=\s*(\d+)/);
    if (dropMatch) {
      const d = Number(dropMatch[1]);
      if (Number.isFinite(d)) this.droppedFrames = Math.max(this.droppedFrames, d);
    }
    const dupMatch = chunk.match(/dup=\s*(\d+)/);
    if (dupMatch) {
      const d = Number(dupMatch[1]);
      if (Number.isFinite(d)) this.dupFrames = d;
    }
    const speedMatch = chunk.match(/speed=\s*([0-9.]+)x/i);
    if (speedMatch) {
      const spd = Number(speedMatch[1]);
      if (Number.isFinite(spd) && spd > 0) {
        this.encodingLatencyMs = Number(((1000 / this.targetFps) / spd).toFixed(2));
        this.encodingLag = spd < 0.92;
      }
    }
    return sawFrame;
  }

  getSnapshot(now = Date.now()): StreamStatisticsSnapshot {
    return {
      framesEncoded: this.framesEncoded,
      encodedFps: this.encodedFps,
      targetBitrateKbps: this.targetBitrateKbps,
      actualBitrateKbps: this.actualBitrateKbps,
      networkThroughputBps: this.networkThroughputBps,
      bytesSent: this.bytesSent,
      droppedFrames: this.droppedFrames,
      dupFrames: this.dupFrames,
      encodingLatencyMs: this.encodingLatencyMs,
      encodingLag: this.encodingLag,
      networkLatencyMs: this.networkLatencyMs,
      durationSeconds: this.startedAtMs > 0 ? Math.max(0, Math.floor((now - this.startedAtMs) / 1000)) : 0,
    };
  }
}
