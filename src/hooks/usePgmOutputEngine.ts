import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PgmOutputId,
  PgmOutputSettings,
} from '../types/broadcast';

export type PgmOutputState = 'idle' | 'connecting' | 'live' | 'stopping' | 'error';

export interface PgmOutputStatus {
  id: PgmOutputId;
  state: PgmOutputState;
  fps: number;
  bitrateKbps: number;
  frames: number;
  droppedFrames: number;
  bytesSent: number;
  elapsedSeconds: number;
  resolution: string;
  encoder: string;
  audioActive: boolean;
  message: string;
  error: string | null;
}

export interface PgmOutputCapabilities {
  ffmpegAvailable: boolean;
  rtmpAvailable: boolean;
  srtAvailable: boolean;
  encoders: {
    software: boolean;
    nvenc: boolean;
    qsv: boolean;
    amf: boolean;
  };
}

interface OutputSession {
  id: PgmOutputId;
  ws: WebSocket;
  recorder: MediaRecorder | null;
  mediaStream: MediaStream | null;
  state: PgmOutputState;
  sendChain: Promise<void>;
  startedAt: number;
  bytesSent: number;
  droppedFrames: number;
  reconnectCount: number;
  error: string | null;
}

interface UsePgmOutputEngineOptions {
  getCanvas: () => HTMLCanvasElement | null;
  getAudioTrack: () => MediaStreamTrack | null;
}

const INITIAL_OUTPUTS: Record<PgmOutputId, PgmOutputStatus> = {
  rtmp: {
    id: 'rtmp',
    state: 'idle',
    fps: 0,
    bitrateKbps: 0,
    frames: 0,
    droppedFrames: 0,
    bytesSent: 0,
    elapsedSeconds: 0,
    resolution: '',
    encoder: '',
    audioActive: false,
    message: 'Stopped',
    error: null,
  },
  srt: {
    id: 'srt',
    state: 'idle',
    fps: 0,
    bitrateKbps: 0,
    frames: 0,
    droppedFrames: 0,
    bytesSent: 0,
    elapsedSeconds: 0,
    resolution: '',
    encoder: '',
    audioActive: false,
    message: 'Stopped',
    error: null,
  },
};

export function usePgmOutputEngine({
  getCanvas,
  getAudioTrack,
}: UsePgmOutputEngineOptions) {
  const [capabilities, setCapabilities] = useState<PgmOutputCapabilities>({
    ffmpegAvailable: false,
    rtmpAvailable: false,
    srtAvailable: false,
    encoders: { software: false, nvenc: false, qsv: false, amf: false },
  });
  const [capabilitiesChecked, setCapabilitiesChecked] = useState(false);
  const [capabilityError, setCapabilityError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState(INITIAL_OUTPUTS);
  const sessionsRef = useRef(new Map<PgmOutputId, OutputSession>());
  const timerRef = useRef<number | null>(null);

  const updateOutput = useCallback(
    (id: PgmOutputId, update: Partial<PgmOutputStatus>) => {
      setOutputs((current) => ({
        ...current,
        [id]: { ...current[id], ...update },
      }));
    },
    []
  );

  const checkCapabilities = useCallback(async () => {
    try {
      const response = await fetch('/api/pgm/outputs/capabilities', { cache: 'no-store' });
      if (!response.ok) throw new Error(`Output capability check failed (${response.status}).`);
      const data = (await response.json()) as Partial<PgmOutputCapabilities>;
      setCapabilities({
        ffmpegAvailable: Boolean(data.ffmpegAvailable),
        rtmpAvailable: Boolean(data.rtmpAvailable),
        srtAvailable: Boolean(data.srtAvailable),
        encoders: {
          software: Boolean(data.encoders?.software),
          nvenc: Boolean(data.encoders?.nvenc),
          qsv: Boolean(data.encoders?.qsv),
          amf: Boolean(data.encoders?.amf),
        },
      });
      setCapabilityError(null);
    } catch (error) {
      setCapabilities({
        ffmpegAvailable: false,
        rtmpAvailable: false,
        srtAvailable: false,
        encoders: { software: false, nvenc: false, qsv: false, amf: false },
      });
      setCapabilityError(
        error instanceof Error ? error.message : 'Could not check output support.'
      );
    } finally {
      setCapabilitiesChecked(true);
    }
  }, []);

  useEffect(() => {
    void checkCapabilities();
  }, [checkCapabilities]);

  const stopOutput = useCallback(
    (id: PgmOutputId) => {
      const session = sessionsRef.current.get(id);
      if (!session) return;
      session.state = 'stopping';
      updateOutput(id, { state: 'stopping', message: 'Stopping output...' });
      if (session.recorder && session.recorder.state !== 'inactive') {
        try {
          session.recorder.stop();
        } catch {
          // The stream may already be ending.
        }
      }
      session.recorder = null;
      session.mediaStream?.getTracks().forEach((track) => track.stop());
      session.mediaStream = null;
      if (session.ws.readyState === WebSocket.OPEN) {
        try {
          session.ws.send(JSON.stringify({ type: 'stop' }));
          session.ws.close();
        } catch {
          session.ws.close();
        }
      } else if (session.ws.readyState === WebSocket.CONNECTING) {
        session.ws.close();
      }
    },
    [updateOutput]
  );

  const startOutput = useCallback(
    async (id: PgmOutputId, settings: PgmOutputSettings): Promise<boolean> => {
      if (sessionsRef.current.has(id)) return false;
      const targetAvailable = id === 'rtmp' ? capabilities.rtmpAvailable : capabilities.srtAvailable;
      if (!capabilitiesChecked || !capabilities.ffmpegAvailable || !targetAvailable) {
        updateOutput(id, {
          state: 'error',
          error: `${id.toUpperCase()} output is unavailable in the installed FFmpeg build.`,
          message: 'Output unavailable',
        });
        return false;
      }

      const canvas = getCanvas();
      if (!canvas || typeof canvas.captureStream !== 'function') {
        updateOutput(id, {
          state: 'error',
          error: 'The Program canvas is not available for capture.',
          message: 'Output unavailable',
        });
        return false;
      }
      const audioTrack = getAudioTrack();
      if (!audioTrack || audioTrack.readyState !== 'live') {
        updateOutput(id, {
          state: 'error',
          error: 'The PGM master audio bus is unavailable. Enable the audio mixer and try again.',
          message: 'PGM audio unavailable',
        });
        return false;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let ws: WebSocket;
      try {
        ws = new WebSocket(`${protocol}//${window.location.host}/ws/pgm-output`);
      } catch (error) {
        updateOutput(id, {
          state: 'error',
          error: error instanceof Error ? error.message : 'Could not create the output connection.',
          message: 'Output unavailable',
        });
        return false;
      }
      ws.binaryType = 'arraybuffer';
      const session: OutputSession = {
        id,
        ws,
        recorder: null,
        mediaStream: null,
        state: 'connecting',
        sendChain: Promise.resolve(),
        startedAt: Date.now(),
        bytesSent: 0,
        droppedFrames: 0,
        reconnectCount: 0,
        error: null,
      };
      sessionsRef.current.set(id, session);
      updateOutput(id, {
        ...INITIAL_OUTPUTS[id],
        state: 'connecting',
        audioActive: true,
        message: `Starting ${id.toUpperCase()} output...`,
        resolution: settings.resolution,
      });

      let mimeType: string | undefined;
      try {
        mimeType =
          typeof MediaRecorder === 'undefined'
            ? undefined
            : [
                'video/webm;codecs=vp8,opus',
                'video/webm;codecs=vp9,opus',
                'video/webm',
              ].find((type) => MediaRecorder.isTypeSupported(type));
      } catch (error) {
        sessionsRef.current.delete(id);
        if (ws.readyState === WebSocket.CONNECTING) {
          ws.addEventListener('open', () => ws.close(), { once: true });
        } else {
          ws.close();
        }
        updateOutput(id, {
          state: 'error',
          error: error instanceof Error ? error.message : 'Could not select a media recorder format.',
          message: 'Output unavailable',
        });
        return false;
      }

      const fail = (message: string) => {
        session.state = 'error';
        session.error = message;
        if (session.recorder && session.recorder.state !== 'inactive') {
          try {
            session.recorder.stop();
          } catch {
            // The recorder may already be ending.
          }
        }
        session.recorder = null;
        session.mediaStream?.getTracks().forEach((track) => track.stop());
        session.mediaStream = null;
        updateOutput(id, { state: 'error', error: message, message: 'Output failed', audioActive: false });
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      };

      const createRecorder = () => {
        const stream = session.mediaStream;
        if (!stream) throw new Error('The PGM capture stream is unavailable.');
        const recorder = mimeType
          ? new MediaRecorder(stream, {
              mimeType,
              videoBitsPerSecond: settings.videoBitrateKbps * 1000,
              audioBitsPerSecond: settings.audioBitrateKbps * 1000,
            })
          : new MediaRecorder(stream);
        recorder.ondataavailable = (event) => {
          if (!event.data.size || ws.readyState !== WebSocket.OPEN) return;
          if (ws.bufferedAmount > 8 * 1024 * 1024) {
            session.droppedFrames += Math.round(settings.fps * 0.5);
            ws.send(JSON.stringify({ type: 'clientStats', droppedFrames: session.droppedFrames }));
            updateOutput(id, { droppedFrames: session.droppedFrames });
            return;
          }
          const blob = event.data;
          session.sendChain = session.sendChain
            .then(() => blob.arrayBuffer())
            .then((buffer) => {
              if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 12 * 1024 * 1024) {
                session.droppedFrames += Math.round(settings.fps * 0.5);
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ type: 'clientStats', droppedFrames: session.droppedFrames }));
                }
                updateOutput(id, { droppedFrames: session.droppedFrames });
                return;
              }
              ws.send(buffer);
              session.bytesSent += buffer.byteLength;
              updateOutput(id, { bytesSent: session.bytesSent });
            })
            .catch((error: unknown) => {
              fail(error instanceof Error ? error.message : 'Could not queue PGM media data.');
            });
        };
        recorder.onerror = () => fail(`${id.toUpperCase()} output encoder failed.`);
        recorder.start(500);
        session.recorder = recorder;
      };

      const finishStart = (): boolean => {
        try {
          const stream = canvas.captureStream(settings.fps);
          stream.addTrack(audioTrack.clone());
          session.mediaStream = stream;
          createRecorder();
          return true;
        } catch (error) {
          fail(error instanceof Error ? error.message : 'Could not start PGM capture.');
          return false;
        }
      };

      return new Promise<boolean>((resolve) => {
        let settled = false;
        const settle = (value: boolean) => {
          if (settled) return;
          settled = true;
          resolve(value);
        };
        ws.onopen = () => {
          if (session.state === 'stopping') {
            ws.close();
            settle(false);
            return;
          }
          ws.send(
            JSON.stringify({
              type: 'start',
              config: {
                id,
                ...(id === 'rtmp'
                  ? { rtmpUrl: settings.rtmpUrl, streamKey: settings.rtmpStreamKey }
                  : {
                      srtAddress: settings.srtAddress,
                      srtPort: settings.srtPort,
                      srtMode: settings.srtMode,
                      srtLatencyMs: settings.srtLatencyMs,
                      srtStreamId: settings.srtStreamId,
                      srtPassphrase: settings.srtPassphrase,
                    }),
                resolution: settings.resolution,
                fps: settings.fps,
                videoBitrateKbps: settings.videoBitrateKbps,
                audioBitrateKbps: settings.audioBitrateKbps,
                encoder: settings.encoder,
                preset: settings.encoderPreset,
              },
            })
          );
          settle(finishStart());
        };
        ws.onerror = () => {
          fail(`Could not connect to the ${id.toUpperCase()} PGM output worker.`);
          settle(false);
        };
        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(String(event.data)) as Record<string, unknown>;
            if (data['type'] === 'error') {
              fail(String(data['error'] || `${id.toUpperCase()} output failed.`));
              settle(false);
              return;
            }
            if (data['type'] === 'recreateMediaRecorder') {
              const stream = session.mediaStream;
              if (!stream?.getVideoTracks().some((track) => track.readyState === 'live')) {
                fail('The Program video source ended during reconnect.');
                return;
              }
              const restart = async () => {
                await session.sendChain;
                if (ws.readyState !== WebSocket.OPEN || session.state === 'stopping') return;
                try {
                  createRecorder();
                  ws.send(JSON.stringify({ type: 'mediaReady' }));
                  session.reconnectCount += 1;
                  updateOutput(id, {
                    state: 'connecting',
                    message: `Reconnecting (${session.reconnectCount}/3)...`,
                  });
                } catch (error) {
                  fail(error instanceof Error ? error.message : 'Could not restart the PGM encoder.');
                }
              };
              const previousRecorder = session.recorder;
              if (previousRecorder && previousRecorder.state !== 'inactive') {
                previousRecorder.onstop = () => {
                  if (session.recorder === previousRecorder) session.recorder = null;
                  void restart();
                };
                previousRecorder.stop();
              } else {
                void restart();
              }
              return;
            }
            if (data['type'] !== 'status') return;
            const state = data['state'] as PgmOutputState | undefined;
            if (state) session.state = state;
            if (state === 'error') {
              session.error = String(data['error'] || `${id.toUpperCase()} output failed.`);
              session.recorder?.stop();
              session.recorder = null;
              session.mediaStream?.getTracks().forEach((track) => track.stop());
              session.mediaStream = null;
              updateOutput(id, {
                state,
                error: session.error,
                message: String(data['message'] || 'Output failed'),
                audioActive: false,
              });
              ws.close();
              settle(false);
              return;
            }
            if (state === 'idle') {
              if (session.recorder && session.recorder.state !== 'inactive') {
                try {
                  session.recorder.stop();
                } catch {
                  // The recorder may already be ending.
                }
              }
              session.recorder = null;
              session.mediaStream?.getTracks().forEach((track) => track.stop());
              session.mediaStream = null;
              updateOutput(id, {
                state: 'idle',
                fps: 0,
                bitrateKbps: 0,
                audioActive: false,
                message: typeof data['message'] === 'string' ? data['message'] : 'Stopped',
                error: null,
              });
              ws.close();
              settle(false);
              return;
            }
            updateOutput(id, {
              state: state ?? session.state,
              fps: typeof data['fps'] === 'number' ? data['fps'] : 0,
              bitrateKbps: typeof data['bitrateKbps'] === 'number' ? data['bitrateKbps'] : 0,
              frames: typeof data['frames'] === 'number' ? data['frames'] : 0,
              droppedFrames:
                typeof data['droppedFrames'] === 'number'
                  ? Math.max(session.droppedFrames, data['droppedFrames'])
                  : session.droppedFrames,
              bytesSent:
                typeof data['bytesSent'] === 'number'
                  ? Math.max(session.bytesSent, data['bytesSent'])
                  : session.bytesSent,
              elapsedSeconds: Math.max(0, Math.floor((Date.now() - session.startedAt) / 1000)),
              resolution: typeof data['resolution'] === 'string' ? data['resolution'] : settings.resolution,
              encoder: typeof data['encoder'] === 'string' ? data['encoder'] : '',
              audioActive: state === 'live' || state === 'connecting',
              message: typeof data['message'] === 'string' ? data['message'] : session.state,
              error: typeof data['error'] === 'string' ? data['error'] : null,
            });
            settle(true);
          } catch {
            fail('Received invalid status from the PGM output worker.');
          }
        };
        ws.onclose = () => {
          if (sessionsRef.current.get(id) === session) sessionsRef.current.delete(id);
          session.recorder?.stop();
          session.recorder = null;
          session.mediaStream?.getTracks().forEach((track) => track.stop());
          session.mediaStream = null;
          if (session.state !== 'error') {
            session.state = 'idle';
            updateOutput(id, {
              state: 'idle',
              fps: 0,
              bitrateKbps: 0,
              audioActive: false,
              message: 'Stopped',
              error: null,
            });
          }
          settle(false);
        };
      });
    },
    [capabilities, capabilitiesChecked, getAudioTrack, getCanvas, updateOutput]
  );

  const reconnectOutput = useCallback(
    async (id: PgmOutputId, settings: PgmOutputSettings): Promise<boolean> => {
      const existing = sessionsRef.current.get(id);
      if (existing && existing.ws.readyState !== WebSocket.CLOSED) {
        const closed = new Promise<void>((resolve) => {
          const timeout = window.setTimeout(resolve, 1500);
          existing.ws.addEventListener(
            'close',
            () => {
              window.clearTimeout(timeout);
              resolve();
            },
            { once: true }
          );
        });
        stopOutput(id);
        await closed;
      }
      return startOutput(id, settings);
    },
    [startOutput, stopOutput]
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      for (const session of sessionsRef.current.values()) {
        if (session.state === 'live' || session.state === 'connecting') {
          updateOutput(session.id, {
            elapsedSeconds: Math.max(0, Math.floor((Date.now() - session.startedAt) / 1000)),
          });
        }
      }
    }, 1000);
    timerRef.current = timer;
    return () => {
      window.clearInterval(timer);
      timerRef.current = null;
      for (const session of sessionsRef.current.values()) {
        session.recorder?.stop();
        session.mediaStream?.getTracks().forEach((track) => track.stop());
        session.ws.close();
      }
      sessionsRef.current.clear();
    };
  }, [updateOutput]);

  return {
    capabilities,
    capabilitiesChecked,
    capabilityError,
    outputs,
    isActive: Object.values(outputs).some(
      (output) =>
        output.state === 'connecting' ||
        output.state === 'live' ||
        output.state === 'stopping'
    ),
    isLive: Object.values(outputs).some((output) => output.state === 'live'),
    startOutput,
    stopOutput,
    reconnectOutput,
    refreshCapabilities: checkCapabilities,
  };
}
