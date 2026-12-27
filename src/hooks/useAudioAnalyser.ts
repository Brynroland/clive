import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioChannelKind, AudioChannelState, CameraSource } from '../types/broadcast';
import { generateId } from '../utils/formatters';
import {
  FLOOR_DB,
  buildVoiceEnhancementDsp,
  clampNum,
  createDefaultChannelDsp,
  dbToLinear,
  linearToDb,
  type AudioBusId,
  type AudioMonitorMode,
  type ChannelDspState,
  type EnhanceVoicePreset,
} from '../utils/audioDsp';

export interface AudioBusUiState {
  id: AudioBusId;
  label: string;
  volumeDb: number;
  muted: boolean;
  peakLeftDb: number;
  peakRightDb: number;
  rmsLeftDb: number;
  rmsRightDb: number;
  clipLeft: boolean;
  clipRight: boolean;
}

interface InternalChannelNode {
  id: string;
  kind: AudioChannelKind;
  cameraId?: string;
  deviceId?: string;
  label: string;
  sourceNode: AudioNode;
  inputGainNode: GainNode;
  hpfNode: BiquadFilterNode;
  eqNodes: BiquadFilterNode[];
  deEsserNode: BiquadFilterNode;
  compNode: DynamicsCompressorNode;
  compMakeupNode: GainNode;
  limiterNode: DynamicsCompressorNode;
  delayNode: DelayNode;
  pannerNode: StereoPannerNode;
  pgmGainNode: GainNode;
  monGainNode: GainNode;
  rawAnalyserNode: AnalyserNode;
  meterSplitterNode: ChannelSplitterNode;
  analyserLeftNode: AnalyserNode;
  analyserRightNode: AnalyserNode;
  stream?: MediaStream;
  videoEl?: HTMLVideoElement;
  cleanup?: () => void;
  peakHoldL: number;
  peakHoldR: number;
  holdLUntil: number;
  holdRUntil: number;
  clipLUntil: number;
  clipRUntil: number;
}

export interface AudioInputDeviceOption {
  deviceId: string;
  label: string;
}

const DEFAULT_BUS_UI: AudioBusUiState[] = [
  { id: 'master', label: 'Master Bus', volumeDb: 0, muted: false, peakLeftDb: FLOOR_DB, peakRightDb: FLOOR_DB, rmsLeftDb: FLOOR_DB, rmsRightDb: FLOOR_DB, clipLeft: false, clipRight: false },
  { id: 'mic', label: 'Mic Bus', volumeDb: 0, muted: false, peakLeftDb: FLOOR_DB, peakRightDb: FLOOR_DB, rmsLeftDb: FLOOR_DB, rmsRightDb: FLOOR_DB, clipLeft: false, clipRight: false },
  { id: 'music', label: 'Music Bus', volumeDb: 0, muted: false, peakLeftDb: FLOOR_DB, peakRightDb: FLOOR_DB, rmsLeftDb: FLOOR_DB, rmsRightDb: FLOOR_DB, clipLeft: false, clipRight: false },
  { id: 'media', label: 'Media Bus', volumeDb: 0, muted: false, peakLeftDb: FLOOR_DB, peakRightDb: FLOOR_DB, rmsLeftDb: FLOOR_DB, rmsRightDb: FLOOR_DB, clipLeft: false, clipRight: false },
  { id: 'aux1', label: 'Auxiliary Bus 1', volumeDb: 0, muted: false, peakLeftDb: FLOOR_DB, peakRightDb: FLOOR_DB, rmsLeftDb: FLOOR_DB, rmsRightDb: FLOOR_DB, clipLeft: false, clipRight: false },
  { id: 'aux2', label: 'Auxiliary Bus 2', volumeDb: 0, muted: false, peakLeftDb: FLOOR_DB, peakRightDb: FLOOR_DB, rmsLeftDb: FLOOR_DB, rmsRightDb: FLOOR_DB, clipLeft: false, clipRight: false },
];

export interface AudioAnalyserState {
  isEnabled: boolean;
  isMuted: boolean;
  gain: number;
  levelLeft: number;
  levelRight: number;
  deviceLabel: string;
  error: string | null;
  enableAudio: () => Promise<void>;
  disableAudio: () => void;
  toggleMute: () => void;
  setGain: (gain: number) => void;
  getRecordingAudioTrack: () => MediaStreamTrack | null;
  createRecordingAudioTrack: () => { track: MediaStreamTrack; cleanup: () => void } | null;

  channels: AudioChannelState[];
  buses: AudioBusUiState[];
  masterMonitor: boolean;
  meterDecayDbPerSec: number;
  sampleRate: number;
  latencyMs: number;
  feedbackWarnings: string[];
  availableDevices: AudioInputDeviceOption[];
  refreshDevices: () => Promise<void>;
  addMicInput: (deviceId?: string, label?: string, signal?: AbortSignal) => Promise<void>;
  removeChannel: (channelId: string) => void;
  renameChannel: (channelId: string, name: string) => void;
  updateChannel: (
    channelId: string,
    patch: Partial<
      Pick<
        AudioChannelState,
        | 'gain'
        | 'volumeDb'
        | 'pan'
        | 'muted'
        | 'solo'
        | 'playInProgram'
        | 'audioFollowVideo'
        | 'monitorLocal'
        | 'monitorMode'
        | 'syncOffsetMs'
        | 'busSends'
        | 'recordingTracks'
      >
    >
  ) => void;
  updateChannelDsp: (channelId: string, nextDsp: ChannelDspState) => void;
  enhanceVoice: (channelId: string, preset: EnhanceVoicePreset) => void;
  updateBus: (busId: AudioBusId, patch: Partial<Pick<AudioBusUiState, 'volumeDb' | 'muted'>>) => void;
  setMeterDecayDbPerSec: (dbPerSec: number) => void;
  toggleMasterMonitor: () => void;
  syncCameraAudioChannels: (
    cameras: CameraSource[],
    programCameraIds: Set<string>,
    getVideoElement: (cameraId: string) => HTMLVideoElement | null
  ) => void;
}

function measureFloatLevels(
  analyser: AnalyserNode,
  buf: Float32Array<ArrayBuffer>
): { peakLin: number; rmsLin: number; peakDb: number; rmsDb: number; clipped: boolean } {
  analyser.getFloatTimeDomainData(buf);
  let maxAbs = 0;
  let sumSq = 0;
  let clipped = false;
  for (let i = 0; i < buf.length; i++) {
    const s = buf[i];
    const abs = s < 0 ? -s : s;
    if (abs > maxAbs) maxAbs = abs;
    sumSq += s * s;
    if (abs >= 0.995) clipped = true;
  }
  const rmsLin = Math.sqrt(sumSq / buf.length);
  return {
    peakLin: maxAbs,
    rmsLin,
    peakDb: linearToDb(maxAbs),
    rmsDb: linearToDb(rmsLin),
    clipped,
  };
}

function applyDspToNodes(ctx: AudioContext, node: InternalChannelNode, dsp: ChannelDspState): void {
  const t = ctx.currentTime;
  const active = !dsp.enhancementBypassed;

  node.inputGainNode.gain.setTargetAtTime(
    active ? dbToLinear(clampNum(dsp.inputGainDb, -24, 24)) : 1,
    t,
    0.015
  );

  // Noise suppression: real high-pass rumble cut (75..150 Hz scaled by strength)
  if (active && dsp.noiseSuppression.enabled) {
    node.hpfNode.type = 'highpass';
    node.hpfNode.frequency.setTargetAtTime(60 + dsp.noiseSuppression.strength * 95, t, 0.02);
    node.hpfNode.Q.setTargetAtTime(0.707, t, 0.02);
  } else {
    node.hpfNode.type = 'allpass';
  }

  // 5-band real parametric EQ
  dsp.eq.bands.forEach((band, idx) => {
    const bNode = node.eqNodes[idx];
    if (!bNode) return;
    bNode.type = band.type;
    bNode.frequency.setTargetAtTime(clampNum(band.frequency, 20, 20000), t, 0.02);
    bNode.Q.setTargetAtTime(clampNum(band.q, 0.1, 18), t, 0.02);
    bNode.gain.setTargetAtTime(
      active && dsp.eq.enabled && band.enabled ? clampNum(band.gainDb, -24, 24) : 0,
      t,
      0.02
    );
  });

  // De-esser real sibilance attenuation notch/peaking cut
  node.deEsserNode.type = 'peaking';
  node.deEsserNode.frequency.setTargetAtTime(clampNum(dsp.deEsser.frequency, 3000, 11000), t, 0.02);
  node.deEsserNode.Q.setTargetAtTime(clampNum(dsp.deEsser.q, 0.5, 10), t, 0.02);
  node.deEsserNode.gain.setTargetAtTime(
    active && dsp.deEsser.enabled ? -clampNum(dsp.deEsser.reductionDb, 0, 24) : 0,
    t,
    0.02
  );

  // Real compressor + makeup gain
  if (active && dsp.compressor.enabled) {
    node.compNode.threshold.setTargetAtTime(clampNum(dsp.compressor.thresholdDb, -60, 0), t, 0.02);
    node.compNode.ratio.setTargetAtTime(clampNum(dsp.compressor.ratio, 1, 20), t, 0.02);
    node.compNode.attack.setTargetAtTime(clampNum(dsp.compressor.attackMs / 1000, 0.0005, 0.2), t, 0.02);
    node.compNode.release.setTargetAtTime(clampNum(dsp.compressor.releaseMs / 1000, 0.01, 1.0), t, 0.02);
    node.compNode.knee.setTargetAtTime(clampNum(dsp.compressor.kneeDb, 0, 40), t, 0.02);
    node.compMakeupNode.gain.setTargetAtTime(dbToLinear(clampNum(dsp.compressor.makeupGainDb, -12, 24)), t, 0.02);
  } else {
    node.compNode.threshold.setTargetAtTime(0, t, 0.02);
    node.compNode.ratio.setTargetAtTime(1, t, 0.02);
    node.compMakeupNode.gain.setTargetAtTime(1, t, 0.02);
  }

  // Real safety limiter
  if (active && dsp.limiter.enabled) {
    node.limiterNode.threshold.setTargetAtTime(clampNum(dsp.limiter.ceilingDb, -12, 0), t, 0.01);
    node.limiterNode.ratio.setTargetAtTime(20, t, 0.01);
    node.limiterNode.attack.setTargetAtTime(0.001, t, 0.01);
    node.limiterNode.release.setTargetAtTime(clampNum(dsp.limiter.releaseMs / 1000, 0.01, 0.5), t, 0.01);
    node.limiterNode.knee.setTargetAtTime(0, t, 0.01);
  } else {
    node.limiterNode.threshold.setTargetAtTime(0, t, 0.01);
    node.limiterNode.ratio.setTargetAtTime(1, t, 0.01);
  }

  // Real positive audio sync delay (0..1000 ms)
  const delaySec = clampNum((dsp.syncOffsetMs ?? 0) / 1000, 0, 1.0);
  node.delayNode.delayTime.setTargetAtTime(delaySec, t, 0.02);
}

export function useAudioAnalyser(): AudioAnalyserState {
  const [isEnabled, setIsEnabled] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [gain, setGainState] = useState(1.0);
  const [masterMonitor, setMasterMonitor] = useState(false);
  const [meterDecayDbPerSec, setMeterDecayDbPerSecState] = useState(24);
  const [sampleRate, setSampleRate] = useState(48000);
  const [latencyMs, setLatencyMs] = useState(0);
  const [levelLeft, setLevelLeft] = useState(0);
  const [levelRight, setLevelRight] = useState(0);
  const [deviceLabel, setDeviceLabel] = useState('Not connected');
  const [error, setError] = useState<string | null>(null);
  const [channels, setChannels] = useState<AudioChannelState[]>([]);
  const [buses, setBuses] = useState<AudioBusUiState[]>(DEFAULT_BUS_UI);
  const [availableDevices, setAvailableDevices] = useState<AudioInputDeviceOption[]>([]);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterPgmBusRef = useRef<GainNode | null>(null);
  const masterMonBusRef = useRef<GainNode | null>(null);
  const masterAnalyserLRef = useRef<AnalyserNode | null>(null);
  const masterAnalyserRRef = useRef<AnalyserNode | null>(null);
  const masterDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const rafRef = useRef<number | null>(null);

  const nodesRef = useRef<Map<string, InternalChannelNode>>(new Map());
  const channelsRef = useRef<AudioChannelState[]>([]);
  const busesRef = useRef<AudioBusUiState[]>(DEFAULT_BUS_UI);
  const mutedRef = useRef(false);
  const gainRef = useRef(1.0);
  const masterMonitorRef = useRef(false);
  const meterDecayRef = useRef(24);
  const lastMasterLRef = useRef(0);
  const lastMasterRRef = useRef(0);
  const programCameraIdsRef = useRef<Set<string>>(new Set());
  const boundVideoElementsRef = useRef<WeakMap<HTMLVideoElement, MediaElementAudioSourceNode>>(
    new WeakMap()
  );

  useEffect(() => {
    channelsRef.current = channels;
  }, [channels]);

  useEffect(() => {
    busesRef.current = buses;
  }, [buses]);

  useEffect(() => {
    meterDecayRef.current = meterDecayDbPerSec;
  }, [meterDecayDbPerSec]);

  const ensureAudioGraph = useCallback((): AudioContext | null => {
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    let ctx: AudioContext;
    try {
      ctx = new AudioCtx({ sampleRate: 48000, latencyHint: 'interactive' });
    } catch {
      ctx = new AudioCtx();
    }

    const masterPgmBus = ctx.createGain();
    const masterMonBus = ctx.createGain();
    const splitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    const analyserR = ctx.createAnalyser();
    const dest = ctx.createMediaStreamDestination();

    analyserL.fftSize = 512;
    analyserR.fftSize = 512;

    masterPgmBus.gain.value = mutedRef.current ? 0 : gainRef.current;
    masterMonBus.gain.value = masterMonitorRef.current ? gainRef.current : 0;

    masterPgmBus.connect(dest);
    masterPgmBus.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);
    masterMonBus.connect(ctx.destination);

    audioCtxRef.current = ctx;
    masterPgmBusRef.current = masterPgmBus;
    masterMonBusRef.current = masterMonBus;
    masterAnalyserLRef.current = analyserL;
    masterAnalyserRRef.current = analyserR;
    masterDestRef.current = dest;

    setSampleRate(ctx.sampleRate || 48000);
    const baseLat = (ctx.baseLatency ?? 0.01) * 1000;
    const outLat = ((ctx as unknown as { outputLatency?: number }).outputLatency ?? 0) * 1000;
    setLatencyMs(Number((baseLat + outLat).toFixed(1)));

    return ctx;
  }, []);

  const applyRouting = useCallback(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;

    const list = channelsRef.current;
    const anySolo = list.some((ch) => ch.solo);
    const activeSet = programCameraIdsRef.current;
    const masterBus = busesRef.current.find((b) => b.id === 'master');
    const masterBusLin = masterBus && !masterBus.muted ? dbToLinear(masterBus.volumeDb) : masterBus ? 0 : 1;

    if (masterPgmBusRef.current) {
      masterPgmBusRef.current.gain.setTargetAtTime(
        mutedRef.current ? 0 : gainRef.current * masterBusLin,
        ctx.currentTime,
        0.015
      );
    }
    if (masterMonBusRef.current) {
      masterMonBusRef.current.gain.setTargetAtTime(
        masterMonitorRef.current ? gainRef.current : 0,
        ctx.currentTime,
        0.015
      );
    }

    for (const ch of list) {
      const node = nodesRef.current.get(ch.id);
      if (!node) continue;

      const isOnProgram = ch.cameraId ? activeSet.has(ch.cameraId) : true;
      const soloAllowed = !anySolo || ch.solo;
      const afvAllowed = !ch.audioFollowVideo || isOnProgram;

      // Resolve submix bus gain & mute
      const primaryBusId: AudioBusId =
        ch.busSends?.[0] ?? (ch.kind === 'mic' || ch.kind === 'line' ? 'mic' : 'media');
      const busObj = busesRef.current.find((b) => b.id === primaryBusId);
      const busLin = busObj && !busObj.muted ? dbToLinear(busObj.volumeDb) : busObj ? 0 : 1;

      const mode: AudioMonitorMode =
        ch.monitorMode ??
        (ch.monitorLocal && ch.playInProgram
          ? 'monitor-and-output'
          : ch.monitorLocal
          ? 'monitor-only'
          : ch.playInProgram
          ? 'output-only'
          : 'off');

      const wantsOut = mode === 'output-only' || mode === 'monitor-and-output';
      const wantsMon = mode === 'monitor-only' || mode === 'monitor-and-output';

      const pgmActive = !ch.muted && soloAllowed && wantsOut && afvAllowed;
      const monActive = !ch.muted && soloAllowed && wantsMon;

      const effectiveGain =
        ch.volumeDb !== undefined
          ? dbToLinear(ch.volumeDb)
          : Math.max(0, Math.min(1.5, ch.gain));

      node.pannerNode.pan.setTargetAtTime(clampNum(ch.pan, -1, 1), ctx.currentTime, 0.015);
      node.pgmGainNode.gain.setTargetAtTime(pgmActive ? effectiveGain * busLin : 0, ctx.currentTime, 0.015);
      node.monGainNode.gain.setTargetAtTime(monActive ? effectiveGain : 0, ctx.currentTime, 0.015);
      if (ch.dsp) {
        applyDspToNodes(ctx, node, ch.dsp);
      }
    }
  }, []);

  const ensureMeterLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    const bufL = new Float32Array(new ArrayBuffer(512 * 4));
    const bufR = new Float32Array(new ArrayBuffer(512 * 4));
    const chBufL = new Float32Array(new ArrayBuffer(512 * 4));
    const chBufR = new Float32Array(new ArrayBuffer(512 * 4));
    let lastUiUpdate = 0;

    const tick = (now: number) => {
      if (
        !audioCtxRef.current ||
        audioCtxRef.current.state === 'closed' ||
        nodesRef.current.size === 0
      ) {
        if (nodesRef.current.size === 0) {
          lastMasterLRef.current = 0;
          lastMasterRRef.current = 0;
          setLevelLeft(0);
          setLevelRight(0);
        }
        rafRef.current = null;
        return;
      }

      if (!document.hidden && now - lastUiUpdate >= 110) {
        const dtSec = lastUiUpdate > 0 ? (now - lastUiUpdate) / 1000 : 0.11;
        lastUiUpdate = now;
        const decayDb = meterDecayRef.current * dtSec;

        const pgmZero = mutedRef.current || gainRef.current <= 0.001;
        const mL =
          !pgmZero && masterAnalyserLRef.current
            ? measureFloatLevels(masterAnalyserLRef.current, bufL)
            : { peakLin: 0, rmsLin: 0, peakDb: FLOOR_DB, rmsDb: FLOOR_DB, clipped: false };
        const mR =
          !pgmZero && masterAnalyserRRef.current
            ? measureFloatLevels(masterAnalyserRRef.current, bufR)
            : mL;

        const normML = Math.min(1, mL.rmsLin * 3.8);
        const normMR = Math.min(1, mR.rmsLin * 3.8);
        if (Math.abs(normML - lastMasterLRef.current) > 0.02 || (normML === 0 && lastMasterLRef.current !== 0)) {
          lastMasterLRef.current = normML;
          setLevelLeft(normML);
        }
        if (Math.abs(normMR - lastMasterRRef.current) > 0.02 || (normMR === 0 && lastMasterRRef.current !== 0)) {
          lastMasterRRef.current = normMR;
          setLevelRight(normMR);
        }

        const activeSet = programCameraIdsRef.current;
        const currentList = channelsRef.current;
        if (currentList.length > 0) {
          let anyChanged = false;
          const next = currentList.map((ch) => {
            const node = nodesRef.current.get(ch.id);
            const isAct = ch.cameraId ? activeSet.has(ch.cameraId) : true;
            if (!node || ch.muted) {
              if (ch.levelLeft !== 0 || ch.levelRight !== 0 || ch.isActiveOnProgram !== isAct) {
                anyChanged = true;
                return {
                  ...ch,
                  levelLeft: 0,
                  levelRight: 0,
                  peakLeftDb: FLOOR_DB,
                  peakRightDb: FLOOR_DB,
                  rmsLeftDb: FLOOR_DB,
                  rmsRightDb: FLOOR_DB,
                  clipLeft: false,
                  clipRight: false,
                  isActiveOnProgram: isAct,
                };
              }
              return ch;
            }

            const sL = measureFloatLevels(node.analyserLeftNode, chBufL);
            const sR = measureFloatLevels(node.analyserRightNode, chBufR);
            const effGain = ch.volumeDb !== undefined ? dbToLinear(ch.volumeDb) : ch.gain;
            const gainDb = effGain > 0 ? 20 * Math.log10(effGain) : FLOOR_DB;
            const pLDb = Math.max(FLOOR_DB, sL.peakDb + gainDb);
            const pRDb = Math.max(FLOOR_DB, sR.peakDb + gainDb);
            const rLDb = Math.max(FLOOR_DB, sL.rmsDb + gainDb);
            const rRDb = Math.max(FLOOR_DB, sR.rmsDb + gainDb);

            if (pLDb >= node.peakHoldL) {
              node.peakHoldL = pLDb;
              node.holdLUntil = now + 1500;
            } else if (now > node.holdLUntil) {
              node.peakHoldL = Math.max(pLDb, node.peakHoldL - decayDb * 0.7);
            }
            if (pRDb >= node.peakHoldR) {
              node.peakHoldR = pRDb;
              node.holdRUntil = now + 1500;
            } else if (now > node.holdRUntil) {
              node.peakHoldR = Math.max(pRDb, node.peakHoldR - decayDb * 0.7);
            }
            if (pLDb >= -0.2) node.clipLUntil = now + 1500;
            if (pRDb >= -0.2) node.clipRUntil = now + 1500;

            const nl = Math.min(1, sL.rmsLin * effGain * 3.8);
            const nr = Math.min(1, sR.rmsLin * effGain * 3.8);
            const clipL = now < node.clipLUntil;
            const clipR = now < node.clipRUntil;

            if (
              Math.abs(nl - ch.levelLeft) > 0.02 ||
              Math.abs(nr - ch.levelRight) > 0.02 ||
              Math.abs(pLDb - (ch.peakLeftDb ?? FLOOR_DB)) > 0.8 ||
              Math.abs(pRDb - (ch.peakRightDb ?? FLOOR_DB)) > 0.8 ||
              clipL !== Boolean(ch.clipLeft) ||
              clipR !== Boolean(ch.clipRight) ||
              ch.isActiveOnProgram !== isAct
            ) {
              anyChanged = true;
              return {
                ...ch,
                levelLeft: nl,
                levelRight: nr,
                peakLeftDb: pLDb,
                peakRightDb: pRDb,
                rmsLeftDb: rLDb,
                rmsRightDb: rRDb,
                peakHoldLeftDb: node.peakHoldL,
                peakHoldRightDb: node.peakHoldR,
                clipLeft: clipL,
                clipRight: clipR,
                isActiveOnProgram: isAct,
              };
            }
            return ch;
          });
          if (anyChanged) {
            channelsRef.current = next;
            setChannels(next);
          }

          // Update master bus live meter from real master analyser
          const prevMaster = busesRef.current[0];
          if (
            prevMaster &&
            (Math.abs(mL.peakDb - prevMaster.peakLeftDb) > 0.8 ||
              Math.abs(mR.peakDb - prevMaster.peakRightDb) > 0.8)
          ) {
            const nextBuses = busesRef.current.map((b) =>
              b.id === 'master'
                ? {
                    ...b,
                    peakLeftDb: mL.peakDb,
                    peakRightDb: mR.peakDb,
                    rmsLeftDb: mL.rmsDb,
                    rmsRightDb: mR.rmsDb,
                    clipLeft: mL.clipped,
                    clipRight: mR.clipped,
                  }
                : b
            );
            busesRef.current = nextBuses;
            setBuses(nextBuses);
          }
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const stopMeterLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setError('Audio device discovery is not available in this browser.');
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Audio Input ${idx + 1}`,
        }));
      setAvailableDevices(inputs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enumerate audio devices.');
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  useEffect(() => {
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const onDeviceChange = () => void refreshDevices();
    mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => mediaDevices.removeEventListener('devicechange', onDeviceChange);
  }, [refreshDevices]);

  const attachChannelNode = useCallback(
    (
      meta: {
        id: string;
        kind: AudioChannelKind;
        cameraId?: string;
        deviceId?: string;
        label: string;
        sourceNode: AudioNode;
        stream?: MediaStream;
        videoEl?: HTMLVideoElement;
        cleanup?: () => void;
      },
      defaults?: Partial<AudioChannelState>
    ) => {
      const ctx = audioCtxRef.current;
      const masterPgm = masterPgmBusRef.current;
      const masterMon = masterMonBusRef.current;
      if (!ctx || !masterPgm || !masterMon) return;

      const dsp = defaults?.dsp ?? createDefaultChannelDsp();
      const inputGainNode = ctx.createGain();
      const hpfNode = ctx.createBiquadFilter();
      const eqNodes = dsp.eq.bands.map((b) => {
        const node = ctx.createBiquadFilter();
        node.type = b.type;
        node.frequency.value = b.frequency;
        node.Q.value = b.q;
        node.gain.value = dsp.eq.enabled ? b.gainDb : 0;
        return node;
      });
      const deEsserNode = ctx.createBiquadFilter();
      const compNode = ctx.createDynamicsCompressor();
      const compMakeupNode = ctx.createGain();
      const limiterNode = ctx.createDynamicsCompressor();
      const delayNode = ctx.createDelay(1.0);
      const pannerNode = ctx.createStereoPanner();
      const pgmGainNode = ctx.createGain();
      const monGainNode = ctx.createGain();
      const rawAnalyserNode = ctx.createAnalyser();
      const meterSplitterNode = ctx.createChannelSplitter(2);
      const analyserLeftNode = ctx.createAnalyser();
      const analyserRightNode = ctx.createAnalyser();

      rawAnalyserNode.fftSize = 1024;
      analyserLeftNode.fftSize = 512;
      analyserRightNode.fftSize = 512;

      // Wire real DSP processing chain:
      // source -> rawAnalyser -> inputGain -> HPF -> 5-band EQ -> De-esser -> Compressor -> Makeup -> Limiter -> Delay -> Panner -> Meters + PGM/MON
      meta.sourceNode.connect(rawAnalyserNode);
      meta.sourceNode.connect(inputGainNode);
      inputGainNode.connect(hpfNode);
      let cursor: AudioNode = hpfNode;
      for (const eqNode of eqNodes) {
        cursor.connect(eqNode);
        cursor = eqNode;
      }
      cursor.connect(deEsserNode);
      deEsserNode.connect(compNode);
      compNode.connect(compMakeupNode);
      compMakeupNode.connect(limiterNode);
      limiterNode.connect(delayNode);
      delayNode.connect(pannerNode);
      pannerNode.connect(meterSplitterNode);
      meterSplitterNode.connect(analyserLeftNode, 0);
      meterSplitterNode.connect(analyserRightNode, 1);
      pannerNode.connect(pgmGainNode);
      pannerNode.connect(monGainNode);
      pgmGainNode.connect(masterPgm);
      monGainNode.connect(masterMon);

      const internalNode: InternalChannelNode = {
        ...meta,
        inputGainNode,
        hpfNode,
        eqNodes,
        deEsserNode,
        compNode,
        compMakeupNode,
        limiterNode,
        delayNode,
        pannerNode,
        pgmGainNode,
        monGainNode,
        rawAnalyserNode,
        meterSplitterNode,
        analyserLeftNode,
        analyserRightNode,
        peakHoldL: FLOOR_DB,
        peakHoldR: FLOOR_DB,
        holdLUntil: 0,
        holdRUntil: 0,
        clipLUntil: 0,
        clipRUntil: 0,
      };
      nodesRef.current.set(meta.id, internalNode);
      applyDspToNodes(ctx, internalNode, dsp);

      const initGain = defaults?.gain ?? 1.0;
      const newState: AudioChannelState = {
        id: meta.id,
        label: meta.label,
        kind: meta.kind,
        cameraId: meta.cameraId,
        deviceId: meta.deviceId,
        gain: initGain,
        volumeDb: initGain > 0.005 ? Number((20 * Math.log10(initGain)).toFixed(1)) : FLOOR_DB,
        pan: defaults?.pan ?? 0,
        muted: defaults?.muted ?? false,
        solo: false,
        playInProgram: defaults?.playInProgram ?? true,
        audioFollowVideo: defaults?.audioFollowVideo ?? Boolean(meta.cameraId),
        monitorLocal: defaults?.monitorLocal ?? false,
        monitorMode: defaults?.monitorMode ?? 'output-only',
        syncOffsetMs: 0,
        busSends: [meta.kind === 'mic' || meta.kind === 'line' ? 'mic' : 'media'],
        recordingTracks: [1],
        dsp,
        levelLeft: 0,
        levelRight: 0,
        peakLeftDb: FLOOR_DB,
        peakRightDb: FLOOR_DB,
        rmsLeftDb: FLOOR_DB,
        rmsRightDb: FLOOR_DB,
        peakHoldLeftDb: FLOOR_DB,
        peakHoldRightDb: FLOOR_DB,
        clipLeft: false,
        clipRight: false,
        isActiveOnProgram: meta.cameraId ? programCameraIdsRef.current.has(meta.cameraId) : true,
        removable: defaults?.removable ?? (meta.kind === 'mic' || meta.kind === 'line'),
      };

      channelsRef.current = [...channelsRef.current.filter((c) => c.id !== meta.id), newState];
      setChannels(channelsRef.current);

      ensureMeterLoop();
      applyRouting();
    },
    [applyRouting, ensureMeterLoop]
  );

  const detachChannelNode = useCallback((channelId: string) => {
    const node = nodesRef.current.get(channelId);
    if (node) {
      for (const audioNode of [
        node.sourceNode,
        node.rawAnalyserNode,
        node.inputGainNode,
        node.hpfNode,
        ...node.eqNodes,
        node.deEsserNode,
        node.compNode,
        node.compMakeupNode,
        node.limiterNode,
        node.delayNode,
        node.pannerNode,
        node.pgmGainNode,
        node.monGainNode,
        node.meterSplitterNode,
        node.analyserLeftNode,
        node.analyserRightNode,
      ]) {
        try {
          audioNode.disconnect();
        } catch {}
      }
      if (node.kind === 'mic' || node.kind === 'line') {
        node.stream?.getTracks().forEach((track) => track.stop());
      }
      node.cleanup?.();
      nodesRef.current.delete(channelId);
    }
    channelsRef.current = channelsRef.current.filter((c) => c.id !== channelId);
    setChannels(channelsRef.current);
  }, []);

  const addMicInput = useCallback(
    async (deviceId?: string, preferredLabel?: string, signal?: AbortSignal) => {
      setError(null);
      if (signal?.aborted) {
        throw new DOMException('Audio input connection was cancelled.', 'AbortError');
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        const err = new Error('Microphone access is not supported in this browser.');
        setError(err.message);
        throw err;
      }
      const alreadyConnected = deviceId
        ? Array.from(nodesRef.current.values()).some(
            (n) =>
              n.deviceId === deviceId &&
              (n.kind === 'mic' || n.kind === 'line') &&
              n.stream?.getAudioTracks().some((t) => t.readyState === 'live')
          )
        : false;
      if (alreadyConnected) {
        const err = new Error('This audio device is already connected to the mixer.');
        setError(err.message);
        throw err;
      }

      let stream: MediaStream | undefined;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            sampleRate: { ideal: 48000 },
            channelCount: { ideal: 2 },
            ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          },
          video: false,
        });
        if (signal?.aborted) {
          stream.getTracks().forEach((t) => t.stop());
          throw new DOMException('Audio input connection was cancelled.', 'AbortError');
        }

        const ctx = ensureAudioGraph();
        if (!ctx) {
          stream.getTracks().forEach((t) => t.stop());
          throw new Error('Web Audio API is unavailable.');
        }

        const track = stream.getAudioTracks()[0];
        if (!track || track.readyState !== 'live') {
          stream.getTracks().forEach((t) => t.stop());
          throw new Error('The selected audio device did not provide a live audio track.');
        }
        const existingMicCount = channelsRef.current.filter((c) => c.kind === 'mic' || c.kind === 'line').length;
        const id = generateId('mic');
        const label =
          preferredLabel ||
          track?.label?.slice(0, 26) ||
          (existingMicCount === 0 ? 'Main Mic' : `Line In ${existingMicCount + 1}`);

        const sourceNode = ctx.createMediaStreamSource(stream);
        attachChannelNode(
          {
            id,
            kind: existingMicCount === 0 ? 'mic' : 'line',
            deviceId: track?.getSettings().deviceId || deviceId,
            label,
            sourceNode,
            stream,
          },
          { playInProgram: true, audioFollowVideo: false, monitorLocal: false, monitorMode: 'output-only', removable: true }
        );

        setIsEnabled(true);
        if (existingMicCount === 0) setDeviceLabel(label);
        void refreshDevices();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Microphone permission denied.';
        stream?.getTracks().forEach((t) => t.stop());
        if (!signal?.aborted) setError(msg);
        throw err instanceof Error ? err : new Error(msg);
      }
    },
    [attachChannelNode, ensureAudioGraph, refreshDevices]
  );

  const enableAudio = useCallback(async () => {
    if (nodesRef.current.has('mic-main')) {
      ensureAudioGraph();
      ensureMeterLoop();
      setIsEnabled(true);
      return;
    }
    await addMicInput();
  }, [addMicInput, ensureAudioGraph, ensureMeterLoop]);

  const removeChannel = useCallback(
    (channelId: string) => {
      detachChannelNode(channelId);
      const remainingMics = channelsRef.current.filter(
        (c) => c.id !== channelId && (c.kind === 'mic' || c.kind === 'line')
      );
      if (remainingMics.length === 0) {
        setIsEnabled(false);
        setDeviceLabel('Not connected');
      } else {
        setDeviceLabel(remainingMics[0].label);
      }
      applyRouting();
    },
    [applyRouting, detachChannelNode]
  );

  const renameChannel = useCallback((channelId: string, name: string) => {
    const clean = name.trim().slice(0, 32);
    if (!clean) return;
    channelsRef.current = channelsRef.current.map((c) => (c.id === channelId ? { ...c, label: clean } : c));
    setChannels(channelsRef.current);
  }, []);

  const disableAudio = useCallback(() => {
    Array.from(nodesRef.current.values())
      .filter((n) => n.kind === 'mic' || n.kind === 'line')
      .forEach((n) => detachChannelNode(n.id));
    setIsEnabled(false);
    setLevelLeft(0);
    setLevelRight(0);
    setDeviceLabel('Not connected');
  }, [detachChannelNode]);

  const updateChannel = useCallback(
    (
      channelId: string,
      patch: Partial<
        Pick<
          AudioChannelState,
          | 'gain'
          | 'volumeDb'
          | 'pan'
          | 'muted'
          | 'solo'
          | 'playInProgram'
          | 'audioFollowVideo'
          | 'monitorLocal'
          | 'monitorMode'
          | 'syncOffsetMs'
          | 'busSends'
          | 'recordingTracks'
        >
      >
    ) => {
      channelsRef.current = channelsRef.current.map((c) => {
        if (c.id !== channelId) return c;
        const next: AudioChannelState = { ...c, ...patch };
        if (patch.volumeDb !== undefined) {
          next.gain = clampNum(dbToLinear(patch.volumeDb), 0, 1.5);
        } else if (patch.gain !== undefined) {
          next.volumeDb = patch.gain > 0.005 ? Number((20 * Math.log10(patch.gain)).toFixed(1)) : FLOOR_DB;
        }
        if (patch.monitorMode !== undefined) {
          next.playInProgram = patch.monitorMode === 'output-only' || patch.monitorMode === 'monitor-and-output';
          next.monitorLocal = patch.monitorMode === 'monitor-only' || patch.monitorMode === 'monitor-and-output';
        } else if (patch.playInProgram !== undefined || patch.monitorLocal !== undefined) {
          const pgm = next.playInProgram;
          const mon = next.monitorLocal;
          next.monitorMode = mon && pgm ? 'monitor-and-output' : mon ? 'monitor-only' : pgm ? 'output-only' : 'off';
        }
        if (patch.syncOffsetMs !== undefined && next.dsp) {
          next.dsp = { ...next.dsp, syncOffsetMs: clampNum(patch.syncOffsetMs, -500, 1000) };
        }
        return next;
      });
      setChannels(channelsRef.current);
      if (audioCtxRef.current?.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      applyRouting();
    },
    [applyRouting]
  );

  const updateChannelDsp = useCallback(
    (channelId: string, nextDsp: ChannelDspState) => {
      channelsRef.current = channelsRef.current.map((c) =>
        c.id === channelId ? { ...c, dsp: nextDsp, syncOffsetMs: nextDsp.syncOffsetMs } : c
      );
      setChannels(channelsRef.current);
      const ctx = audioCtxRef.current;
      const node = nodesRef.current.get(channelId);
      if (ctx && node) applyDspToNodes(ctx, node, nextDsp);
    },
    []
  );

  const enhanceVoice = useCallback(
    (channelId: string, preset: EnhanceVoicePreset) => {
      const ch = channelsRef.current.find((c) => c.id === channelId);
      if (!ch) return;
      const currentDsp = ch.dsp ?? createDefaultChannelDsp();
      const node = nodesRef.current.get(channelId);
      const sampleBuf = new Float32Array(1024);
      if (node) {
        node.rawAnalyserNode.getFloatTimeDomainData(sampleBuf);
      }
      const nextDsp = buildVoiceEnhancementDsp(sampleBuf, currentDsp, preset);
      updateChannelDsp(channelId, nextDsp);
    },
    [updateChannelDsp]
  );

  const updateBus = useCallback(
    (busId: AudioBusId, patch: Partial<Pick<AudioBusUiState, 'volumeDb' | 'muted'>>) => {
      busesRef.current = busesRef.current.map((b) => (b.id === busId ? { ...b, ...patch } : b));
      setBuses(busesRef.current);
      applyRouting();
    },
    [applyRouting]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      applyRouting();
      return next;
    });
  }, [applyRouting]);

  const setGain = useCallback(
    (value: number) => {
      const clamped = Math.max(0, Math.min(1.5, value));
      gainRef.current = clamped;
      setGainState(clamped);
      applyRouting();
    },
    [applyRouting]
  );

  const toggleMasterMonitor = useCallback(() => {
    setMasterMonitor((prev) => {
      const next = !prev;
      masterMonitorRef.current = next;
      ensureAudioGraph();
      applyRouting();
      return next;
    });
  }, [applyRouting, ensureAudioGraph]);

  const syncCameraAudioChannels = useCallback(
    (
      cameras: CameraSource[],
      programCameraIds: Set<string>,
      getVideoElement: (cameraId: string) => HTMLVideoElement | null
    ) => {
      programCameraIdsRef.current = programCameraIds;
      const wantedIds = new Set<string>();

      for (const cam of cameras) {
        if ((cam.kind === 'webcam' || cam.kind === 'screen') && cam.audioEnabled !== false) {
          const audioTracks = cam.stream?.getAudioTracks() ?? [];
          if (audioTracks.length > 0 && audioTracks.some((t) => t.readyState === 'live')) {
            const chId = `cam-audio-${cam.id}`;
            wantedIds.add(chId);
            if (!nodesRef.current.has(chId)) {
              const ctx = ensureAudioGraph();
              if (ctx && cam.stream) {
                try {
                  const audioOnlyStream = new MediaStream(audioTracks);
                  const sourceNode = ctx.createMediaStreamSource(audioOnlyStream);
                  attachChannelNode(
                    { id: chId, kind: cam.kind, cameraId: cam.id, label: cam.label.slice(0, 22), sourceNode, stream: audioOnlyStream },
                    { playInProgram: true, audioFollowVideo: true, muted: false, gain: 1.0, removable: false }
                  );
                } catch {}
              }
            }
          }
        } else if (cam.kind === 'video' || cam.kind === 'playlist') {
          const videoEl = getVideoElement(cam.id);
          if (videoEl) {
            const chId = `cam-audio-${cam.id}`;
            wantedIds.add(chId);
            if (!nodesRef.current.has(chId)) {
              const ctx = ensureAudioGraph();
              if (ctx) {
                try {
                  let sourceNode = boundVideoElementsRef.current.get(videoEl);
                  if (!sourceNode) {
                    videoEl.muted = false;
                    videoEl.volume = 1;
                    videoEl.dataset.mixerBound = 'true';
                    sourceNode = ctx.createMediaElementSource(videoEl);
                    boundVideoElementsRef.current.set(videoEl, sourceNode);
                  }
                  attachChannelNode(
                    { id: chId, kind: 'video', cameraId: cam.id, label: cam.label.slice(0, 22), sourceNode, videoEl },
                    {
                      playInProgram: true,
                      audioFollowVideo: true,
                      muted: cam.kind === 'playlist' ? cam.playlist?.muted ?? false : cam.videoConfig?.muted ?? false,
                      gain: cam.kind === 'playlist' ? cam.playlist?.volume ?? 1.0 : cam.videoConfig?.volume ?? 1.0,
                      removable: false,
                    }
                  );
                } catch {}
              }
            }
          }
        }
      }

      for (const node of Array.from(nodesRef.current.values())) {
        if (node.cameraId && !wantedIds.has(node.id)) {
          detachChannelNode(node.id);
        }
      }
      applyRouting();
    },
    [applyRouting, attachChannelNode, detachChannelNode, ensureAudioGraph]
  );

  const getRecordingAudioTrack = useCallback((): MediaStreamTrack | null => {
    return masterDestRef.current?.stream.getAudioTracks()[0] ?? null;
  }, []);

  const createRecordingAudioTrack = useCallback((): { track: MediaStreamTrack; cleanup: () => void } | null => {
    const ctx = audioCtxRef.current;
    const masterPgm = masterPgmBusRef.current;
    if (!ctx || !masterPgm || ctx.state === 'closed') return null;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    try {
      const dest = ctx.createMediaStreamDestination();
      masterPgm.connect(dest);
      const track = dest.stream.getAudioTracks()[0];
      if (!track) {
        try {
          masterPgm.disconnect(dest);
        } catch {}
        return null;
      }
      return {
        track,
        cleanup: () => {
          try {
            masterPgm.disconnect(dest);
          } catch {}
          try {
            track.stop();
          } catch {}
        },
      };
    } catch {
      return null;
    }
  }, []);

  const feedbackWarnings = channels
    .filter(
      (c) =>
        !c.muted &&
        (c.kind === 'mic' || c.kind === 'line') &&
        (c.monitorMode === 'monitor-only' || c.monitorMode === 'monitor-and-output')
    )
    .map((c) => `"${c.label}" monitoring active — use headphones to avoid feedback.`);

  useEffect(() => {
    return () => {
      stopMeterLoop();
      for (const node of Array.from(nodesRef.current.values())) {
        try {
          if (node.kind === 'mic' || node.kind === 'line') {
            node.stream?.getTracks().forEach((t) => t.stop());
          }
        } catch {}
      }
      nodesRef.current.clear();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stopMeterLoop]);

  return {
    isEnabled,
    isMuted,
    gain,
    levelLeft,
    levelRight,
    deviceLabel,
    error,
    enableAudio,
    disableAudio,
    toggleMute,
    setGain,
    getRecordingAudioTrack,
    createRecordingAudioTrack,
    channels,
    buses,
    masterMonitor,
    meterDecayDbPerSec,
    sampleRate,
    latencyMs,
    feedbackWarnings,
    availableDevices,
    refreshDevices,
    addMicInput,
    removeChannel,
    renameChannel,
    updateChannel,
    updateChannelDsp,
    enhanceVoice,
    updateBus,
    setMeterDecayDbPerSec: setMeterDecayDbPerSecState,
    toggleMasterMonitor,
    syncCameraAudioChannels,
  };
}
