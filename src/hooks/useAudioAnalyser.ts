import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioChannelKind, AudioChannelState, CameraSource } from '../types/broadcast';
import { generateId } from '../utils/formatters';

interface InternalChannelNode {
  id: string;
  kind: AudioChannelKind;
  cameraId?: string;
  deviceId?: string;
  label: string;
  sourceNode: AudioNode;
  pannerNode: StereoPannerNode;
  pgmGainNode: GainNode;
  monGainNode: GainNode;
  meterSplitterNode: ChannelSplitterNode;
  analyserLeftNode: AnalyserNode;
  analyserRightNode: AnalyserNode;
  stream?: MediaStream;
  videoEl?: HTMLVideoElement;
  cleanup?: () => void;
}

export interface AudioInputDeviceOption {
  deviceId: string;
  label: string;
}

export interface AudioAnalyserState {
  // Backwards-compatible master/primary fields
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

  // Multi-channel studio mixer state & controls
  channels: AudioChannelState[];
  masterMonitor: boolean;
  availableDevices: AudioInputDeviceOption[];
  refreshDevices: () => Promise<void>;
  addMicInput: (deviceId?: string, label?: string, signal?: AbortSignal) => Promise<void>;
  removeChannel: (channelId: string) => void;
  updateChannel: (
    channelId: string,
    patch: Partial<
      Pick<
        AudioChannelState,
        'gain' | 'pan' | 'muted' | 'solo' | 'playInProgram' | 'audioFollowVideo' | 'monitorLocal'
      >
    >
  ) => void;
  toggleMasterMonitor: () => void;
  syncCameraAudioChannels: (
    cameras: CameraSource[],
    programCameraIds: Set<string>,
    getVideoElement: (cameraId: string) => HTMLVideoElement | null
  ) => void;
}

function computeRmsLevel(analyser: AnalyserNode, buf: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(buf);
  let sumSq = 0;
  for (let i = 0; i < buf.length; i++) {
    const norm = (buf[i] - 128) / 128;
    sumSq += norm * norm;
  }
  const rms = Math.sqrt(sumSq / buf.length);
  return Math.min(1, rms * 3.8);
}

export function useAudioAnalyser(): AudioAnalyserState {
  const [isEnabled, setIsEnabled] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [gain, setGainState] = useState(1.0);
  const [masterMonitor, setMasterMonitor] = useState(false);
  const [levelLeft, setLevelLeft] = useState(0);
  const [levelRight, setLevelRight] = useState(0);
  const [deviceLabel, setDeviceLabel] = useState('Not connected');
  const [error, setError] = useState<string | null>(null);
  const [channels, setChannels] = useState<AudioChannelState[]>([]);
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
  const mutedRef = useRef(false);
  const gainRef = useRef(1.0);
  const masterMonitorRef = useRef(false);
  const lastMasterLRef = useRef(0);
  const lastMasterRRef = useRef(0);
  const programCameraIdsRef = useRef<Set<string>>(new Set());
  const boundVideoElementsRef = useRef<WeakMap<HTMLVideoElement, MediaElementAudioSourceNode>>(
    new WeakMap()
  );

  // Keep refs in sync with React state
  useEffect(() => {
    channelsRef.current = channels;
  }, [channels]);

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

    const ctx = new AudioCtx();
    const masterPgmBus = ctx.createGain();
    const masterMonBus = ctx.createGain();
    const splitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    const analyserR = ctx.createAnalyser();
    const dest = ctx.createMediaStreamDestination();

    analyserL.fftSize = 256;
    analyserL.smoothingTimeConstant = 0.72;
    analyserR.fftSize = 256;
    analyserR.smoothingTimeConstant = 0.72;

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

    return ctx;
  }, []);

  const applyRouting = useCallback(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;

    const list = channelsRef.current;
    const anySolo = list.some((ch) => ch.solo);
    const activeSet = programCameraIdsRef.current;

    if (masterPgmBusRef.current) {
      masterPgmBusRef.current.gain.setTargetAtTime(
        mutedRef.current ? 0 : gainRef.current,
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

      const pgmActive = !ch.muted && soloAllowed && ch.playInProgram && afvAllowed;
      const monActive = !ch.muted && soloAllowed && ch.monitorLocal;

      node.pannerNode.pan.setTargetAtTime(
        Math.max(-1, Math.min(1, ch.pan)),
        ctx.currentTime,
        0.015
      );
      node.pgmGainNode.gain.setTargetAtTime(
        pgmActive ? Math.max(0, Math.min(1.5, ch.gain)) : 0,
        ctx.currentTime,
        0.015
      );
      node.monGainNode.gain.setTargetAtTime(
        monActive ? Math.max(0, Math.min(1.5, ch.gain)) : 0,
        ctx.currentTime,
        0.015
      );
    }
  }, []);

  const ensureMeterLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    const bufL = new Uint8Array(new ArrayBuffer(128));
    const bufR = new Uint8Array(new ArrayBuffer(128));
    const chBufL = new Uint8Array(new ArrayBuffer(128));
    const chBufR = new Uint8Array(new ArrayBuffer(128));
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

      if (!document.hidden && now - lastUiUpdate >= 120) {
        lastUiUpdate = now;

        const pgmZero = mutedRef.current || gainRef.current <= 0.001;
        const mL =
          !pgmZero && masterAnalyserLRef.current
            ? computeRmsLevel(masterAnalyserLRef.current, bufL)
            : 0;
        const mR =
          !pgmZero && masterAnalyserRRef.current
            ? computeRmsLevel(masterAnalyserRRef.current, bufR)
            : mL;

        if (
          Math.abs(mL - lastMasterLRef.current) > 0.015 ||
          (mL === 0 && lastMasterLRef.current !== 0)
        ) {
          lastMasterLRef.current = mL;
          setLevelLeft(mL);
        }
        if (
          Math.abs(mR - lastMasterRRef.current) > 0.015 ||
          (mR === 0 && lastMasterRRef.current !== 0)
        ) {
          lastMasterRRef.current = mR;
          setLevelRight(mR);
        }

        const activeSet = programCameraIdsRef.current;
        const currentList = channelsRef.current;
        if (currentList.length > 0) {
          let anyChanged = false;
          const next = currentList.map((ch) => {
            const node = nodesRef.current.get(ch.id);
            const rawLeft =
              !ch.muted && node ? computeRmsLevel(node.analyserLeftNode, chBufL) : 0;
            const rawRight =
              !ch.muted && node ? computeRmsLevel(node.analyserRightNode, chBufR) : 0;
            const nl = Math.min(1, rawLeft * ch.gain);
            const nr = Math.min(1, rawRight * ch.gain);
            const isAct = ch.cameraId ? activeSet.has(ch.cameraId) : true;
            if (
              Math.abs(nl - ch.levelLeft) > 0.018 ||
              Math.abs(nr - ch.levelRight) > 0.018 ||
              (nl === 0 && ch.levelLeft !== 0) ||
              (nr === 0 && ch.levelRight !== 0) ||
              ch.isActiveOnProgram !== isAct
            ) {
              anyChanged = true;
              return { ...ch, levelLeft: nl, levelRight: nr, isActiveOnProgram: isAct };
            }
            return ch;
          });
          if (anyChanged) {
            channelsRef.current = next;
            setChannels(next);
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
      meta: Omit<
        InternalChannelNode,
        | 'pannerNode'
        | 'pgmGainNode'
        | 'monGainNode'
        | 'meterSplitterNode'
        | 'analyserLeftNode'
        | 'analyserRightNode'
      >,
      defaults?: Partial<AudioChannelState>
    ) => {
      const ctx = audioCtxRef.current;
      const masterPgm = masterPgmBusRef.current;
      const masterMon = masterMonBusRef.current;
      if (!ctx || !masterPgm || !masterMon) return;

      const pannerNode = ctx.createStereoPanner();
      const pgmGainNode = ctx.createGain();
      const monGainNode = ctx.createGain();
      const meterSplitterNode = ctx.createChannelSplitter(2);
      const analyserLeftNode = ctx.createAnalyser();
      const analyserRightNode = ctx.createAnalyser();
      for (const analyser of [analyserLeftNode, analyserRightNode]) {
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
      }

      meta.sourceNode.connect(pannerNode);
      pannerNode.connect(meterSplitterNode);
      meterSplitterNode.connect(analyserLeftNode, 0);
      meterSplitterNode.connect(analyserRightNode, 1);
      pannerNode.connect(pgmGainNode);
      pannerNode.connect(monGainNode);
      pgmGainNode.connect(masterPgm);
      monGainNode.connect(masterMon);

      nodesRef.current.set(meta.id, {
        ...meta,
        pannerNode,
        pgmGainNode,
        monGainNode,
        meterSplitterNode,
        analyserLeftNode,
        analyserRightNode,
      });

      const newState: AudioChannelState = {
        id: meta.id,
        label: meta.label,
        kind: meta.kind,
        cameraId: meta.cameraId,
        deviceId: meta.deviceId,
        gain: defaults?.gain ?? 1.0,
        pan: defaults?.pan ?? 0,
        muted: defaults?.muted ?? false,
        solo: false,
        playInProgram: defaults?.playInProgram ?? true,
        audioFollowVideo: defaults?.audioFollowVideo ?? Boolean(meta.cameraId),
        monitorLocal: defaults?.monitorLocal ?? false,
        levelLeft: 0,
        levelRight: 0,
        isActiveOnProgram: meta.cameraId ? programCameraIdsRef.current.has(meta.cameraId) : true,
        removable: defaults?.removable ?? (meta.kind === 'mic' || meta.kind === 'line'),
      };

      channelsRef.current = [...channelsRef.current.filter((channel) => channel.id !== meta.id), newState];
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
        node.pannerNode,
        node.pgmGainNode,
        node.monGainNode,
        node.meterSplitterNode,
        node.analyserLeftNode,
        node.analyserRightNode,
      ]) {
        try {
          audioNode.disconnect();
        } catch {
          // Disconnecting an already-closed audio graph is harmless during teardown.
        }
      }
      if (node.kind === 'mic' || node.kind === 'line') {
        node.stream?.getTracks().forEach((track) => track.stop());
      }
      node.cleanup?.();
      nodesRef.current.delete(channelId);
    }
    channelsRef.current = channelsRef.current.filter((channel) => channel.id !== channelId);
    setChannels(channelsRef.current);
  }, []);

  const addMicInput = useCallback(
    async (deviceId?: string, preferredLabel?: string, signal?: AbortSignal) => {
      setError(null);
      if (signal?.aborted) {
        throw new DOMException('Audio input connection was cancelled.', 'AbortError');
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        const error = new Error('Microphone access is not supported in this browser.');
        setError(error.message);
        throw error;
      }
      const alreadyConnected = deviceId
        ? Array.from(nodesRef.current.values()).some(
            (node) =>
              node.deviceId === deviceId &&
              (node.kind === 'mic' || node.kind === 'line') &&
              node.stream?.getAudioTracks().some((track) => track.readyState === 'live')
          )
        : false;
      if (alreadyConnected) {
        const error = new Error('This audio device is already connected to the mixer.');
        setError(error.message);
        throw error;
      }

      let stream: MediaStream | undefined;
      try {
        const audioConstraints: MediaTrackConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        };
        stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: false,
        });
        if (signal?.aborted) {
          stream.getTracks().forEach((track) => track.stop());
          throw new DOMException('Audio input connection was cancelled.', 'AbortError');
        }

        const ctx = ensureAudioGraph();
        if (!ctx) {
          stream.getTracks().forEach((t) => t.stop());
          throw new Error('Web Audio API is unavailable.');
        }

        const track = stream.getAudioTracks()[0];
        if (!track || track.readyState !== 'live') {
          stream.getTracks().forEach((item) => item.stop());
          throw new Error('The selected audio device did not provide a live audio track.');
        }
        const existingMicCount = channelsRef.current.filter(
          (c) => c.kind === 'mic' || c.kind === 'line'
        ).length;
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
          {
            playInProgram: true,
            audioFollowVideo: false,
            monitorLocal: false,
            removable: true,
          }
        );

        setIsEnabled(true);
        if (existingMicCount === 0) {
          setDeviceLabel(label);
        }
        void refreshDevices();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Microphone permission denied.';
        stream?.getTracks().forEach((track) => track.stop());
        if (!signal?.aborted) setError(msg);
        throw err instanceof Error ? err : new Error(msg);
      }
    },
    [attachChannelNode, ensureAudioGraph, refreshDevices]
  );

  const enableAudio = useCallback(async () => {
    const hasMain = nodesRef.current.has('mic-main');
    if (hasMain) {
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
        (channel) =>
          channel.id !== channelId &&
          (channel.kind === 'mic' || channel.kind === 'line')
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

  const disableAudio = useCallback(() => {
    const micIds = Array.from(nodesRef.current.values())
      .filter((n) => n.kind === 'mic' || n.kind === 'line')
      .map((n) => n.id);
    micIds.forEach((id) => detachChannelNode(id));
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
          'gain' | 'pan' | 'muted' | 'solo' | 'playInProgram' | 'audioFollowVideo' | 'monitorLocal'
        >
      >
    ) => {
      channelsRef.current = channelsRef.current.map((channel) =>
        channel.id === channelId ? { ...channel, ...patch } : channel
      );
      setChannels(channelsRef.current);
      // Ensure audio context is running if user interacts with a video/camera mixer control
      if (audioCtxRef.current?.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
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
                    {
                      id: chId,
                      kind: cam.kind,
                      cameraId: cam.id,
                      label: cam.label.slice(0, 22),
                      sourceNode,
                      stream: audioOnlyStream,
                    },
                    {
                      playInProgram: true,
                      audioFollowVideo: true,
                      muted: false,
                      gain: 1.0,
                      removable: false,
                    }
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
                    {
                      id: chId,
                      kind: 'video',
                      cameraId: cam.id,
                      label: cam.label.slice(0, 22),
                      sourceNode,
                      videoEl,
                    },
                    {
                      playInProgram: true,
                      audioFollowVideo: true,
                      muted:
                        cam.kind === 'playlist'
                          ? cam.playlist?.muted ?? false
                          : cam.videoConfig?.muted ?? false,
                      gain:
                        cam.kind === 'playlist'
                          ? cam.playlist?.volume ?? 1.0
                          : cam.videoConfig?.volume ?? 1.0,
                      removable: false,
                    }
                  );
                } catch {
                  // Cross-origin video without CORS headers cannot be captured by Web Audio
                }
              }
            }
          }
        }
      }

      // Remove stale camera/video channels when their inputs are deleted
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

  const createRecordingAudioTrack = useCallback((): {
    track: MediaStreamTrack;
    cleanup: () => void;
  } | null => {
    const ctx = audioCtxRef.current;
    const masterPgm = masterPgmBusRef.current;
    if (!ctx || !masterPgm || ctx.state === 'closed') return null;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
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
    masterMonitor,
    availableDevices,
    refreshDevices,
    addMicInput,
    removeChannel,
    updateChannel,
    toggleMasterMonitor,
    syncCameraAudioChannels,
  };
}
