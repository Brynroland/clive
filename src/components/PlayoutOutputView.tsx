import { useEffect, useRef, useState } from 'react';
import {
  ActiveBibleOverlay,
  ActiveLowerThirdOverlay,
  ActiveLyricsOverlay,
  CameraSource,
  CountdownState,
  SplitScreenState,
} from '../types/broadcast';
import { MediaAssetCache, renderBroadcastScene } from '../utils/canvasRenderer';

export type PlayoutOutputMode = 'projector' | 'overlays' | 'clean' | 'pgm';

export const OUTPUT_CHANNEL_NAME = 'brynetic_church_live_output';
export const OUTPUT_SNAPSHOT_KEY = 'brynetic_live_output_snapshot_v1';

export interface PlayoutOutputPayload {
  cameras: Array<Omit<CameraSource, 'stream'>>;
  programCameraId: string;
  isFtbActive: boolean;
  ambientMotion: boolean;
  splitScreen: SplitScreenState;
  lyricsOverlay: ActiveLyricsOverlay;
  bibleOverlay: ActiveBibleOverlay;
  lowerThirdOverlay: ActiveLowerThirdOverlay;
  countdown: CountdownState;
  graphicOverlayCameraIds?: string[];
  backdropSrc: string;
  updatedAt: number;
}

function loadSnapshot(): PlayoutOutputPayload | null {
  try {
    const raw = localStorage.getItem(OUTPUT_SNAPSHOT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PlayoutOutputPayload;
  } catch {
    return null;
  }
}

export function PlayoutOutputView({ mode }: { mode: PlayoutOutputMode }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<PlayoutOutputPayload | null>(loadSnapshot());
  const outputFrameRef = useRef<ImageBitmap | null>(null);
  const cacheRef = useRef<MediaAssetCache>({ images: new Map(), videos: new Map() });
  const ltAnimRef = useRef(0);
  const ftbRef = useRef(0);
  const [hasSignal, setHasSignal] = useState(Boolean(stateRef.current));

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlBg = html.style.background;
    const prevBodyBg = body.style.background;
    const prevBodyOverflow = body.style.overflow;

    const bg = mode === 'overlays' ? 'transparent' : '#000000';
    html.style.background = bg;
    body.style.background = bg;
    body.style.overflow = 'hidden';

    const titleMap: Record<PlayoutOutputMode, string> = {
      projector: 'Brynetic Church Live — Projector Output',
      overlays: 'Brynetic Church Live — Overlays Output',
      clean: 'Brynetic Church Live — Clean Feed Output',
      pgm: 'Brynetic Church Live — PGM Browser Source',
    };
    document.title = titleMap[mode];

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(OUTPUT_CHANNEL_NAME);
      channel.onmessage = (ev) => {
        const msg = ev.data;
        if (msg?.type === 'OUTPUT_STATE' && msg.payload) {
          stateRef.current = msg.payload as PlayoutOutputPayload;
          setHasSignal(true);
        }
      };
      channel.postMessage({ type: 'REQUEST_STATE' });
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === OUTPUT_SNAPSHOT_KEY && ev.newValue) {
        try {
          stateRef.current = JSON.parse(ev.newValue) as PlayoutOutputPayload;
          setHasSignal(true);
        } catch {}
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('storage', onStorage);
      channel?.close();
      html.style.background = prevHtmlBg;
      body.style.background = prevBodyBg;
      body.style.overflow = prevBodyOverflow;
    };
  }, [mode]);

  useEffect(() => {
    let active = true;
    let decodingFrame = false;
    let reconnectTimer = 0;
    let socket: WebSocket | null = null;
    let lastErrorAt = 0;

    const connect = () => {
      if (!active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(
        `${protocol}//${window.location.host}/ws/playout?role=viewer&mode=${mode}`
      );
      socket.binaryType = 'blob';
      socket.onmessage = async (event) => {
        if (typeof event.data === 'string' || decodingFrame) return;
        decodingFrame = true;
        try {
          const bitmap = await createImageBitmap(event.data as Blob);
          if (!active) {
            bitmap.close();
            return;
          }
          outputFrameRef.current?.close();
          outputFrameRef.current = bitmap;
          setHasSignal(true);
        } catch (error) {
          if (Date.now() - lastErrorAt > 5000) {
            console.error(`Could not decode the live ${mode} playout frame.`, error);
            lastErrorAt = Date.now();
          }
        } finally {
          decodingFrame = false;
        }
      };
      socket.onerror = () => {
        if (Date.now() - lastErrorAt > 5000) {
          console.error(`The ${mode} playout connection failed.`);
          lastErrorAt = Date.now();
        }
      };
      socket.onclose = () => {
        if (active) reconnectTimer = window.setTimeout(connect, 1000);
      };
    };

    connect();
    return () => {
      active = false;
      window.clearTimeout(reconnectTimer);
      socket?.close();
      outputFrameRef.current?.close();
      outputFrameRef.current = null;
    };
  }, [mode]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastDraw = 0;
    const frameInterval = 1000 / 30;

    const tick = (now: number) => {
      if (now - lastDraw < frameInterval - 1) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      lastDraw = now;

      const canvas = canvasRef.current;
      const s = stateRef.current;
      if (canvas && outputFrameRef.current) {
        const bitmap = outputFrameRef.current;
        if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
        }
        const ctx = canvas.getContext('2d', { alpha: mode === 'overlays' });
        if (ctx) {
          ctx.imageSmoothingEnabled = false;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        }
      } else if (canvas && s) {
        const ctx = canvas.getContext('2d', { alpha: mode === 'overlays' });
        if (ctx) {
          const targetLt = s.lowerThirdOverlay.visible ? 1 : 0;
          ltAnimRef.current += (targetLt - ltAnimRef.current) * Math.min(1, dt * 8);
          if (Math.abs(targetLt - ltAnimRef.current) < 0.005) ltAnimRef.current = targetLt;

          const targetFtb = s.isFtbActive ? 1 : 0;
          ftbRef.current += (targetFtb - ftbRef.current) * Math.min(1, dt * 6);
          if (Math.abs(targetFtb - ftbRef.current) < 0.005) ftbRef.current = targetFtb;

          const cameras = s.cameras as CameraSource[];
          const primaryCamera = cameras.find((c) => c.id === s.programCameraId);

          const hideOverlays = mode === 'clean';
          const overlaysOnly = mode === 'overlays';

          renderBroadcastScene({
            ctx,
            width: canvas.width,
            height: canvas.height,
            nowMs: now,
            primaryCamera,
            secondaryCamera: undefined,
            allCameras: cameras,
            splitScreen: overlaysOnly ? { ...s.splitScreen, visible: false } : s.splitScreen,
            transitionType: 'cut',
            transitionProgress: 0,
            ftbAlpha: overlaysOnly ? 0 : ftbRef.current,
            ambientMotion: s.ambientMotion,
            lyrics: hideOverlays ? { ...s.lyricsOverlay, visible: false } : s.lyricsOverlay,
            bible: hideOverlays ? { ...s.bibleOverlay, visible: false } : s.bibleOverlay,
            lowerThird: hideOverlays
              ? { ...s.lowerThirdOverlay, visible: false }
              : s.lowerThirdOverlay,
            lowerThirdAnim: hideOverlays ? 0 : ltAnimRef.current,
            countdown: hideOverlays ? { ...s.countdown, visible: false } : s.countdown,
            backdropSrc: s.backdropSrc,
            cache: cacheRef.current,
            overlaysOnly,
          });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [mode]);

  const handleToggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  return (
    <div
      onDoubleClick={handleToggleFullscreen}
      className={`fixed inset-0 flex items-center justify-center overflow-hidden select-none ${
        mode === 'overlays' ? 'bg-transparent' : 'bg-black'
      }`}
    >
      <canvas
        ref={canvasRef}
        width={1920}
        height={1080}
        className="w-full h-full object-contain"
      />
      {!hasSignal && mode !== 'overlays' && (
        <div className="absolute inset-0 flex items-center justify-center text-slate-400 text-sm font-medium pointer-events-none">
          Waiting for {mode === 'pgm' ? 'Full HD PGM' : 'Program'} feed from Brynetic Church Live...
        </div>
      )}
    </div>
  );
}
