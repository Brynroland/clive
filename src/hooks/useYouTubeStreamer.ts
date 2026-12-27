import { useCallback, useEffect, useRef, useState } from 'react';
import { StreamPlatform, StreamSettings } from '../types/broadcast';

export type RelayStreamState = 'idle' | 'connecting' | 'live' | 'stopping' | 'error';

export interface TargetStatus {
  platform: StreamPlatform;
  state: RelayStreamState;
  fps: number;
  bitrateKbps: number;
  frames: number;
  droppedFrames: number;
  encoder: string;
  resolution: string;
  targetFps: number;
  targetBitrateKbps: number;
  message: string;
  error: string | null;
}

export interface AvailableStreamEncoders {
  software: boolean;
  nvenc: boolean;
  qsv: boolean;
  amf: boolean;
}

export interface YouTubeStreamerStatus {
  relayAvailable: boolean;
  relayChecked: boolean;
  availableEncoders: AvailableStreamEncoders;
  state: RelayStreamState;
  bytesSent: number;
  fps: number;
  bitrateKbps: number;
  elapsedSeconds: number;
  frames: number;
  droppedFrames: number;
  audioTrackAvailable: boolean;
  message: string;
  error: string | null;
  targets: TargetStatus[];
  startStream: (settings: StreamSettings) => Promise<boolean>;
  stopStream: () => void;
  clearError: () => void;
}

interface UseYouTubeStreamerOptions {
  getCanvas: () => HTMLCanvasElement | null;
  getPortraitCanvas?: () => HTMLCanvasElement | null;
  getAudioTrack: () => MediaStreamTrack | null;
}

interface ActiveSessionHandle {
  platform: StreamPlatform;
  ws: WebSocket;
  recorder: MediaRecorder | null;
  bytesSent: number;
  state: RelayStreamState;
  fps: number;
  bitrateKbps: number;
  frames: number;
  droppedFrames: number;
  encoder: string;
  resolution: string;
  targetFps: number;
  targetBitrateKbps: number;
  message: string;
  error: string | null;
  sendChain: Promise<void>;
  mediaStream: MediaStream | null;
}

export function useYouTubeStreamer({
  getCanvas,
  getPortraitCanvas,
  getAudioTrack,
}: UseYouTubeStreamerOptions): YouTubeStreamerStatus {
  const [relayAvailable, setRelayAvailable] = useState(false);
  const [relayChecked, setRelayChecked] = useState(false);
  const [availableEncoders, setAvailableEncoders] = useState<AvailableStreamEncoders>({
    software: false,
    nvenc: false,
    qsv: false,
    amf: false,
  });
  const [state, setState] = useState<RelayStreamState>('idle');
  const [bytesSent, setBytesSent] = useState(0);
  const [fps, setFps] = useState(0);
  const [bitrateKbps, setBitrateKbps] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [frames, setFrames] = useState(0);
  const [droppedFrames, setDroppedFrames] = useState(0);
  const [audioTrackAvailable, setAudioTrackAvailable] = useState(false);
  const [message, setMessage] = useState('Ready');
  const [error, setError] = useState<string | null>(null);
  const [targets, setTargets] = useState<TargetStatus[]>([]);

  const sessionsRef = useRef<ActiveSessionHandle[]>([]);
  const silentAudioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);
  const stopCleanupTimerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);

  const checkRelay = useCallback(async (): Promise<boolean> => {
    try {
      const resp = await fetch('/api/stream/status');
      if (resp.ok) {
        const data = await resp.json();
        const ok = Boolean(data.ffmpegAvailable);
        if (data.encoders && typeof data.encoders === 'object') {
          setAvailableEncoders({
            software: Boolean(data.encoders.software),
            nvenc: Boolean(data.encoders.nvenc),
            qsv: Boolean(data.encoders.qsv),
            amf: Boolean(data.encoders.amf),
          });
        }
        setRelayAvailable(ok);
        return ok;
      }
      setRelayAvailable(false);
      return false;
    } catch {
      setRelayAvailable(false);
      return false;
    } finally {
      setRelayChecked(true);
    }
  }, []);

  useEffect(() => {
    checkRelay();
  }, [checkRelay]);

  const syncAggregateTelemetry = useCallback(() => {
    const sessions = sessionsRef.current;
    if (sessions.length === 0) {
      setState('idle');
      setFps(0);
      setBitrateKbps(0);
      setFrames(0);
      setDroppedFrames(0);
      setTargets([]);
      return;
    }

    const anyLive = sessions.some((s) => s.state === 'live');
    const anyConnecting = sessions.some((s) => s.state === 'connecting');
    const anyStopping = sessions.some((s) => s.state === 'stopping');
    const allError = sessions.every((s) => s.state === 'error');
    const allIdle = sessions.every((s) => s.state === 'idle');

    const nextState: RelayStreamState = anyLive
      ? 'live'
      : anyConnecting
      ? 'connecting'
      : anyStopping
      ? 'stopping'
      : allError
      ? 'error'
      : allIdle
      ? 'idle'
      : 'idle';

    const totalBytes = sessions.reduce((sum, s) => sum + s.bytesSent, 0);
    const maxFps = Math.max(0, ...sessions.map((s) => s.fps));
    const totalBitrate = sessions.reduce(
      (sum, s) => sum + (s.state === 'live' ? s.bitrateKbps : 0),
      0
    );
    const totalFrames = sessions.reduce((sum, s) => sum + s.frames, 0);
    const totalDroppedFrames = sessions.reduce((sum, s) => sum + s.droppedFrames, 0);
    const firstErr = sessions.find((s) => s.error)?.error ?? null;

    const liveLabels = sessions
      .filter((s) => s.state === 'live')
      .map((s) => (s.platform === 'youtube' ? 'YouTube 16:9' : 'TikTok 9:16'));

    setState(nextState);
    setBytesSent(totalBytes);
    setFps(maxFps);
    setBitrateKbps(totalBitrate);
    setFrames(totalFrames);
    setDroppedFrames(totalDroppedFrames);
    setError(firstErr);
    setMessage(
      anyLive
        ? `Live on ${liveLabels.join(' + ')}`
        : anyConnecting
        ? 'Connecting to broadcast servers...'
        : anyStopping
        ? 'Stopping stream...'
        : firstErr
        ? 'Connection error'
        : 'Broadcast ended'
    );
    setTargets(
      sessions.map((s) => ({
        platform: s.platform,
        state: s.state,
        fps: s.fps,
        bitrateKbps: s.bitrateKbps,
        frames: s.frames,
        droppedFrames: s.droppedFrames,
        encoder: s.encoder,
        resolution: s.resolution,
        targetFps: s.targetFps,
        targetBitrateKbps: s.targetBitrateKbps,
        message: s.message,
        error: s.error,
      }))
    );

    if (nextState === 'idle' || nextState === 'error') {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
  }, []);

  const cleanupSessions = useCallback(() => {
    if (stopCleanupTimerRef.current !== null) {
      window.clearTimeout(stopCleanupTimerRef.current);
      stopCleanupTimerRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const existing = sessionsRef.current;
    sessionsRef.current = [];
    for (const s of existing) {
      if (s.recorder && s.recorder.state !== 'inactive') {
        try {
          s.recorder.stop();
        } catch {}
      }
      s.recorder = null;
      s.mediaStream?.getTracks().forEach((track) => track.stop());
      s.mediaStream = null;
      if (s.ws.readyState === WebSocket.OPEN) {
        try {
          s.ws.send(JSON.stringify({ type: 'stop' }));
        } catch {}
      }
      try {
        s.ws.close();
      } catch {}
    }
    if (silentAudioCtxRef.current) {
      silentAudioCtxRef.current.close().catch(() => {});
      silentAudioCtxRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    setState('stopping');
    setMessage('Stopping stream...');
    const active = sessionsRef.current;
    if (active.length === 0) {
      fetch('/api/stream/stop', { method: 'POST' }).catch(() => {});
      setState('idle');
      setFps(0);
      setBitrateKbps(0);
      setFrames(0);
      setDroppedFrames(0);
      setTargets([]);
      setAudioTrackAvailable(false);
      setMessage('Broadcast ended');
      return;
    }

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    for (const s of active) {
      s.state = 'stopping';
      if (s.recorder && s.recorder.state !== 'inactive') {
        try {
          s.recorder.stop();
        } catch {}
      }
      s.recorder = null;
      if (s.ws.readyState === WebSocket.OPEN) {
        try {
          s.ws.send(JSON.stringify({ type: 'stop' }));
        } catch {}
      }
    }

    if (stopCleanupTimerRef.current !== null) {
      window.clearTimeout(stopCleanupTimerRef.current);
    }
    stopCleanupTimerRef.current = window.setTimeout(() => {
      stopCleanupTimerRef.current = null;
      cleanupSessions();
      setState('idle');
      setFps(0);
      setBitrateKbps(0);
      setFrames(0);
      setDroppedFrames(0);
      setTargets([]);
      setAudioTrackAvailable(false);
      setMessage('Broadcast ended');
    }, 400);
  }, [cleanupSessions]);

  const createGuaranteedAudioTrack = useCallback((): MediaStreamTrack | null => {
    const liveTrack = getAudioTrack();
    if (liveTrack && liveTrack.readyState === 'live') {
      return liveTrack;
    }
    try {
      if (silentAudioCtxRef.current && silentAudioCtxRef.current.state !== 'closed') {
        silentAudioCtxRef.current.close().catch(() => {});
        silentAudioCtxRef.current = null;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const dest = ctx.createMediaStreamDestination();
      osc.connect(gain);
      gain.connect(dest);
      osc.start();
      silentAudioCtxRef.current = ctx;
      return dest.stream.getAudioTracks()[0] ?? null;
    } catch {
      return null;
    }
  }, [getAudioTrack]);

  const startStream = useCallback(
    async (settings: StreamSettings): Promise<boolean> => {
      setError(null);

      const outboundTargets: Array<{
        platform: StreamPlatform;
        rtmpUrl: string;
        streamKey: string;
        canvas: HTMLCanvasElement;
        resolution: '1280x720' | '1920x1080' | '720x1280' | '1080x1920';
      }> = [];

      const landscapeCanvas = getCanvas();
      const portraitCanvas = getPortraitCanvas?.() ?? landscapeCanvas;

      if (settings.youtubeEnabled && settings.streamKey.trim().length >= 6 && landscapeCanvas) {
        outboundTargets.push({
          platform: 'youtube',
          rtmpUrl: settings.rtmpUrl,
          streamKey: settings.streamKey.trim(),
          canvas: landscapeCanvas,
          resolution: settings.resolution === '1920x1080' ? '1920x1080' : '1280x720',
        });
      }

      if (settings.tiktokEnabled && settings.tiktokStreamKey.trim().length >= 6 && portraitCanvas) {
        outboundTargets.push({
          platform: 'tiktok',
          rtmpUrl: settings.tiktokRtmpUrl,
          streamKey: settings.tiktokStreamKey.trim(),
          canvas: portraitCanvas,
          resolution: settings.resolution === '1920x1080' ? '1080x1920' : '720x1280',
        });
      }

      if (outboundTargets.length === 0) {
        setState('error');
        setError('Enable YouTube or TikTok and enter a valid stream key before going live.');
        return false;
      }

      if (outboundTargets.some((t) => typeof t.canvas.captureStream !== 'function')) {
        setState('error');
        setError('Canvas streaming is not supported in this browser.');
        return false;
      }

      let isRelayReady = relayAvailable;
      if (!isRelayReady) {
        isRelayReady = await checkRelay();
      }
      if (!isRelayReady) {
        setState('error');
        setError(
          'The server FFmpeg relay is unavailable. Restart the server or use OBS with Clean Feed.'
        );
        return false;
      }

      cleanupSessions();

      setState('connecting');
      setBytesSent(0);
      setFps(0);
      setBitrateKbps(0);
      setElapsedSeconds(0);
      setFrames(0);
      setDroppedFrames(0);
      setTargets([]);
      setMessage('Opening stream relay...');

      const hasLiveMixerTrack = getAudioTrack()?.readyState === 'live';
      setAudioTrackAvailable(hasLiveMixerTrack);
      const baseAudioTrack = createGuaranteedAudioTrack();
      if (!baseAudioTrack) {
        setState('error');
        setError('Could not create the program audio track. Check the audio mixer and permissions.');
        return false;
      }
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';

      const preferredTypes = [
        'video/webm;codecs=h264,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm',
      ];
      const mimeType =
        preferredTypes.find(
          (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)
        ) ?? '';

      const results = await Promise.all(
        outboundTargets.map(
          (target) =>
            new Promise<boolean>((resolve) => {
              const ws = new WebSocket(`${protocol}//${window.location.host}/ws/stream`);
              ws.binaryType = 'arraybuffer';

              const handle: ActiveSessionHandle = {
                platform: target.platform,
                ws,
                recorder: null,
                bytesSent: 0,
                state: 'connecting',
                fps: 0,
                bitrateKbps: 0,
                frames: 0,
                droppedFrames: 0,
                encoder: '',
                resolution: target.resolution,
                targetFps: settings.fps,
                targetBitrateKbps: settings.videoBitrateKbps,
                message: `Connecting to ${target.platform === 'youtube' ? 'YouTube' : 'TikTok'}...`,
                error: null,
                sendChain: Promise.resolve(),
                mediaStream: null,
              };
              sessionsRef.current.push(handle);
              let settled = false;

              const createRecorder = (stream: MediaStream) => {
                const bitrateKbps = settings.videoBitrateKbps;
                const recorder = mimeType
                  ? new MediaRecorder(stream, {
                      mimeType,
                      videoBitsPerSecond: bitrateKbps * 1000,
                      audioBitsPerSecond: settings.audioBitrateKbps * 1000,
                    })
                  : new MediaRecorder(stream);
                recorder.ondataavailable = (ev) => {
                  if (!ev.data || ev.data.size === 0 || ws.readyState !== WebSocket.OPEN) return;
                  if (ws.bufferedAmount > 8 * 1024 * 1024) {
                    handle.droppedFrames += Math.round(settings.fps * 0.5);
                    ws.send(
                      JSON.stringify({
                        type: 'clientStats',
                        platform: target.platform,
                        droppedFrames: handle.droppedFrames,
                      })
                    );
                    syncAggregateTelemetry();
                    return;
                  }
                  const blob = ev.data;
                  handle.sendChain = handle.sendChain
                    .then(() => blob.arrayBuffer())
                    .then((buf) => {
                      if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 12 * 1024 * 1024) {
                        ws.send(buf);
                        handle.bytesSent += buf.byteLength;
                        syncAggregateTelemetry();
                      } else {
                        handle.droppedFrames += Math.round(settings.fps * 0.5);
                        if (ws.readyState === WebSocket.OPEN) {
                          ws.send(
                            JSON.stringify({
                              type: 'clientStats',
                              platform: target.platform,
                              droppedFrames: handle.droppedFrames,
                            })
                          );
                        }
                        syncAggregateTelemetry();
                      }
                    })
                    .catch(() => {});
                };
                recorder.onerror = () =>
                  failSession(`Browser encoder error on ${target.platform} stream.`);
                recorder.start(500);
                handle.recorder = recorder;
              };

              const failSession = (errText: string) => {
                if (handle.recorder && handle.recorder.state !== 'inactive') {
                  try {
                    handle.recorder.stop();
                  } catch {}
                }
                handle.recorder = null;
                handle.mediaStream?.getTracks().forEach((track) => track.stop());
                handle.mediaStream = null;
                handle.state = 'error';
                handle.error = errText;
                handle.message = 'Stream failed';
                syncAggregateTelemetry();
                if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                  ws.close();
                }
                if (!settled) {
                  settled = true;
                  resolve(false);
                }
              };

              ws.onerror = () =>
                failSession(`Could not connect to the ${target.platform} relay WebSocket.`);

              ws.onopen = () => {
                const bitrateKbps = settings.videoBitrateKbps;

                ws.send(
                  JSON.stringify({
                    type: 'start',
                    targets: [
                      {
                        platform: target.platform,
                        rtmpUrl: target.rtmpUrl,
                        streamKey: target.streamKey,
                      },
                    ],
                    resolution: target.resolution,
                    fps: settings.fps,
                    videoBitrateKbps: bitrateKbps,
                    audioBitrateKbps: settings.audioBitrateKbps,
                    encoder: settings.encoder,
                    encoderPreset: settings.encoderPreset,
                    reconnectLimit: settings.reconnectLimit,
                  })
                );

                try {
                  const stream = target.canvas.captureStream(settings.fps);
                  handle.mediaStream = stream;
                  if (baseAudioTrack && baseAudioTrack.readyState === 'live') {
                    stream.addTrack(baseAudioTrack.clone());
                  }
                  createRecorder(stream);

                  if (!settled) {
                    settled = true;
                    resolve(true);
                  }
                } catch (err) {
                  failSession(
                    err instanceof Error ? err.message : 'Unable to capture canvas stream.'
                  );
                }
              };

              ws.onmessage = (ev) => {
                try {
                  const payload = JSON.parse(String(ev.data)) as Record<string, unknown>;
                  if (
                    payload['type'] === 'recreateMediaRecorder' &&
                    payload['platform'] === target.platform
                  ) {
                    const stream = handle.mediaStream;
                    if (
                      !stream ||
                      !stream.getVideoTracks().some((track) => track.readyState === 'live')
                    ) {
                      failSession('The program video source ended during reconnect.');
                      return;
                    }
                    const restartRecorder = async () => {
                      await handle.sendChain;
                      if (ws.readyState !== WebSocket.OPEN) return;
                      try {
                        createRecorder(stream);
                        ws.send(JSON.stringify({ type: 'mediaReady', platform: target.platform }));
                      } catch (err) {
                        failSession(
                          err instanceof Error
                            ? err.message
                            : 'Could not restart the media encoder after network loss.'
                        );
                      }
                    };
                    const currentRecorder = handle.recorder;
                    if (currentRecorder && currentRecorder.state !== 'inactive') {
                      currentRecorder.onstop = () => {
                        if (handle.recorder === currentRecorder) handle.recorder = null;
                        restartRecorder();
                      };
                      currentRecorder.stop();
                    } else {
                      restartRecorder();
                    }
                    return;
                  }
                  if (payload['type'] === 'error') {
                    failSession(String(payload['error'] || 'Relay error.'));
                    return;
                  }
                  if (payload['type'] === 'status') {
                    const nextState = payload['state'] as RelayStreamState;
                    if (nextState) handle.state = nextState;
                    if (typeof payload['fps'] === 'number') handle.fps = payload['fps'];
                    if (typeof payload['bitrateKbps'] === 'number') {
                      handle.bitrateKbps = payload['bitrateKbps'];
                    }
                    if (typeof payload['frames'] === 'number') handle.frames = payload['frames'];
                    if (typeof payload['droppedFrames'] === 'number') {
                      handle.droppedFrames = Math.max(handle.droppedFrames, payload['droppedFrames']);
                    }
                    const statusTargets = payload['targets'];
                    if (Array.isArray(statusTargets)) {
                      const statusTarget = statusTargets.find(
                        (item) =>
                          typeof item === 'object' &&
                          item !== null &&
                          (item as Record<string, unknown>)['platform'] === target.platform
                      );
                      if (statusTarget && typeof statusTarget === 'object') {
                        const targetData = statusTarget as Record<string, unknown>;
                        if (typeof targetData['encoder'] === 'string') {
                          handle.encoder = targetData['encoder'];
                        }
                        if (typeof targetData['resolution'] === 'string') {
                          handle.resolution = targetData['resolution'];
                        }
                        if (typeof targetData['targetFps'] === 'number') {
                          handle.targetFps = targetData['targetFps'];
                        }
                        if (typeof targetData['targetBitrateKbps'] === 'number') {
                          handle.targetBitrateKbps = targetData['targetBitrateKbps'];
                        }
                      }
                    }
                    if (typeof payload['bytesSent'] === 'number' && payload['bytesSent'] > 0) {
                      handle.bytesSent = Math.max(handle.bytesSent, payload['bytesSent']);
                    }
                    if (typeof payload['message'] === 'string') handle.message = payload['message'];
                    if (payload['error']) {
                      handle.error = String(payload['error']);
                      if (nextState === 'error' && handle.recorder && handle.recorder.state !== 'inactive') {
                        try {
                          handle.recorder.stop();
                        } catch {}
                        handle.recorder = null;
                      }
                      handle.mediaStream?.getTracks().forEach((track) => track.stop());
                      handle.mediaStream = null;
                      if (nextState === 'error' && ws.readyState === WebSocket.OPEN) {
                        ws.close();
                      }
                    } else if (nextState === 'idle') {
                      if (handle.recorder && handle.recorder.state !== 'inactive') {
                        try {
                          handle.recorder.stop();
                        } catch {}
                        handle.recorder = null;
                      }
                      handle.mediaStream?.getTracks().forEach((track) => track.stop());
                      handle.mediaStream = null;
                    }
                    syncAggregateTelemetry();
                  }
                } catch {}
              };

              ws.onclose = () => {
                if (handle.recorder && handle.recorder.state !== 'inactive') {
                  try {
                    handle.recorder.stop();
                  } catch {}
                  handle.recorder = null;
                  handle.mediaStream?.getTracks().forEach((track) => track.stop());
                  handle.mediaStream = null;
                }
                if (handle.state !== 'error') {
                  handle.state = 'idle';
                  handle.fps = 0;
                  handle.bitrateKbps = 0;
                }
                syncAggregateTelemetry();
              };
            })
        )
      );

      const anyStarted = results.some(Boolean);
      if (anyStarted) {
        startedAtRef.current = Date.now();
        timerRef.current = window.setInterval(() => {
          setElapsedSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000));
          setBytesSent(sessionsRef.current.reduce((sum, s) => sum + s.bytesSent, 0));
        }, 1000);
      }
      syncAggregateTelemetry();
      return anyStarted;
    },
    [
      checkRelay,
      cleanupSessions,
      createGuaranteedAudioTrack,
      getCanvas,
      getAudioTrack,
      getPortraitCanvas,
      relayAvailable,
      syncAggregateTelemetry,
    ]
  );

  useEffect(() => {
    return () => {
      cleanupSessions();
    };
  }, [cleanupSessions]);

  return {
    relayAvailable,
    relayChecked,
    state,
    bytesSent,
    fps,
    bitrateKbps,
    elapsedSeconds,
    frames,
    droppedFrames,
    audioTrackAvailable,
    message,
    error,
    targets,
    availableEncoders,
    startStream,
    stopStream,
    clearError: () => setError(null),
  };
}
