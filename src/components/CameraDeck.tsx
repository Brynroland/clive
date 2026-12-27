import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Lock,
  Maximize,
  ListVideo,
  MonitorUp,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  VideoOff,
} from 'lucide-react';
import { CameraSource, FitMode } from '../types/broadcast';

interface CameraDeckProps {
  cameras: CameraSource[];
  previewCameraId: string;
  previewOverlayCameraId?: string;
  programCameraId: string;
  onSelectPreview: (id: string) => void;
  onDirectCut: (id: string) => void;
  onOpenAddInput: () => void;
  onQuickAddScreenShare: () => void;
  onMoveCamera: (id: string, direction: -1 | 1) => void;
  onReconnectCamera: (id: string) => void;
  onToggleLock: (id: string) => void;
  onRemoveCamera: (id: string) => void;
  onCycleFitMode: (id: string) => void;
  onToggleSlideshowPlay: (id: string) => void;
  deviceError: string | null;
}

function LiveVideoThumb({
  stream,
  fitMode,
}: {
  stream: MediaStream;
  fitMode: FitMode;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    el.play().catch(() => {});
  }, [stream]);
  return (
    <video
      ref={ref}
      muted
      playsInline
      autoPlay
      className={`w-full h-full ${
        fitMode === 'contain'
          ? 'object-contain'
          : fitMode === 'fill'
          ? 'object-fill'
          : 'object-cover'
      }`}
    />
  );
}

export function CameraDeck({
  cameras,
  previewCameraId,
  previewOverlayCameraId,
  programCameraId,
  onSelectPreview,
  onDirectCut,
  onOpenAddInput,
  onQuickAddScreenShare,
  onMoveCamera,
  onReconnectCamera,
  onToggleLock,
  onRemoveCamera,
  onCycleFitMode,
  onToggleSlideshowPlay,
  deviceError,
}: CameraDeckProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<CameraSource['kind'] | 'all'>('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const groups = useMemo(
    () => Array.from(new Set(cameras.map((camera) => camera.group?.trim()).filter(Boolean) as string[])).sort(),
    [cameras]
  );
  const visibleCameras = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return cameras
      .map((camera, index) => ({ camera, index }))
      .filter(({ camera }) => {
        const matchesSearch =
          !query ||
          camera.label.toLocaleLowerCase().includes(query) ||
          camera.kind.toLocaleLowerCase().includes(query) ||
          camera.group?.toLocaleLowerCase().includes(query);
        return (
          matchesSearch &&
          (typeFilter === 'all' || camera.kind === typeFilter) &&
          (groupFilter === 'all' || camera.group === groupFilter)
        );
      });
  }, [cameras, groupFilter, search, typeFilter]);

  return (
    <section aria-label="Compact Input Sources Strip" className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px]">
          <h2 className="font-display font-semibold text-slate-200 tracking-tight">
            Input Sources
          </h2>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-slate-500">
            Click: Preview · Double-click: Cut
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {deviceError && (
            <span className="text-[11px] text-red-400 mr-1">{deviceError}</span>
          )}
          <button
            type="button"
            onClick={onOpenAddInput}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-500 hover:bg-blue-400 text-[11px] font-semibold text-slate-950 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3 h-3" />
            <span>Add Input</span>
          </button>
          <button
            type="button"
            onClick={onQuickAddScreenShare}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#131720] hover:bg-[#1C222E] border border-white/[0.08] text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <MonitorUp className="w-3 h-3 text-slate-400" />
            <span>Screen</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <label className="relative min-w-[140px] flex-1 max-w-[260px]">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-500" />
          <input
            type="search"
            aria-label="Search input sources"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search inputs"
            className="h-7 w-full rounded border border-white/10 bg-[#0B0E14] pl-7 pr-2 text-[10px] text-slate-200 placeholder:text-slate-600"
          />
        </label>
        <select
          aria-label="Filter input sources by type"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value as CameraSource['kind'] | 'all')}
          className="h-7 rounded border border-white/10 bg-[#0B0E14] px-2 text-[10px] text-slate-300"
        >
          <option value="all">All types</option>
          {Array.from(new Set(cameras.map((camera) => camera.kind))).sort().map((kind) => (
            <option key={kind} value={kind}>{kind}</option>
          ))}
        </select>
        <select
          aria-label="Filter input sources by group"
          value={groupFilter}
          onChange={(event) => setGroupFilter(event.target.value)}
          className="h-7 rounded border border-white/10 bg-[#0B0E14] px-2 text-[10px] text-slate-300"
        >
          <option value="all">All groups</option>
          {groups.map((group) => <option key={group} value={group}>{group}</option>)}
        </select>
        <span className="text-[9px] text-slate-500" aria-live="polite">
          {visibleCameras.length} / {cameras.length}
        </span>
      </div>

      {/* Half-size compact source tiles strip */}
      <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-1.5">
        {visibleCameras.map(({ camera: cam, index }) => {
          const isPgm = cam.id === programCameraId;
          const isPvw = cam.id === previewCameraId;
          const isOverlayPreview = cam.id === previewOverlayCameraId;
          const fitMode: FitMode = cam.fitMode ?? 'cover';
          const videoTrack = cam.stream?.getVideoTracks()[0];
          const streamIsLive = videoTrack?.readyState === 'live';
          const videoSettings = videoTrack?.getSettings();
          const formatLabel =
            videoSettings?.width && videoSettings?.height
              ? `${videoSettings.width}×${videoSettings.height}${videoSettings.frameRate ? ` · ${Math.round(videoSettings.frameRate)} fps` : ''}`
              : '';
          const fitClass =
            fitMode === 'contain'
              ? 'object-contain'
              : fitMode === 'fill'
              ? 'object-fill'
              : 'object-cover';

          const borderClass = isPgm
            ? 'border-red-500'
            : isPvw
            ? 'border-emerald-500'
            : isOverlayPreview
            ? 'border-blue-500'
            : 'border-white/[0.08] hover:border-white/25';

          return (
            <div key={cam.id} className="group relative flex flex-col min-w-0">
              <button
                type="button"
                onClick={() => onSelectPreview(cam.id)}
                onDoubleClick={() => onDirectCut(cam.id)}
                title={`${cam.label}${formatLabel ? ` (${formatLabel})` : ''} — click for Preview, double-click to Cut`}
                className={`relative aspect-video w-full rounded-sm overflow-hidden bg-[#090B0F] border ${borderClass} transition-colors text-left`}
              >
                {cam.kind === 'color' ? (
                  <div
                    className="w-full h-full flex items-center justify-center text-[9px] font-mono text-slate-600"
                    style={{ backgroundColor: cam.color ?? '#050608' }}
                  >
                    BLK
                  </div>
                ) : cam.kind === 'playlist' && cam.playlist ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-[#131720] text-blue-300">
                    <ListVideo className="w-4 h-4" />
                    <span className="text-[8px] font-semibold tracking-wide">
                      {cam.playlist.items.length} VIDEO{cam.playlist.items.length === 1 ? '' : 'S'}
                    </span>
                  </div>
                ) : cam.kind === 'video' && cam.src ? (
                  isPvw ? (
                    <video
                      src={cam.src}
                      muted
                      loop
                      playsInline
                      autoPlay
                      className={`w-full h-full ${fitClass}`}
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="w-full h-full flex flex-col items-center justify-center gap-1 bg-[#131720] text-slate-500"
                    >
                      <VideoOff className="w-3.5 h-3.5" />
                      <span className="text-[8px] font-semibold tracking-wide">VIDEO</span>
                    </div>
                  )
                ) : (cam.kind === 'webcam' || cam.kind === 'screen') && streamIsLive && cam.stream ? (
                  <LiveVideoThumb stream={cam.stream} fitMode={fitMode} />
                ) : cam.kind === 'webcam' || cam.kind === 'screen' ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-[#131720] text-slate-500">
                    <VideoOff className="w-3.5 h-3.5" />
                    <span className="text-[8px] font-semibold tracking-wide">OFFLINE</span>
                  </div>
                ) : cam.src ? (
                  <img
                    src={cam.src}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className={`w-full h-full ${fitClass}`}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-[#131720] text-slate-500">
                    <Plus className="w-3 h-3" />
                  </div>
                )}

                <div className="absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-black/85 to-transparent pointer-events-none" />
                {(cam.kind === 'webcam' || cam.kind === 'screen') && (
                  <span
                    className={`absolute top-1 left-1 rounded px-1 py-0.5 text-[7px] font-semibold leading-none ${
                      streamIsLive
                        ? 'bg-emerald-600/90 text-white'
                        : 'bg-red-600/90 text-white'
                    }`}
                  >
                    {streamIsLive ? 'LIVE' : 'OFFLINE'}
                  </span>
                )}
                <div className="absolute bottom-0.5 left-1 right-1 flex items-center justify-between gap-0.5 text-[8px] font-mono leading-none">
                  <span className="text-slate-100 font-semibold truncate">
                    {cam.label}
                  </span>
                  {isPgm ? (
                    <span className="text-red-400 font-semibold">PGM</span>
                  ) : isPvw ? (
                    <span className="text-emerald-400 font-semibold">PVW</span>
                  ) : isOverlayPreview ? (
                    <span className="text-blue-300 font-semibold">OVR</span>
                  ) : null}
                </div>
              </button>

              <div className="mt-0.5 flex items-center justify-end gap-0.5">
                <div className="flex items-center shrink-0">
                  <button
                    type="button"
                    disabled={cam.locked || index === 0 || cameras[index - 1]?.locked}
                    onClick={() => onMoveCamera(cam.id, -1)}
                    title={`Move ${cam.label} earlier`}
                    aria-label={`Move ${cam.label} earlier`}
                    className="p-0.5 text-slate-500 hover:text-slate-200 disabled:opacity-20"
                  >
                    <ArrowLeft className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    disabled={cam.locked || index === cameras.length - 1 || cameras[index + 1]?.locked}
                    onClick={() => onMoveCamera(cam.id, 1)}
                    title={`Move ${cam.label} later`}
                    aria-label={`Move ${cam.label} later`}
                    className="p-0.5 text-slate-500 hover:text-slate-200 disabled:opacity-20"
                  >
                    <ArrowRight className="h-2.5 w-2.5" />
                  </button>
                  {cam.kind === 'webcam' && !streamIsLive && (
                    <button
                      type="button"
                      onClick={() => onReconnectCamera(cam.id)}
                      title={`Reconnect ${cam.label}`}
                      aria-label={`Reconnect ${cam.label}`}
                      className="text-slate-500 hover:text-blue-400 p-0.5"
                    >
                      <RefreshCw className="w-2.5 h-2.5" />
                    </button>
                  )}
                  {cam.kind === 'slideshow' && cam.slideshow && (
                    <button
                      type="button"
                      onClick={() => onToggleSlideshowPlay(cam.id)}
                      title={cam.slideshow.playing ? 'Pause slideshow' : 'Play slideshow'}
                      className="text-slate-500 hover:text-blue-400 p-0.5"
                    >
                      {cam.slideshow.playing ? (
                        <Pause className="w-2.5 h-2.5" />
                      ) : (
                        <Play className="w-2.5 h-2.5" />
                      )}
                    </button>
                  )}

                  {cam.kind !== 'color' && (
                    <button
                      type="button"
                      onClick={() => onCycleFitMode(cam.id)}
                      title={`Scaling: ${fitMode}`}
                      className="text-slate-500 hover:text-slate-200 p-0.5"
                    >
                      <Maximize className="w-2.5 h-2.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onToggleLock(cam.id)}
                    title={cam.locked ? `Unlock ${cam.label}` : `Lock ${cam.label}`}
                    aria-label={cam.locked ? `Unlock ${cam.label}` : `Lock ${cam.label}`}
                    className={`p-0.5 ${cam.locked ? 'text-amber-400' : 'text-slate-500 hover:text-slate-200'}`}
                  >
                    <Lock className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    disabled={cam.locked}
                    onClick={() => onRemoveCamera(cam.id)}
                    title={`Remove ${cam.label}`}
                    aria-label={`Remove ${cam.label}`}
                    className="text-slate-500 hover:text-red-400 p-0.5 disabled:opacity-20"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
