import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  ChevronLeft,
  ChevronRight,
  FlipHorizontal2,
  GripVertical,
  Lock,
  Maximize,
  Pause,
  Palette,
  Play,
  Repeat,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Zap,
  ZoomIn,
} from 'lucide-react';
import {
  CameraColorGrade,
  CameraSource,
  FitMode,
  OverlayButtonAssignment,
  VideoPlaylistConfig,
} from '../types/broadcast';
import { formatTimecode } from '../utils/formatters';
import { ColorGradeEditor } from './ColorGradeEditor';

interface InputControlStripProps {
  camera: CameraSource | undefined;
  isOnAir: boolean;
  isOverlayPreview: boolean;
  getVideoElement: (cameraId: string) => HTMLVideoElement | null;
  onDirectCut: (id: string) => void;
  onCycleFitMode: (id: string) => void;
  onToggleMirror: (id: string) => void;
  onUpdateVideoConfig: (
    id: string,
    patch: { loop?: boolean; muted?: boolean; volume?: number; playbackRate?: number }
  ) => void;
  onUpdatePlaylistConfig: (id: string, patch: Partial<VideoPlaylistConfig>) => void;
  onPlayPlaylist: (id: string, target: 'preview' | 'program') => void;
  onAddPlaylistVideos: (id: string, files: File[]) => void;
  onToggleSlideshowPlay: (id: string) => void;
  onRenameCamera: (id: string, label: string) => void;
  onUpdateCameraGroup: (id: string, group: string) => void;
  onDuplicateCamera: (id: string) => void;
  onToggleCameraLock: (id: string) => void;
  onStepSlideshow: (id: string, delta: number) => void;
  onJumpSlideshow: (id: string, index: number) => void;
  onReorderSlideshow: (id: string, sourceIndex: number, targetIndex: number) => void;
  onUpdateSlideshowConfig: (
    id: string,
    patch: { durationSeconds?: number; zoomEnabled?: boolean }
  ) => void;
  onUpdateColorGrade: (cameraId: string, patch: Partial<CameraColorGrade>) => void;
  onUploadColorLut: (cameraId: string, file: File) => Promise<void>;
  onClearColorLut: (cameraId: string) => void;
  onRemoveCamera: (id: string) => void;
  overlayAssignments: Array<OverlayButtonAssignment | null>;
  activeGraphicOverlayIds: string[];
  onToggleImageOverlay: (slot: number, cameraId: string) => void;
  onUpdateImageOverlayTransform: (
    cameraId: string,
    patch: { overlayScale?: number; overlayX?: number; overlayY?: number }
  ) => void;
}

export function InputControlStrip({
  camera,
  isOnAir,
  isOverlayPreview,
  getVideoElement,
  onDirectCut,
  onCycleFitMode,
  onToggleMirror,
  onUpdateVideoConfig,
  onUpdatePlaylistConfig,
  onPlayPlaylist,
  onAddPlaylistVideos,
  onToggleSlideshowPlay,
  onRenameCamera,
  onUpdateCameraGroup,
  onDuplicateCamera,
  onToggleCameraLock,
  onStepSlideshow,
  onJumpSlideshow,
  onReorderSlideshow,
  onUpdateSlideshowConfig,
  onUpdateColorGrade,
  onUploadColorLut,
  onClearColorLut,
  onRemoveCamera,
  overlayAssignments,
  activeGraphicOverlayIds,
  onToggleImageOverlay,
  onUpdateImageOverlayTransform,
}: InputControlStripProps) {
  const [nameDraft, setNameDraft] = useState(camera?.label ?? '');
  const [groupDraft, setGroupDraft] = useState(camera?.group ?? '');
  const [showColorGrade, setShowColorGrade] = useState(false);
  const draggedPlaylistIndexRef = useRef<number | null>(null);
  const draggedSlideIdRef = useRef<string | null>(null);
  const overlayDragStartRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    overlayX: number;
    overlayY: number;
    width: number;
    height: number;
  } | null>(null);
  const [videoState, setVideoState] = useState({
    paused: false,
    currentTime: 0,
    duration: 0,
    ready: false,
  });

  useEffect(() => {
    setNameDraft(camera?.label ?? '');
    setGroupDraft(camera?.group ?? '');
    setShowColorGrade(false);
  }, [camera?.id, camera?.label, camera?.group]);

  // Poll the active <video> element inside the canvas cache for smooth scrubber updates
  useEffect(() => {
    if (!camera || (camera.kind !== 'video' && camera.kind !== 'playlist')) {
      setVideoState({ paused: false, currentTime: 0, duration: 0, ready: false });
      return;
    }

    const sync = () => {
      const el = getVideoElement(camera.id);
      if (!el) return;
      setVideoState({
        paused: el.paused,
        currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
        duration: Number.isFinite(el.duration) ? el.duration : 0,
        ready: el.readyState >= 1,
      });
    };

    sync();
    const id = window.setInterval(sync, 200);
    return () => window.clearInterval(id);
  }, [camera, getVideoElement]);

  if (!camera) return null;

  const fitMode: FitMode = camera.fitMode ?? 'cover';
  const overlayScale = camera.overlayScale ?? 1;
  const overlayX = camera.overlayX ?? 0;
  const overlayY = camera.overlayY ?? 0;
  const handleOverlayPointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (camera.locked) return;
    const rect = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!rect) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    overlayDragStartRef.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      overlayX,
      overlayY,
      width: rect.width,
      height: rect.height,
    };
  };
  const handleOverlayPointerMove = (event: ReactPointerEvent<HTMLImageElement>) => {
    const start = overlayDragStartRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    onUpdateImageOverlayTransform(camera.id, {
      overlayX: Math.max(-1, Math.min(1, start.overlayX + ((event.clientX - start.clientX) / start.width) * 2)),
      overlayY: Math.max(-1, Math.min(1, start.overlayY + ((event.clientY - start.clientY) / start.height) * 2)),
    });
  };
  const muted = camera.videoConfig?.muted ?? true;
  const loop = camera.videoConfig?.loop ?? true;
  const volume = camera.videoConfig?.volume ?? 1;
  const playbackRate = camera.videoConfig?.playbackRate ?? 1;
  const playlist = camera.kind === 'playlist' ? camera.playlist : undefined;
  const effectiveMuted = playlist?.muted ?? muted;
  const effectiveLoop = playlist?.loop ?? loop;
  const effectiveVolume = playlist?.volume ?? volume;
  const effectivePlaybackRate = playlist?.playbackRate ?? playbackRate;
  const updatePlayback = (
    patch: { loop?: boolean; muted?: boolean; volume?: number; playbackRate?: number }
  ) => {
    if (camera.kind === 'playlist') onUpdatePlaylistConfig(camera.id, patch);
    else onUpdateVideoConfig(camera.id, patch);
  };
  const movePlaylistItemTo = (sourceIndex: number, targetIndex: number) => {
    if (!playlist || sourceIndex === targetIndex) return;
    const items = [...playlist.items];
    if (sourceIndex < 0 || sourceIndex >= items.length || targetIndex < 0 || targetIndex >= items.length) {
      return;
    }
    const currentId = playlist.items[playlist.currentIndex]?.id;
    const [moved] = items.splice(sourceIndex, 1);
    items.splice(targetIndex, 0, moved);
    onUpdatePlaylistConfig(camera.id, {
      items,
      currentIndex: Math.max(0, items.findIndex((entry) => entry.id === currentId)),
    });
  };

  const handleVideoTogglePlay = () => {
    const el = getVideoElement(camera.id);
    if (!el) return;
    if (el.paused) {
      const restartPlaylist = camera.kind === 'playlist' && el.ended;
      if (camera.kind === 'playlist') {
        onUpdatePlaylistConfig(camera.id, {
          playing: true,
          ...(restartPlaylist ? { currentIndex: 0 } : {}),
        });
      }
      el.play().catch(() => {});
    } else {
      el.pause();
      if (camera.kind === 'playlist') {
        onUpdatePlaylistConfig(camera.id, { playing: false });
      }
    }
    setVideoState((prev) => ({ ...prev, paused: el.paused }));
  };

  const handleVideoSeek = (nextTime: number) => {
    const el = getVideoElement(camera.id);
    if (!el || !Number.isFinite(nextTime)) return;
    el.currentTime = Math.max(0, Math.min(el.duration || nextTime, nextTime));
    setVideoState((prev) => ({ ...prev, currentTime: el.currentTime }));
  };

  const handleVideoRestart = () => {
    const el = getVideoElement(camera.id);
    if (!el) return;
    el.currentTime = 0;
    el.play().catch(() => {});
    if (camera.kind === 'playlist') {
      onUpdatePlaylistConfig(camera.id, { playing: true });
    }
    setVideoState((prev) => ({ ...prev, currentTime: 0, paused: false }));
  };

  return (
    <>
    <div
      aria-label="Selected input controls"
      className="bg-[#111622] border border-white/[0.08] rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2.5"
    >
      {/* Left: Selected input label & quick kind badge */}
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded ${
            isOnAir
              ? 'bg-red-500/20 text-red-400'
              : isOverlayPreview
              ? 'bg-blue-500/20 text-blue-300'
              : 'bg-emerald-500/20 text-emerald-400'
          }`}
        >
          {isOnAir ? 'PGM' : isOverlayPreview ? 'OVR' : 'PVW'}
        </span>
        <input
          aria-label="Input name"
          value={nameDraft}
          maxLength={26}
          disabled={camera.locked}
          onChange={(event) => setNameDraft(event.target.value)}
          onBlur={() => {
            const nextName = nameDraft.trim().slice(0, 26);
            setNameDraft(nextName || camera.label);
            if (nextName && nextName !== camera.label) onRenameCamera(camera.id, nextName);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          className="w-[150px] rounded bg-transparent px-1 text-[12px] font-semibold text-slate-100 outline-none focus:bg-white/[0.06] disabled:opacity-70"
        />
        <label className="inline-flex items-center gap-1 text-[9px] text-slate-500">
          Group
          <input
            aria-label="Input group"
            value={groupDraft}
            maxLength={24}
            disabled={camera.locked}
            onChange={(event) => setGroupDraft(event.target.value)}
            onBlur={() => {
              const nextGroup = groupDraft.trim().slice(0, 24);
              setGroupDraft(nextGroup);
              if (nextGroup !== (camera.group ?? '')) {
                onUpdateCameraGroup(camera.id, nextGroup);
              }
            }}
            placeholder="Ungrouped"
            className="w-[90px] rounded bg-white/[0.04] px-1.5 py-1 text-[10px] text-slate-300 placeholder:text-slate-600 disabled:opacity-50"
          />
        </label>
        <span className="text-[11px] font-mono text-slate-500 uppercase">
          {camera.kind}
        </span>
      </div>

      {/* Center: Kind-specific transport controls */}
      {(camera.kind === 'video' || (camera.kind === 'playlist' && playlist)) && (
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px] justify-center">
          <button
            type="button"
            onClick={handleVideoRestart}
            title="Restart video"
            className="h-7 w-7 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 inline-flex items-center justify-center"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleVideoTogglePlay}
            className="h-7 px-2.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
          >
            {videoState.paused ? (
              <>
                <Play className="w-3 h-3" />
                <span>Play</span>
              </>
            ) : (
              <>
                <Pause className="w-3 h-3" />
                <span>Pause</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-2 flex-1 min-w-[160px] max-w-[340px]">
            <span className="text-[10px] font-mono tabular-nums text-slate-400 w-11 text-right shrink-0">
              {formatTimecode(videoState.currentTime)}
            </span>
            <input
              type="range"
              aria-label="Seek video position"
              min={0}
              max={videoState.duration || 1}
              step={0.1}
              value={Math.min(videoState.currentTime, videoState.duration || 1)}
              disabled={!videoState.ready || videoState.duration <= 0}
              onChange={(e) => handleVideoSeek(Number(e.target.value))}
              className="flex-1 accent-blue-500 disabled:opacity-40"
            />
            <span className="text-[10px] font-mono tabular-nums text-slate-500 w-11 shrink-0">
              {formatTimecode(videoState.duration)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => updatePlayback({ muted: !effectiveMuted })}
            title={effectiveMuted ? 'Unmute video' : 'Mute video'}
            className={`h-7 w-7 rounded inline-flex items-center justify-center ${
              effectiveMuted
                ? 'bg-white/[0.06] text-slate-400 hover:text-slate-200'
                : 'bg-blue-500/20 text-blue-400'
            }`}
          >
            {effectiveMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>

          <input
            type="range"
            aria-label="Video volume"
            min={0}
            max={1}
            step={0.05}
            value={effectiveMuted ? 0 : effectiveVolume}
            onChange={(e) => {
              const v = Number(e.target.value);
              updatePlayback({ volume: v, muted: v === 0 });
            }}
            className="w-16 accent-blue-500"
          />

          <button
            type="button"
            onClick={() => updatePlayback({ loop: !effectiveLoop })}
            title="Toggle loop"
            className={`h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 ${
              effectiveLoop
                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/40'
                : 'bg-white/[0.05] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Repeat className="w-3 h-3" />
            <span>Loop</span>
          </button>

          <select
            aria-label="Video playback speed"
            value={effectivePlaybackRate}
            onChange={(e) =>
              updatePlayback({ playbackRate: Number(e.target.value) })
            }
            className="h-7 px-1.5 rounded bg-[#0B0E14] border border-white/10 text-[11px] font-mono text-slate-200"
          >
            <option value={0.5}>0.5×</option>
            <option value={0.75}>0.75×</option>
            <option value={1}>1×</option>
            <option value={1.25}>1.25×</option>
            <option value={1.5}>1.5×</option>
            <option value={2}>2×</option>
          </select>
        </div>
      )}

      {camera.kind === 'playlist' && playlist && (
        <div className="w-full border-t border-white/[0.08] pt-2 flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-mono text-slate-400 shrink-0">
            {playlist.items.length
              ? `${Math.min(playlist.currentIndex + 1, playlist.items.length)} / ${playlist.items.length}`
              : 'EMPTY'}
          </span>
          <button
            type="button"
            onClick={() =>
              onUpdatePlaylistConfig(camera.id, {
                currentIndex:
                  playlist.items.length > 0
                    ? (playlist.currentIndex - 1 + playlist.items.length) % playlist.items.length
                    : 0,
              })
            }
            disabled={playlist.items.length < 2}
            title="Previous video"
            className="h-7 w-7 rounded bg-white/[0.06] text-slate-200 disabled:opacity-30"
          >
            <ChevronLeft className="w-3.5 h-3.5 mx-auto" />
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdatePlaylistConfig(camera.id, {
                currentIndex:
                  playlist.items.length > 0
                    ? (playlist.currentIndex + 1) % playlist.items.length
                    : 0,
              })
            }
            disabled={playlist.items.length < 2}
            title="Next video"
            className="h-7 w-7 rounded bg-white/[0.06] text-slate-200 disabled:opacity-30"
          >
            <ChevronRight className="w-3.5 h-3.5 mx-auto" />
          </button>
          <button
            type="button"
            onClick={() => onPlayPlaylist(camera.id, 'preview')}
            disabled={playlist.items.length === 0}
            className="h-7 px-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold disabled:opacity-40"
          >
            Play with PVW
          </button>
          <button
            type="button"
            onClick={() => onPlayPlaylist(camera.id, 'program')}
            disabled={playlist.items.length === 0}
            className="h-7 px-2 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-semibold disabled:opacity-40"
          >
            Play with PGM
          </button>
          <label className="inline-flex items-center gap-1 px-2 h-7 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-slate-200 cursor-pointer">
            <Upload className="w-3 h-3" />
            Add videos
            <input
              type="file"
              accept="video/*"
              multiple
              className="sr-only"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                if (files.length) onAddPlaylistVideos(camera.id, files);
                event.currentTarget.value = '';
              }}
            />
          </label>
          <span className="text-[10px] text-slate-500">
            PGM/PVW playback applies to the full ordered list.
          </span>

          <div className="w-full max-h-[130px] overflow-y-auto studio-scroll space-y-1">
            {playlist.items.map((item, index) => (
              <div
                key={item.id}
                draggable
                onDragStart={(event) => {
                  draggedPlaylistIndexRef.current = index;
                  event.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const sourceIndex = draggedPlaylistIndexRef.current;
                  draggedPlaylistIndexRef.current = null;
                  if (sourceIndex !== null) movePlaylistItemTo(sourceIndex, index);
                }}
                onDragEnd={() => {
                  draggedPlaylistIndexRef.current = null;
                }}
                className={`flex items-center gap-1 rounded px-1.5 py-1 ${
                  index === playlist.currentIndex
                    ? 'bg-blue-500/10 border border-blue-500/30'
                    : 'bg-black/10 border border-transparent'
                }`}
              >
                <span className="w-5 text-center text-[10px] font-mono text-slate-500">
                  {index + 1}
                </span>
                <GripVertical className="w-3 h-3 shrink-0 text-slate-600 cursor-grab" />
                <span className="min-w-0 flex-1 truncate text-[11px] text-slate-300" title={item.name}>
                  {item.name}
                </span>
                <button
                  type="button"
                  disabled={index === 0}
                  aria-label={`Move ${item.name} up`}
                  onClick={() => {
                    const items = [...playlist.items];
                    [items[index - 1], items[index]] = [items[index], items[index - 1]];
                    const currentId = playlist.items[playlist.currentIndex]?.id;
                    onUpdatePlaylistConfig(camera.id, {
                      items,
                      currentIndex: items.findIndex((entry) => entry.id === currentId),
                    });
                  }}
                  className="p-1 text-slate-500 hover:text-white disabled:opacity-30"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={index === playlist.items.length - 1}
                  aria-label={`Move ${item.name} down`}
                  onClick={() => {
                    const items = [...playlist.items];
                    [items[index], items[index + 1]] = [items[index + 1], items[index]];
                    const currentId = playlist.items[playlist.currentIndex]?.id;
                    onUpdatePlaylistConfig(camera.id, {
                      items,
                      currentIndex: items.findIndex((entry) => entry.id === currentId),
                    });
                  }}
                  className="p-1 text-slate-500 hover:text-white disabled:opacity-30"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${item.name} from playlist`}
                  onClick={() => {
                    const items = playlist.items.filter((entry) => entry.id !== item.id);
                    const currentId = playlist.items[playlist.currentIndex]?.id;
                    const nextCurrentIndex = items.findIndex((entry) => entry.id === currentId);
                    onUpdatePlaylistConfig(camera.id, {
                      items,
                      currentIndex: Math.max(0, nextCurrentIndex),
                    });
                  }}
                  className="p-1 text-slate-500 hover:text-red-400"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
            {playlist.items.length === 0 && (
              <p className="py-2 text-center text-[11px] text-slate-500">Add videos to this playlist to begin.</p>
            )}
          </div>
        </div>
      )}

      {camera.kind === 'slideshow' && camera.slideshow && (
        <div className="flex flex-wrap items-center gap-2 flex-1 justify-center">
          <button
            type="button"
            onClick={() => onStepSlideshow(camera.id, -1)}
            title="Previous slide"
            className="h-7 w-7 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 inline-flex items-center justify-center"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onToggleSlideshowPlay(camera.id)}
            className="h-7 px-2.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
          >
            {camera.slideshow.playing ? (
              <>
                <Pause className="w-3 h-3" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3" />
                <span>Auto Play</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onStepSlideshow(camera.id, 1)}
            title="Next slide"
            className="h-7 w-7 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 inline-flex items-center justify-center"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <div className="flex w-full items-center gap-1 overflow-x-auto studio-scroll py-1">
            {camera.slideshow.slides.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                draggable
                onDragStart={(event) => {
                  draggedSlideIdRef.current = s.id;
                  event.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const sourceId = draggedSlideIdRef.current;
                  draggedSlideIdRef.current = null;
                  const sourceIndex = camera.slideshow?.slides.findIndex((slide) => slide.id === sourceId) ?? -1;
                  if (sourceIndex >= 0) onReorderSlideshow(camera.id, sourceIndex, idx);
                }}
                onDragEnd={() => {
                  draggedSlideIdRef.current = null;
                }}
                onClick={() => onJumpSlideshow(camera.id, idx)}
                title={`Drag to reorder · Slide ${idx + 1}: ${s.name}`}
                className={`w-[72px] shrink-0 overflow-hidden rounded border transition-colors ${
                  camera.slideshow?.manualSlideIndex === idx
                    ? 'border-blue-400'
                    : 'border-white/10 hover:border-white/40'
                }`}
              >
                <img src={s.src} alt="" className="h-10 w-full object-cover" />
                <span className="block truncate px-1 text-[8px] text-slate-400">
                  {idx + 1}. {s.name}
                </span>
              </button>
            ))}
          </div>

          <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <span>{camera.slideshow.durationSeconds}s</span>
            <input
              type="range"
              min={2}
              max={20}
              step={1}
              value={camera.slideshow.durationSeconds}
              onChange={(e) =>
                onUpdateSlideshowConfig(camera.id, {
                  durationSeconds: Number(e.target.value),
                })
              }
              className="w-16 accent-blue-500"
            />
          </label>

          <button
            type="button"
            onClick={() =>
              onUpdateSlideshowConfig(camera.id, {
                zoomEnabled: !camera.slideshow?.zoomEnabled,
              })
            }
            className={`h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 ${
              camera.slideshow.zoomEnabled
                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/40'
                : 'bg-white/[0.05] text-slate-400 hover:text-slate-200'
            }`}
          >
            <ZoomIn className="w-3 h-3" />
            <span>Zoom</span>
          </button>
        </div>
      )}

      {/* Right: Common controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {camera.kind === 'image' && (
          <div
            role="group"
            aria-label="Assign image to numbered overlays"
            className="grid grid-cols-3 grid-rows-2 gap-0.5 border-r border-white/10 pr-1.5"
          >
            {Array.from({ length: 6 }, (_, slot) => {
              const isAssigned =
                overlayAssignments[slot]?.kind === 'image' &&
                overlayAssignments[slot]?.id === camera.id;
              return (
                <button
                  key={slot}
                  type="button"
                  aria-label={`Assign or clear ${camera.label} overlay ${slot + 1}`}
                  aria-pressed={isAssigned}
                  disabled={camera.locked}
                  onClick={() => onToggleImageOverlay(slot, camera.id)}
                  title={
                    activeGraphicOverlayIds.includes(camera.id)
                      ? `Overlay ${slot + 1}: assigned in blue; graphic is currently on air`
                      : `Assign ${camera.label} to overlay ${slot + 1}`
                  }
                  className={`h-5 w-6 rounded border text-[9px] font-mono font-bold disabled:opacity-40 ${
                    isAssigned
                      ? 'border-blue-500 bg-blue-600 text-white'
                      : 'border-white/10 bg-white/[0.05] text-slate-400 hover:bg-white/[0.12]'
                  }`}
                >
                  {slot + 1}
                </button>
              );
            })}
          </div>
        )}
        <button
          type="button"
          aria-expanded={showColorGrade}
          aria-controls="selected-input-color-grade"
          disabled={camera.locked}
          onClick={() => setShowColorGrade((open) => !open)}
          className={`h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 ${
            camera.colorGrade?.enabled
              ? 'bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/30'
              : 'bg-white/[0.05] hover:bg-white/[0.12] text-slate-300'
          } disabled:opacity-40`}
        >
          <Palette className="w-3 h-3" />
          <span>Color Grade</span>
          {camera.colorGrade?.enabled && <span aria-label="Grade enabled" className="h-1.5 w-1.5 rounded-full bg-fuchsia-300" />}
        </button>
        <button
          type="button"
          onClick={() => onDuplicateCamera(camera.id)}
          title={`Duplicate ${camera.label} source reference`}
          aria-label={`Duplicate ${camera.label}`}
          className="h-7 px-2 rounded bg-white/[0.05] hover:bg-white/[0.12] text-[11px] font-medium text-slate-300 inline-flex items-center gap-1"
        >
          <Copy className="w-3 h-3" />
          <span>Duplicate</span>
        </button>
        <button
          type="button"
          onClick={() => onToggleCameraLock(camera.id)}
          title={camera.locked ? 'Unlock input' : 'Lock input'}
          aria-label={camera.locked ? 'Unlock input' : 'Lock input'}
          className={`h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 ${
            camera.locked
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              : 'bg-white/[0.05] hover:bg-white/[0.12] text-slate-300'
          }`}
        >
          <Lock className="w-3 h-3" />
          <span>{camera.locked ? 'Locked' : 'Lock'}</span>
        </button>
        {camera.kind !== 'color' && (
          <button
            type="button"
            onClick={() => onCycleFitMode(camera.id)}
            title={`Scaling mode: ${fitMode}`}
            className="h-7 px-2 rounded bg-white/[0.05] hover:bg-white/[0.12] text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 capitalize"
          >
            <Maximize className="w-3 h-3 text-slate-400" />
            <span>{fitMode}</span>
          </button>
        )}

        {(camera.kind === 'webcam' || camera.kind === 'image' || camera.kind === 'video') && (
          <button
            type="button"
            onClick={() => onToggleMirror(camera.id)}
            title="Mirror horizontally"
            className={`h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 ${
              camera.mirrored
                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/40'
                : 'bg-white/[0.05] hover:bg-white/[0.12] text-slate-300'
            }`}
          >
            <FlipHorizontal2 className="w-3 h-3" />
            <span>Flip</span>
          </button>
        )}

        {!isOnAir && !isOverlayPreview && (
          <button
            type="button"
            onClick={() =>
              camera.kind === 'playlist'
                ? onPlayPlaylist(camera.id, 'program')
                : onDirectCut(camera.id)
            }
            className="h-7 px-2.5 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Zap className="w-3 h-3" />
            <span>Take On Air</span>
          </button>
        )}

        <button
          type="button"
          disabled={camera.locked}
          onClick={() => onRemoveCamera(camera.id)}
          title={`Remove ${camera.label}`}
          aria-label={`Remove ${camera.label}`}
          className="h-7 px-2 rounded bg-white/[0.05] hover:bg-red-600/25 text-slate-400 hover:text-red-400 inline-flex items-center gap-1 text-[11px] disabled:opacity-40 disabled:hover:bg-white/[0.05]"
        >
          <Trash2 className="w-3 h-3" />
          <span>Remove Input</span>
        </button>
      </div>
    </div>
    {camera.kind === 'image' && camera.src && (
      <section
        aria-label="Image overlay positioning"
        className="w-full rounded-md border border-white/[0.08] bg-[#111622] px-3 py-2 flex flex-wrap items-center gap-3"
      >
        <div
          className="relative h-[104px] w-[185px] shrink-0 overflow-hidden rounded border border-white/10"
          style={{
            backgroundColor: '#151923',
            backgroundImage:
              'linear-gradient(45deg, #202633 25%, transparent 25%), linear-gradient(-45deg, #202633 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #202633 75%), linear-gradient(-45deg, transparent 75%, #202633 75%)',
            backgroundSize: '16px 16px',
            backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
          }}
        >
          <img
            src={camera.src}
            alt={`${camera.label} overlay preview. Drag to reposition.`}
            draggable={false}
            onPointerDown={handleOverlayPointerDown}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={(event) => {
              overlayDragStartRef.current = null;
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }}
            onPointerCancel={() => {
              overlayDragStartRef.current = null;
            }}
            onLostPointerCapture={() => {
              overlayDragStartRef.current = null;
            }}
            style={{
              position: 'absolute',
              left: `calc(50% + ${overlayX * 50}%)`,
              top: `calc(50% + ${overlayY * 50}%)`,
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              transform: `translate(-50%, -50%) scale(${overlayScale})`,
              transformOrigin: 'center',
              touchAction: 'none',
              cursor: camera.locked ? 'default' : 'grab',
            }}
            className="select-none"
          />
          <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[9px] text-slate-300">
            Drag to position
          </span>
        </div>

        <div className="min-w-[150px] flex-1 space-y-2">
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <label htmlFor={`image-overlay-scale-${camera.id}`}>Overlay scale</label>
            <span className="font-mono text-slate-200">{Math.round(overlayScale * 100)}%</span>
          </div>
          <input
            id={`image-overlay-scale-${camera.id}`}
            aria-label="Image overlay scale"
            type="range"
            min={0.1}
            max={2}
            step={0.05}
            value={overlayScale}
            disabled={camera.locked}
            onChange={(event) =>
              onUpdateImageOverlayTransform(camera.id, { overlayScale: Number(event.target.value) })
            }
            className="w-full accent-blue-500 disabled:opacity-40"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-500">Preview positioning; assignment stays off air</span>
            <button
              type="button"
              onClick={() => onUpdateImageOverlayTransform(camera.id, { overlayScale: 1, overlayX: 0, overlayY: 0 })}
              disabled={camera.locked}
              className="h-6 px-2 rounded bg-white/[0.06] text-[10px] text-slate-300 hover:bg-white/[0.12] disabled:opacity-40"
            >
              Reset
            </button>
          </div>
        </div>

      </section>
    )}
    {showColorGrade && (
      <div id="selected-input-color-grade" className="w-full">
        <ColorGradeEditor
          camera={camera}
          onUpdate={onUpdateColorGrade}
          onUploadLut={onUploadColorLut}
          onClearLut={onClearColorLut}
        />
      </div>
    )}
    </>
  );
}
