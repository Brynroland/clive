import { performance } from 'node:perf_hooks';
import type { AudioCaptureManager } from '../AudioCaptureManager.ts';
import type { DeviceManager } from '../DeviceManager.ts';
import { AudioBusManager, STANDARD_BUS_IDS } from './AudioBusManager.ts';
import { AudioCaptureEngine } from './AudioCaptureEngine.ts';
import { AudioChannelManager, type CreateAudioChannelInput } from './AudioChannelManager.ts';
import { AudioDeviceManager } from './AudioDeviceManager.ts';
import { AudioFilterEngine, analyzeAndBuildVoiceEnhancement } from './AudioFilterEngine.ts';
import { AudioMeterEngine } from './AudioMeterEngine.ts';
import { AudioMonitorEngine } from './AudioMonitorEngine.ts';
import { AudioOutputManager } from './AudioOutputManager.ts';
import { AudioPlaybackEngine } from './AudioPlaybackEngine.ts';
import { AudioRoutingManager } from './AudioRoutingManager.ts';
import { AudioSyncManager } from './AudioSyncManager.ts';
import {
  dbToLinear,
  type AudioBusId,
  type AudioChannelConfig,
  type AudioFilterNodeConfig,
  type AudioMixerSnapshot,
  type AudioOutputProfile,
  type AudioOutputTarget,
  type EnhanceVoicePreset,
  type VoiceAnalysisReport,
} from './types.ts';

export interface MixBlockResult {
  programLeft: Float32Array;
  programRight: Float32Array;
  recordingLeft: Float32Array;
  recordingRight: Float32Array;
  streamingLeft: Float32Array;
  streamingRight: Float32Array;
  monitoringLeft: Float32Array;
  monitoringRight: Float32Array;
  aux1Left: Float32Array;
  aux1Right: Float32Array;
  aux2Left: Float32Array;
  aux2Right: Float32Array;
  processTimeMs: number;
}

/**
 * Real-time, zero-blocking multi-channel broadcast audio mixer engine.
 * Independent of React and Electron renderer processes.
 *
 * Pre-allocates scratch buffers for block processing so steady-state mixing
 * performs zero heap allocations per audio callback.
 */
export class AudioMixer {
  readonly sampleRate: 44100 | 48000;
  readonly bufferSize: number;

  readonly devices: AudioDeviceManager;
  readonly capture: AudioCaptureEngine;
  readonly playback: AudioPlaybackEngine;
  readonly channels: AudioChannelManager;
  readonly buses: AudioBusManager;
  readonly routing: AudioRoutingManager;
  readonly meters: AudioMeterEngine;
  readonly filters: AudioFilterEngine;
  readonly monitor: AudioMonitorEngine;
  readonly sync: AudioSyncManager;
  readonly outputs: AudioOutputManager;

  // Pre-allocated scratch and output buffers
  private readonly chScratchL: Float32Array;
  private readonly chScratchR: Float32Array;
  private readonly busBuffers = new Map<AudioBusId, { left: Float32Array; right: Float32Array }>();
  private readonly outBuffers: Record<AudioOutputTarget, { left: Float32Array; right: Float32Array }>;
  private readonly recentSamples = new Map<string, { buf: Float32Array; writeIdx: number; filled: number }>();

  private lastProcessTimeMs = 0;
  private avgProcessTimeMs = 0;
  private blocksProcessed = 0;

  constructor(options?: {
    sampleRate?: 44100 | 48000;
    bufferSize?: number;
    deviceManager?: DeviceManager | null;
    captureManager?: AudioCaptureManager | null;
  }) {
    this.sampleRate = options?.sampleRate === 44100 ? 44100 : 48000;
    this.bufferSize = Math.max(64, Math.min(4096, options?.bufferSize ?? 256));

    this.devices = new AudioDeviceManager(options?.deviceManager ?? null);
    this.capture = new AudioCaptureEngine({ captureManager: options?.captureManager ?? null });
    this.playback = new AudioPlaybackEngine(16384);
    this.channels = new AudioChannelManager();
    this.buses = new AudioBusManager();
    this.routing = new AudioRoutingManager(this.buses);
    this.meters = new AudioMeterEngine({ decayDbPerSec: 24, peakHoldMs: 1500 });
    this.filters = new AudioFilterEngine();
    this.monitor = new AudioMonitorEngine();
    this.sync = new AudioSyncManager(this.sampleRate, 1000);
    this.outputs = new AudioOutputManager();

    this.chScratchL = new Float32Array(this.bufferSize);
    this.chScratchR = new Float32Array(this.bufferSize);

    for (const id of STANDARD_BUS_IDS) {
      this.busBuffers.set(id, {
        left: new Float32Array(this.bufferSize),
        right: new Float32Array(this.bufferSize),
      });
      this.meters.ensure(`bus:${id}`);
    }

    this.outBuffers = {
      program: { left: new Float32Array(this.bufferSize), right: new Float32Array(this.bufferSize) },
      recording: { left: new Float32Array(this.bufferSize), right: new Float32Array(this.bufferSize) },
      streaming: { left: new Float32Array(this.bufferSize), right: new Float32Array(this.bufferSize) },
      monitoring: { left: new Float32Array(this.bufferSize), right: new Float32Array(this.bufferSize) },
      aux1: { left: new Float32Array(this.bufferSize), right: new Float32Array(this.bufferSize) },
      aux2: { left: new Float32Array(this.bufferSize), right: new Float32Array(this.bufferSize) },
    };
  }

  addChannel(input: CreateAudioChannelInput): AudioChannelConfig {
    const ch = this.channels.add(input);
    this.capture.ensureBuffer(ch.id);
    this.meters.ensure(`ch:${ch.id}`);
    this.sync.ensureChannel(ch.id, ch.syncOffsetMs);
    this.routing.ensureChannel(ch.id, ['program', 'recording', 'streaming'], ch.recordingTracks);
    this.recentSamples.set(ch.id, {
      buf: new Float32Array(this.sampleRate), // 1s analysis ring for ENHANCE VOICE
      writeIdx: 0,
      filled: 0,
    });
    return ch;
  }

  removeChannel(channelId: string): boolean {
    const ok = this.channels.remove(channelId);
    this.capture.removeBuffer(channelId);
    this.meters.remove(`ch:${channelId}`);
    this.filters.removeOwner(`ch:${channelId}`);
    this.sync.removeChannel(channelId);
    this.routing.removeChannel(channelId);
    this.recentSamples.delete(channelId);
    return ok;
  }

  updateChannel(
    channelId: string,
    patch: Partial<Omit<AudioChannelConfig, 'id' | 'meter'>>
  ): AudioChannelConfig {
    const updated = this.channels.update(channelId, patch);
    if (patch.syncOffsetMs !== undefined) {
      this.sync.setChannelOffsetMs(channelId, updated.syncOffsetMs);
    }
    if (patch.recordingTracks !== undefined) {
      this.routing.setChannelTracks(channelId, updated.recordingTracks);
    }
    return updated;
  }

  setChannelFilters(channelId: string, filters: AudioFilterNodeConfig[]): AudioChannelConfig {
    return this.channels.update(channelId, { filters });
  }

  enhanceVoice(channelId: string, preset: EnhanceVoicePreset): {
    channel: AudioChannelConfig;
    report: VoiceAnalysisReport;
  } {
    const ch = this.channels.getInternal(channelId);
    if (!ch) throw new Error(`Audio channel not found: ${channelId}`);

    const hist = this.recentSamples.get(channelId);
    let analysisSamples: Float32Array;
    if (hist && hist.filled > 0) {
      analysisSamples = hist.buf.subarray(0, hist.filled);
    } else {
      analysisSamples = new Float32Array(0);
    }

    const { filters, report } = analyzeAndBuildVoiceEnhancement(
      analysisSamples,
      this.sampleRate,
      preset
    );
    const updated = this.channels.update(channelId, {
      filters,
      enhancementPreset: preset,
      enhancementBypassed: false,
    });
    return { channel: updated, report };
  }

  toggleEnhancementBypass(channelId: string, bypassed: boolean): AudioChannelConfig {
    return this.channels.update(channelId, { enhancementBypassed: bypassed });
  }

  /**
   * Processes one stereo audio block through every channel, DSP filter chain,
   * sync delay line, bus topology, output routing matrix, and real Peak/RMS meter.
   */
  processBlock(wallNowMs = performance.now()): MixBlockResult {
    const t0 = performance.now();
    const n = this.bufferSize;

    // Clear bus and output accumulators in-place (zero allocation)
    for (const b of this.busBuffers.values()) {
      b.left.fill(0);
      b.right.fill(0);
    }
    for (const out of Object.values(this.outBuffers)) {
      out.left.fill(0);
      out.right.fill(0);
    }

    let anySolo = false;
    for (const ch of this.channels.values()) {
      if (ch.solo) {
        anySolo = true;
        break;
      }
    }

    // 1. Process every channel independently
    for (const ch of this.channels.values()) {
      this.capture.pullStereoBlock(ch.id, this.chScratchL, this.chScratchR);

      // Capture raw mono samples into rolling analysis buffer for ENHANCE VOICE
      const hist = this.recentSamples.get(ch.id);
      if (hist) {
        const cap = hist.buf.length;
        for (let i = 0; i < n; i++) {
          hist.buf[hist.writeIdx] = 0.5 * (this.chScratchL[i] + this.chScratchR[i]);
          hist.writeIdx = (hist.writeIdx + 1) % cap;
        }
        hist.filled = Math.min(cap, hist.filled + n);
      }

      // Input gain trim
      if (Math.abs(ch.inputGainDb) > 0.01) {
        const inGain = dbToLinear(ch.inputGainDb);
        for (let i = 0; i < n; i++) {
          this.chScratchL[i] *= inGain;
          this.chScratchR[i] *= inGain;
        }
      }

      // Channel DSP filter chain (respects enhancement bypass toggle)
      if (!ch.enhancementBypassed && ch.filters.length > 0) {
        this.filters.processChain(
          `ch:${ch.id}`,
          ch.filters,
          this.chScratchL,
          this.chScratchR,
          this.sampleRate
        );
      }

      // Audio sync delay line (positive offset)
      if (ch.syncOffsetMs > 0.1) {
        this.sync.processDelayInPlace(ch.id, this.chScratchL, this.chScratchR);
      }

      // Logarithmic volume fader + equal-power stereo pan
      const faderLin = ch.muted ? 0 : dbToLinear(ch.volumeDb);
      const panAngle = ((ch.pan + 1) * 0.5) * (Math.PI * 0.5);
      const gainL = faderLin * Math.cos(panAngle) * Math.SQRT2;
      const gainR = faderLin * Math.sin(panAngle) * Math.SQRT2;

      for (let i = 0; i < n; i++) {
        this.chScratchL[i] *= gainL;
        this.chScratchR[i] *= gainR;
      }

      // True post-fader stereo Peak/RMS/Clip/Peak-Hold metering
      this.meters.processBlock(`ch:${ch.id}`, this.chScratchL, this.chScratchR, this.sampleRate);
      this.channels.updateMeter(ch.id, this.meters.getSnapshot(`ch:${ch.id}`));

      // Check mute/solo/monitor gating
      const sendToOutput = this.monitor.shouldSendToOutput(ch, anySolo);
      const sendToMonitor = this.monitor.shouldMonitorChannel(ch, anySolo);

      if (sendToMonitor) {
        const monGain = this.monitor.getMonitoringGain();
        const monOut = this.outBuffers.monitoring;
        for (let i = 0; i < n; i++) {
          monOut.left[i] += this.chScratchL[i] * monGain;
          monOut.right[i] += this.chScratchR[i] * monGain;
        }
      }

      if (sendToOutput) {
        for (let b = 0; b < ch.busSends.length; b++) {
          const busBuf = this.busBuffers.get(ch.busSends[b]);
          if (!busBuf) continue;
          for (let i = 0; i < n; i++) {
            busBuf.left[i] += this.chScratchL[i];
            busBuf.right[i] += this.chScratchR[i];
          }
        }
      }
    }

    // 2. Process buses in topological order (guaranteed cycle-free by AudioBusManager)
    const order = this.buses.getProcessingOrder();
    for (let o = 0; o < order.length; o++) {
      const busId = order[o];
      const bus = this.buses.getInternal(busId);
      const busBuf = this.busBuffers.get(busId);
      if (!bus || !busBuf) continue;

      if (bus.filters.length > 0) {
        this.filters.processChain(
          `bus:${busId}`,
          bus.filters,
          busBuf.left,
          busBuf.right,
          this.sampleRate
        );
      }

      const busGain = bus.muted ? 0 : dbToLinear(bus.volumeDb);
      if (busGain !== 1) {
        for (let i = 0; i < n; i++) {
          busBuf.left[i] *= busGain;
          busBuf.right[i] *= busGain;
        }
      }

      this.meters.processBlock(`bus:${busId}`, busBuf.left, busBuf.right, this.sampleRate);
      this.buses.updateMeter(busId, this.meters.getSnapshot(`bus:${busId}`));

      // Feed downstream buses
      for (let f = 0; f < bus.feedsBuses.length; f++) {
        const target = this.busBuffers.get(bus.feedsBuses[f]);
        if (!target) continue;
        for (let i = 0; i < n; i++) {
          target.left[i] += busBuf.left[i];
          target.right[i] += busBuf.right[i];
        }
      }

      // Feed assigned outputs
      for (let t = 0; t < bus.outputTargets.length; t++) {
        const out = this.outBuffers[bus.outputTargets[t]];
        if (!out) continue;
        for (let i = 0; i < n; i++) {
          out.left[i] += busBuf.left[i];
          out.right[i] += busBuf.right[i];
        }
      }
    }

    // 3. Push monitoring mix to non-blocking playback engine
    this.playback.pushBlock(this.outBuffers.monitoring.left, this.outBuffers.monitoring.right);

    // 4. Record timing and clock drift telemetry
    this.sync.recordClockTick(n, wallNowMs);
    const dt = performance.now() - t0;
    this.lastProcessTimeMs = dt;
    this.blocksProcessed++;
    this.avgProcessTimeMs =
      this.blocksProcessed === 1 ? dt : this.avgProcessTimeMs * 0.92 + dt * 0.08;

    return {
      programLeft: this.outBuffers.program.left,
      programRight: this.outBuffers.program.right,
      recordingLeft: this.outBuffers.recording.left,
      recordingRight: this.outBuffers.recording.right,
      streamingLeft: this.outBuffers.streaming.left,
      streamingRight: this.outBuffers.streaming.right,
      monitoringLeft: this.outBuffers.monitoring.left,
      monitoringRight: this.outBuffers.monitoring.right,
      aux1Left: this.outBuffers.aux1.left,
      aux1Right: this.outBuffers.aux1.right,
      aux2Left: this.outBuffers.aux2.left,
      aux2Right: this.outBuffers.aux2.right,
      processTimeMs: dt,
    };
  }

  getSnapshot(): AudioMixerSnapshot {
    const channelList = this.channels.list();
    const busList = this.buses.list();
    const masterBus = busList.find((b) => b.id === 'master');
    const blockDurationMs = (this.bufferSize / this.sampleRate) * 1000;
    const capStats = this.capture.getStats();
    const pbStats = this.playback.getStats();
    const drift = this.sync.getDriftStats();
    const cpuLoadPercent = Math.min(100, (this.avgProcessTimeMs / Math.max(0.1, blockDurationMs)) * 100);

    return {
      sampleRate: this.sampleRate,
      bufferSize: this.bufferSize,
      meterDecayDbPerSec: this.meters.getDecayDbPerSec(),
      peakHoldMs: this.meters.getPeakHoldMs(),
      channels: channelList,
      buses: busList,
      routing: this.routing.getMatrix(),
      recordingOutput: this.outputs.getRecordingProfile(),
      streamingOutput: this.outputs.getStreamingProfile(),
      performance: {
        sampleRate: this.sampleRate,
        bufferSize: this.bufferSize,
        blockDurationMs: Number(blockDurationMs.toFixed(2)),
        estimatedLatencyMs: Number((blockDurationMs * 2).toFixed(2)),
        monitoringLatencyMs: Number((blockDurationMs * 2 + (pbStats.bufferedSamples / this.sampleRate) * 1000).toFixed(2)),
        processTimeMs: Number(this.lastProcessTimeMs.toFixed(3)),
        cpuLoadPercent: Number(cpuLoadPercent.toFixed(2)),
        bufferUnderruns: capStats.totalUnderruns + pbStats.underruns,
        bufferOverruns: capStats.totalOverruns + pbStats.overruns,
        activeChannels: channelList.length,
        activeBuses: busList.length,
        driftPpm: drift.driftPpm,
        driftMs: drift.driftMs,
        peakMasterDb: masterBus ? Math.max(masterBus.meter.peakLeftDb, masterBus.meter.peakRightDb) : -96,
        rmsMasterDb: masterBus ? Math.max(masterBus.meter.rmsLeftDb, masterBus.meter.rmsRightDb) : -96,
      },
      backends: this.devices.evaluateBackends(),
      feedbackWarnings: this.monitor.getFeedbackWarnings(channelList),
    };
  }

  updateOutputProfiles(options: {
    recording?: Partial<AudioOutputProfile>;
    streaming?: Partial<AudioOutputProfile>;
  }): void {
    if (options.recording) this.outputs.updateRecordingProfile(options.recording);
    if (options.streaming) this.outputs.updateStreamingProfile(options.streaming);
  }
}
