import type { StreamConnectionState, StreamHealthWarning, StreamStatisticsSnapshot } from './types.ts';

/**
 * Evaluates live streaming telemetry to emit actionable health warnings.
 */
export class StreamHealthMonitor {
  evaluate(
    state: StreamConnectionState,
    stats: StreamStatisticsSnapshot,
    targetFps: number
  ): StreamHealthWarning[] {
    const warnings: StreamHealthWarning[] = [];
    const now = new Date().toISOString();

    if (state === 'reconnecting') {
      warnings.push({
        code: 'connection-loss',
        severity: 'critical',
        message: 'Stream connection lost — automatic reconnection in progress.',
        detectedAt: now,
      });
      return warnings;
    }

    if (state !== 'live') return warnings;

    if (stats.durationSeconds >= 5 && stats.actualBitrateKbps > 0 && stats.actualBitrateKbps < stats.targetBitrateKbps * 0.7) {
      warnings.push({
        code: 'low-bitrate',
        severity: stats.actualBitrateKbps < stats.targetBitrateKbps * 0.45 ? 'critical' : 'warn',
        message: `Outbound bitrate (${Math.round(stats.actualBitrateKbps)} kbps) is below target (${stats.targetBitrateKbps} kbps).`,
        detectedAt: now,
      });
    }

    const dropRatio = stats.framesEncoded > 0 ? stats.droppedFrames / (stats.framesEncoded + stats.droppedFrames) : 0;
    if (stats.droppedFrames >= 5 && dropRatio >= 0.01) {
      warnings.push({
        code: 'dropped-frames',
        severity: dropRatio >= 0.05 ? 'critical' : 'warn',
        message: `${stats.droppedFrames} frames dropped (${(dropRatio * 100).toFixed(1)}%).`,
        detectedAt: now,
      });
    }

    if (stats.encodingLag || (stats.durationSeconds >= 5 && stats.encodedFps > 0 && stats.encodedFps < targetFps * 0.85)) {
      warnings.push({
        code: 'encoder-overload',
        severity: 'warn',
        message: `Encoder running behind target (${stats.encodedFps.toFixed(1)}/${targetFps} fps, ${stats.encodingLatencyMs.toFixed(1)} ms/frame).`,
        detectedAt: now,
      });
    }

    if (stats.networkLatencyMs !== null && stats.networkLatencyMs > 250) {
      warnings.push({
        code: 'unstable-network',
        severity: 'warn',
        message: `High ingest latency (${stats.networkLatencyMs} ms RTT).`,
        detectedAt: now,
      });
    }

    return warnings;
  }
}
