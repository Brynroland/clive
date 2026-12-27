import type { EncoderStatsSnapshot } from './types.ts';

/**
 * Parses real FFmpeg `-stats` progress lines and tracks encoding FPS, bitrate,
 * dropped/dup frames, bytes written, queue depth, and encoding lag.
 */
export class EncoderStatistics {
  private framesEncoded = 0;
  private fps = 0;
  private bitrateKbps = 0;
  private droppedFrames = 0;
  private dupFrames = 0;
  private bytesWritten = 0;
  private encodingLag = false;
  private encodingLatencyMs = 0;
  private queueDepth = 0;
  private readonly maxQueueDepth: number;
  private readonly targetFps: number;
  private stderrBuf = '';

  constructor(targetFps = 30, maxQueueDepth = 64) {
    this.targetFps = Math.max(1, targetFps);
    this.maxQueueDepth = Math.max(4, maxQueueDepth);
  }

  ingestStderrChunk(chunk: string): void {
    if (this.stderrBuf.length < 32_768) {
      this.stderrBuf += chunk;
    } else {
      this.stderrBuf = chunk.slice(-4096);
    }
    const lines = this.stderrBuf.split(/[\r\n]+/);
    this.stderrBuf = lines.pop() ?? '';

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const frameM = line.match(/frame=\s*(\d+)/);
      const fpsM = line.match(/fps=\s*([\d.]+)/);
      const brM = line.match(/bitrate=\s*([\d.]+)\s*kbits\/s/);
      const dropM = line.match(/drop=\s*(\d+)/);
      const dupM = line.match(/dup=\s*(\d+)/);
      const sizeM = line.match(/size=\s*(\d+)\s*kB/i);
      const speedM = line.match(/speed=\s*([\d.]+)x/);

      if (frameM) this.framesEncoded = Number(frameM[1]);
      if (fpsM) {
        this.fps = Number(fpsM[1]);
        this.encodingLag = this.fps > 0 && this.fps < this.targetFps * 0.85;
      }
      if (brM) this.bitrateKbps = Math.round(Number(brM[1]));
      if (dropM) this.droppedFrames = Number(dropM[1]);
      if (dupM) this.dupFrames = Number(dupM[1]);
      if (sizeM) this.bytesWritten = Number(sizeM[1]) * 1024;
      if (speedM) {
        const speed = Number(speedM[1]);
        if (speed > 0) {
          this.encodingLatencyMs = Number(((1000 / this.targetFps) / speed).toFixed(2));
        }
      }
    }
  }

  recordQueueDepth(depth: number): void {
    this.queueDepth = Math.max(0, depth);
  }

  recordDroppedFrame(): void {
    this.droppedFrames++;
    this.encodingLag = true;
  }

  getSnapshot(): EncoderStatsSnapshot {
    return {
      framesEncoded: this.framesEncoded,
      fps: this.fps,
      bitrateKbps: this.bitrateKbps,
      droppedFrames: this.droppedFrames,
      dupFrames: this.dupFrames,
      bytesWritten: this.bytesWritten,
      encodingLag: this.encodingLag,
      encodingLatencyMs: this.encodingLatencyMs,
      queueDepth: this.queueDepth,
      maxQueueDepth: this.maxQueueDepth,
    };
  }
}
