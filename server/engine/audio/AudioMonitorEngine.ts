import type { AudioChannelConfig } from './types.ts';

/**
 * Dedicated local monitoring policy & anti-feedback hazard detector.
 * Prevents accidental acoustic feedback when open microphones are monitored
 * to local loudspeakers simultaneously.
 */
export class AudioMonitorEngine {
  private monitoringOutputGain = 1;
  private monitoringMuted = false;
  private feedbackProtectionEnabled = true;

  setMonitoringGain(gain: number): void {
    this.monitoringOutputGain = Math.max(0, Math.min(2, Number.isFinite(gain) ? gain : 1));
  }

  getMonitoringGain(): number {
    return this.monitoringOutputGain;
  }

  setMonitoringMuted(muted: boolean): void {
    this.monitoringMuted = Boolean(muted);
  }

  isMonitoringMuted(): boolean {
    return this.monitoringMuted;
  }

  setFeedbackProtectionEnabled(enabled: boolean): void {
    this.feedbackProtectionEnabled = Boolean(enabled);
  }

  isFeedbackProtectionEnabled(): boolean {
    return this.feedbackProtectionEnabled;
  }

  shouldMonitorChannel(channel: AudioChannelConfig, anySolo: boolean): boolean {
    if (this.monitoringMuted || channel.muted) return false;
    if (anySolo && !channel.solo) return false;
    return channel.monitorMode === 'monitor-only' || channel.monitorMode === 'monitor-and-output';
  }

  shouldSendToOutput(channel: AudioChannelConfig, anySolo: boolean): boolean {
    if (channel.muted) return false;
    if (anySolo && !channel.solo) return false;
    return channel.monitorMode === 'output-only' || channel.monitorMode === 'monitor-and-output';
  }

  getFeedbackWarnings(channels: AudioChannelConfig[]): string[] {
    if (!this.feedbackProtectionEnabled || this.monitoringMuted) return [];
    const warnings: string[] = [];
    for (const ch of channels) {
      if (ch.muted) continue;
      const isLiveMic =
        ch.inputType === 'internal-mic' ||
        ch.inputType === 'usb-mic' ||
        ch.inputType === 'wireless-mic';
      if (
        isLiveMic &&
        (ch.monitorMode === 'monitor-only' || ch.monitorMode === 'monitor-and-output')
      ) {
        warnings.push(
          `"${ch.name}" has live monitoring enabled — use headphones to prevent speaker-to-mic feedback loops.`
        );
      }
    }
    return warnings;
  }
}
