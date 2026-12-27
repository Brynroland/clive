import { RefObject } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  Grid3X3,
  LayoutGrid,
  Maximize2,
  Mic,
  MicOff,
  Square,
  Video,
} from 'lucide-react';
import {
  CameraSource,
  PortraitFitMode,
  RecordingFormat,
  RecordingMode,
  OverlayButtonAssignment,
  TransitionType,
} from '../types/broadcast';
import { RecorderStatus } from '../hooks/useSermonRecorder';
import { formatTimecode } from '../utils/formatters';
import { TRANSITION_OPTIONS } from '../utils/splitLayouts';

interface MonitorStageProps {
  previewCanvasRef: RefObject<HTMLCanvasElement | null>;
  onPreviewPointerDown: (event: ReactPointerEvent<HTMLCanvasElement>) => void;
  onPreviewPointerMove: (event: ReactPointerEvent<HTMLCanvasElement>) => void;
  onPreviewPointerUp: (event: ReactPointerEvent<HTMLCanvasElement>) => void;
  onPreviewPointerCancel: (event: ReactPointerEvent<HTMLCanvasElement>) => void;
  programCanvasRef: RefObject<HTMLCanvasElement | null>;
  portraitCanvasRef: RefObject<HTMLCanvasElement | null>;
  previewCamera: CameraSource | undefined;
  programCamera: CameraSource | undefined;
  transitionType: TransitionType;
  onChangeTransitionType: (t: TransitionType) => void;
  transitionDurationMs: number;
  onChangeTransitionDuration: (ms: number) => void;
  isTransitioning: boolean;
  isFtbActive: boolean;
  onCut: () => void;
  onAuto: () => void;
  onToggleFtb: () => void;
  showSafeGuides: boolean;
  onToggleSafeGuides: () => void;
  ambientMotion: boolean;
  onToggleAmbientMotion: () => void;
  portraitFitMode: PortraitFitMode;
  onChangePortraitFitMode: (mode: PortraitFitMode) => void;
  onOpenCleanFeed: () => void;
  audioEnabled: boolean;
  audioMuted: boolean;
  audioLevelLeft: number;
  audioLevelRight: number;
  onToggleAudioEnable: () => void;
  onToggleAudioMute: () => void;
  recordingMode: RecordingMode;
  recordingFormat?: RecordingFormat;
  onChangeRecordingMode: (mode: RecordingMode) => void;
  recordingStatus: RecorderStatus;
  recordingSeconds: number;
  onQuickRecordToggle: () => void;
  isLive: boolean;
  liveSeconds: number;
  activeOverlaySummary: string;
  overlayAssignments: Array<OverlayButtonAssignment | null>;
  activeOverlaySlots: boolean[];
  onToggleOverlay: (slot: number) => void;
  stageRef?: RefObject<HTMLElement | null>;
  splitActive?: boolean;
  splitPreviewActive?: boolean;
  onOpenSplitScreen?: () => void;
  isFullHdCanvas?: boolean;
  programWidth?: number;
  programHeight?: number;
}

export function MonitorStage({
  previewCanvasRef,
  onPreviewPointerDown,
  onPreviewPointerMove,
  onPreviewPointerUp,
  onPreviewPointerCancel,
  programCanvasRef,
  portraitCanvasRef,
  previewCamera,
  programCamera,
  transitionType,
  onChangeTransitionType,
  transitionDurationMs,
  onChangeTransitionDuration,
  isTransitioning,
  isFtbActive,
  onCut,
  onAuto,
  onToggleFtb,
  showSafeGuides,
  onToggleSafeGuides,
  ambientMotion,
  onToggleAmbientMotion,
  portraitFitMode,
  onChangePortraitFitMode,
  onOpenCleanFeed,
  audioEnabled,
  audioMuted,
  audioLevelLeft,
  audioLevelRight,
  onToggleAudioEnable,
  onToggleAudioMute,
  recordingMode,
  recordingFormat = 'webm',
  onChangeRecordingMode,
  recordingStatus,
  recordingSeconds,
  onQuickRecordToggle,
  isLive,
  liveSeconds,
  activeOverlaySummary,
  overlayAssignments,
  activeOverlaySlots,
  onToggleOverlay,
  stageRef,
  splitActive,
  splitPreviewActive,
  onOpenSplitScreen,
  isFullHdCanvas = true,
  programWidth,
  programHeight,
}: MonitorStageProps) {
  const pgmWidth = programWidth ?? (isFullHdCanvas ? 1920 : 1280);
  const pgmHeight = programHeight ?? (isFullHdCanvas ? 1080 : 720);
  const portraitWidth = pgmHeight;
  const portraitHeight = pgmWidth;
  const previewWidth = Math.min(960, pgmWidth);
  const previewHeight = Math.min(540, pgmHeight);
  const leftPct = Math.round(Math.min(100, audioLevelLeft * 100));
  const rightPct = Math.round(Math.min(100, audioLevelRight * 100));

  const getMeterColor = (pct: number) => {
    if (pct > 86) return 'bg-red-500';
    if (pct > 65) return 'bg-blue-400';
    return 'bg-emerald-500';
  };

  const monitorGuides = showSafeGuides && <MonitorGuides />;

  return (
    <section
      ref={stageRef}
      aria-label="Three-Column Preview, Program, and Portrait Monitors"
      className="space-y-2.5"
    >
      {/* 3-Column Monitor Row: PVW (16:9) | PGM (16:9) | Portrait 9:16 (TikTok & Vertical Rec) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_220px] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_240px] gap-3 items-stretch">
        {/* Column 1: Preview Monitor (PVW) */}
        <div className="flex flex-col min-w-0">
          <div className="relative aspect-video w-full bg-[#050608] rounded-md overflow-hidden border border-emerald-600/80 flex-1">
            <canvas
              ref={previewCanvasRef}
              width={previewWidth}
              height={previewHeight}
              onPointerDown={onPreviewPointerDown}
              onPointerMove={onPreviewPointerMove}
              onPointerUp={onPreviewPointerUp}
              onPointerCancel={onPreviewPointerCancel}
              style={{ touchAction: 'none' }}
              className="w-full h-full block object-contain cursor-move"
            />
            {monitorGuides}
            <div className="absolute top-2 right-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleSafeGuides}
                title="Toggle safe margins and centered 9:16 portrait guide"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  showSafeGuides
                    ? 'bg-blue-600 text-white'
                    : 'bg-black/65 text-slate-200 hover:bg-black/85'
                }`}
              >
                <Grid3X3 className="w-3 h-3" />
                <span>Guides</span>
              </button>
            </div>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-mono font-semibold text-emerald-400">PVW</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-200 font-medium truncate">
                {splitPreviewActive ? 'Split Screen' : (previewCamera?.label ?? 'No source')}
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleAmbientMotion}
              className={`font-medium transition-colors whitespace-nowrap ${
                ambientMotion ? 'text-blue-400 hover:text-blue-300' : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              {ambientMotion ? 'Drift on' : 'Static'}
            </button>
          </div>
        </div>

        {/* Column 2: Program Monitor (PGM 16:9) */}
        <div className="flex flex-col min-w-0">
          <div className="relative aspect-video w-full bg-[#050608] rounded-md overflow-hidden border border-red-600/90 flex-1">
            <canvas
              ref={programCanvasRef}
              width={pgmWidth}
              height={pgmHeight}
              className="w-full h-full block object-contain"
            />
            {monitorGuides}
            <div className="absolute top-2 right-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenCleanFeed}
                title="Open fullscreen clean feed for projector or second display"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-black/65 hover:bg-black/85 text-slate-100 text-[11px] font-medium transition-colors whitespace-nowrap"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Clean Feed</span>
              </button>
            </div>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-mono font-semibold text-red-400">PGM 16:9</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-100 font-medium truncate">
                {splitActive ? 'Split Screen' : (programCamera?.label ?? 'No source')}
              </span>
              {activeOverlaySummary && (
                <>
                  <span className="text-slate-600 shrink-0" aria-hidden="true">·</span>
                  <span className="text-blue-400 truncate">{activeOverlaySummary}</span>
                </>
              )}
            </div>
            <div className="font-mono tabular-nums text-[10px] shrink-0 text-slate-500">
              {isLive
                ? `LIVE ${formatTimecode(liveSeconds)}`
                : recordingStatus === 'saving'
                ? 'SAVING...'
                : recordingStatus !== 'idle'
                ? `${recordingStatus === 'paused' ? 'PAUSED' : 'REC'} ${formatTimecode(recordingSeconds)}`
                : `${pgmWidth}×${pgmHeight}`}
            </div>
          </div>
        </div>

        {/* Column 3: Portrait 9:16 Monitor (TikTok & Vertical Recording) */}
        <div className="flex flex-col min-w-0">
          <div className="relative w-full min-h-[300px] lg:min-h-0 lg:flex-1 bg-[#050608] rounded-md overflow-hidden border border-blue-500/75 flex items-center justify-center">
            <canvas
              ref={portraitCanvasRef}
              width={portraitWidth}
              height={portraitHeight}
              className="h-[320px] lg:h-full lg:w-auto lg:max-w-full lg:absolute lg:inset-0 lg:m-auto aspect-[9/16] block object-contain"
            />
          </div>
          <div className="mt-1 flex items-center justify-between gap-1.5 text-[11px]">
            <span className="font-mono font-semibold text-blue-400 whitespace-nowrap">
              9:16 TikTok
            </span>
            <select
              aria-label="Portrait 9:16 crop mode"
              value={portraitFitMode}
              onChange={(e) => onChangePortraitFitMode(e.target.value as PortraitFitMode)}
              className="bg-[#0F131A] border border-white/10 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-200"
            >
              <option value="cover">Fill 9:16</option>
              <option value="blur-fit">Blur Fit</option>
              <option value="contain">Letterbox</option>
            </select>
          </div>
        </div>
      </div>

      {/* Sleek Single-Row Transition, Audio & Recording Transport Bar */}
      <div className="bg-[#131720] border border-white/[0.08] rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Switcher transitions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onCut}
            className="h-8 px-4 rounded bg-slate-100 hover:bg-white text-slate-950 text-[12px] font-semibold tracking-wider transition-colors"
          >
            CUT
          </button>
          <button
            type="button"
            onClick={onAuto}
            disabled={isTransitioning}
            className={`h-8 px-4 rounded text-[12px] font-semibold tracking-wider transition-colors ${
              isTransitioning
                ? 'bg-blue-700 text-white'
                : 'bg-blue-600 hover:bg-blue-500 text-white'
            }`}
          >
            {isTransitioning ? 'MIXING...' : 'AUTO'}
          </button>

          <select
            aria-label="Transition effect"
            value={transitionType}
            onChange={(e) => onChangeTransitionType(e.target.value as TransitionType)}
            className="h-8 bg-[#0B0E14] border border-white/10 rounded px-2.5 text-[11px] font-medium text-slate-200"
          >
            {(['Basic', 'Slide & Push', 'Wipes', 'Special'] as const).map((group) => (
              <optgroup key={group} label={group}>
                {TRANSITION_OPTIONS.filter((opt) => opt.group === group).map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <select
            aria-label="Transition duration"
            value={transitionDurationMs}
            onChange={(e) => onChangeTransitionDuration(Number(e.target.value))}
            className="h-8 bg-[#0B0E14] border border-white/10 rounded px-2 text-[11px] font-mono tabular-nums text-slate-200"
          >
            <option value={300}>0.3s</option>
            <option value={600}>0.6s</option>
            <option value={1000}>1.0s</option>
            <option value={1500}>1.5s</option>
          </select>

          <button
            type="button"
            onClick={onToggleFtb}
            className={`h-8 px-3 rounded text-[11px] font-semibold tracking-wide transition-colors ${
              isFtbActive
                ? 'bg-red-600 text-white'
                : 'bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 border border-white/[0.08]'
            }`}
          >
            {isFtbActive ? 'FTB ON' : 'FTB'}
          </button>

          {onOpenSplitScreen && (
            <button
              type="button"
              onClick={onOpenSplitScreen}
              title="Open Split Screen multi-feed composer"
              className={`h-8 px-2.5 rounded inline-flex items-center gap-1.5 text-[11px] font-semibold transition-colors ${
                splitActive
                  ? 'bg-red-600 text-white'
                  : splitPreviewActive
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 border border-white/[0.08]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Split</span>
            </button>
          )}
          <div
            role="group"
            aria-label="Numbered overlay triggers"
            className="grid grid-cols-3 grid-rows-2 gap-0.5"
          >
            {Array.from({ length: 6 }, (_, slot) => {
              const assignment = overlayAssignments[slot] ?? null;
              const active = activeOverlaySlots[slot] ?? false;
              const assignedLabel = assignment
                ? assignment.kind === 'image'
                  ? 'Graphic overlay'
                  : 'Lower-third overlay'
                : 'Unassigned overlay';
              return (
                <button
                  key={slot}
                  type="button"
                  aria-label={`Toggle overlay ${slot + 1}`}
                  aria-pressed={active}
                  disabled={!assignment && !active}
                  onClick={() => onToggleOverlay(slot)}
                  title={`${assignedLabel} ${slot + 1}`}
                  className={`h-5 w-6 rounded border text-[9px] font-mono font-bold disabled:opacity-35 ${
                    active
                      ? 'border-red-500 bg-red-600 text-white'
                      : assignment
                      ? 'border-blue-500/40 bg-blue-500/10 text-blue-300 hover:bg-blue-500/25'
                      : 'border-white/[0.06] bg-white/[0.03] text-slate-600'
                  }`}
                >
                  {slot + 1}
                </button>
              );
            })}
          </div>
        </div>

        {/* Center: Live Audio Meter */}
        <div className="flex items-center gap-2 min-w-[160px]">
          <button
            type="button"
            onClick={audioEnabled ? onToggleAudioMute : onToggleAudioEnable}
            title={
              !audioEnabled
                ? 'Enable microphone'
                : audioMuted
                ? 'Unmute microphone'
                : 'Mute microphone'
            }
            className={`p-1.5 rounded transition-colors ${
              !audioEnabled
                ? 'text-slate-400 hover:text-slate-200 bg-white/[0.04]'
                : audioMuted
                ? 'text-red-400 bg-red-500/15'
                : 'text-emerald-400 bg-emerald-500/15'
            }`}
          >
            {!audioEnabled || audioMuted ? (
              <MicOff className="w-3.5 h-3.5" />
            ) : (
              <Mic className="w-3.5 h-3.5" />
            )}
          </button>
          <div className="w-24 space-y-1">
            <div className="h-1.5 bg-[#090B0F] rounded-sm overflow-hidden">
              <div
                className={`h-full transition-[width] duration-75 ${getMeterColor(leftPct)}`}
                style={{ width: `${leftPct}%` }}
              />
            </div>
            <div className="h-1.5 bg-[#090B0F] rounded-sm overflow-hidden">
              <div
                className={`h-full transition-[width] duration-75 ${getMeterColor(rightPct)}`}
                style={{ width: `${rightPct}%` }}
              />
            </div>
          </div>
          <span className="text-[10px] font-mono tabular-nums text-slate-400 w-10">
            {!audioEnabled ? 'Off' : audioMuted ? 'Mute' : `${Math.max(leftPct, rightPct)}%`}
          </span>
        </div>

        {/* Right: Single / Dual Recording Mode + Record Button */}
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center bg-[#0B0E14] border border-white/[0.08] rounded p-0.5">
            {(
              [
                { id: 'single-landscape', label: '16:9' },
                { id: 'single-portrait', label: '9:16' },
                { id: 'dual', label: 'Dual' },
              ] as Array<{ id: RecordingMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={recordingStatus !== 'idle'}
                onClick={() => onChangeRecordingMode(opt.id)}
                title={
                  opt.id === 'dual'
                    ? 'Record both 16:9 landscape and 9:16 portrait simultaneously'
                    : opt.id === 'single-portrait'
                    ? 'Record 9:16 portrait only'
                    : 'Record 16:9 landscape only'
                }
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors disabled:opacity-50 whitespace-nowrap ${
                  recordingMode === opt.id
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={recordingStatus === 'saving'}
            onClick={onQuickRecordToggle}
            className={`h-8 px-3.5 rounded inline-flex items-center gap-1.5 text-[12px] font-semibold transition-colors whitespace-nowrap disabled:opacity-70 ${
              recordingStatus === 'saving'
                ? 'bg-blue-600 text-white'
                : recordingStatus !== 'idle'
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-white/[0.08] hover:bg-white/[0.15] text-slate-100'
            }`}
          >
            {recordingStatus === 'saving' ? (
              <span>Saving...</span>
            ) : recordingStatus !== 'idle' ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                <span className="font-mono tabular-nums">
                  {formatTimecode(recordingSeconds)}
                </span>
              </>
            ) : (
              <>
                <Video className="w-3.5 h-3.5" />
                <span>
                  {recordingMode === 'dual'
                    ? `Rec Dual · ${recordingFormat.toUpperCase()}`
                    : recordingMode === 'single-portrait'
                    ? `Rec 9:16 · ${recordingFormat.toUpperCase()}`
                    : `Rec · ${recordingFormat.toUpperCase()}`}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}

function MonitorGuides() {
  const portraitWidth = (720 * 9) / 16;
  const portraitX = (1280 - portraitWidth) / 2;
  const portraitSafeInsetX = portraitWidth * 0.05;

  return (
    <svg
      viewBox="0 0 1280 720"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      <rect
        x="0"
        y="0"
        width={portraitX}
        height="720"
        fill="rgba(0, 0, 0, 0.22)"
      />
      <rect
        x={portraitX + portraitWidth}
        y="0"
        width={portraitX}
        height="720"
        fill="rgba(0, 0, 0, 0.22)"
      />
      <rect
        x="64"
        y="36"
        width="1152"
        height="648"
        fill="none"
        stroke="rgba(203, 213, 225, 0.65)"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      <rect
        x="128"
        y="72"
        width="1024"
        height="576"
        fill="none"
        stroke="rgba(203, 213, 225, 0.45)"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      <rect
        x={portraitX}
        y="0"
        width={portraitWidth}
        height="720"
        fill="none"
        stroke="rgba(203, 213, 225, 0.8)"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
      <rect
        x={portraitX + portraitSafeInsetX}
        y="36"
        width={portraitWidth - portraitSafeInsetX * 2}
        height="648"
        fill="none"
        stroke="rgba(203, 213, 225, 0.5)"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      <g transform={`translate(${640 - 38}, 10)`}>
        <rect width="76" height="22" rx="4" fill="rgba(3, 7, 18, 0.82)" />
        <text
          x="38"
          y="15"
          textAnchor="middle"
          fill="rgba(186, 230, 253, 0.98)"
          fontSize="12"
          fontFamily="sans-serif"
          fontWeight="600"
        >
          9:16 SAFE
        </text>
      </g>
    </svg>
  );
}
