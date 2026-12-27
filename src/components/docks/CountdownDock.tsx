import { Eye, EyeOff, Pause, Play, RotateCcw } from 'lucide-react';
import {
  CameraSource,
  CountdownLayout,
  CountdownState,
} from '../../types/broadcast';
import { formatCountdown } from '../../utils/formatters';

interface CountdownDockProps {
  countdown: CountdownState;
  previewVisible: boolean;
  cameras: CameraSource[];
  onUpdateCountdown: (patch: Partial<CountdownState>) => void;
  onTogglePreview: () => void;
  onSetDuration: (seconds: number) => void;
  onToggleRun: () => void;
  onReset: () => void;
}

const PRESET_DURATIONS = [
  { label: '15:00', seconds: 900 },
  { label: '10:00', seconds: 600 },
  { label: '05:00', seconds: 300 },
  { label: '02:00', seconds: 120 },
  { label: '00:30', seconds: 30 },
];

export function CountdownDock({
  countdown,
  previewVisible,
  cameras,
  onUpdateCountdown,
  onTogglePreview,
  onSetDuration,
  onToggleRun,
  onReset,
}: CountdownDockProps) {
  const mins = Math.floor(countdown.initialSeconds / 60);
  const secs = countdown.initialSeconds % 60;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4">
      {/* Left: Timer readout, transport, presets, heading & subtitle */}
      <div className="grid grid-cols-1 md:grid-cols-[260px_minmax(0,1fr)] gap-4 items-start min-w-0">
        <div
          onClick={onTogglePreview}
          onDoubleClick={() => onUpdateCountdown({ visible: !countdown.visible })}
          title="Click: Preview on PVW · Double-click: Toggle On Air"
          className={`bg-[#0B0E14] border rounded-md p-3 flex flex-col gap-2 cursor-pointer transition-colors ${
            countdown.visible
              ? 'border-red-500/80'
              : previewVisible
              ? 'border-emerald-500/80'
              : 'border-white/[0.08] hover:border-blue-500/50'
          }`}
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400 font-medium">Service Timer</span>
            <span
              className={`font-mono font-semibold ${
                countdown.visible
                  ? 'text-red-400'
                  : previewVisible
                  ? 'text-emerald-400'
                  : 'text-slate-500'
              }`}
            >
              {countdown.visible ? 'ON AIR' : previewVisible ? 'PREVIEW' : 'HIDDEN'}
            </span>
          </div>

          <div className="font-mono tabular-nums text-[34px] leading-none font-semibold text-slate-100 text-center py-0.5">
            {formatCountdown(countdown.remainingSeconds)}
          </div>

          <div
            className="grid grid-cols-2 gap-1.5"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onToggleRun}
              className={`h-8 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors ${
                countdown.running
                  ? 'bg-slate-700 hover:bg-slate-600 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              {countdown.running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{countdown.running ? 'Pause' : 'Start'}</span>
            </button>

            <button
              type="button"
              onClick={onReset}
              className="h-8 rounded bg-white/[0.06] hover:bg-white/[0.12] inline-flex items-center justify-center gap-1.5 text-[12px] font-medium text-slate-200"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 min-w-0">
          <div className="flex flex-col gap-2">
            <label className="text-[11px] text-slate-400 font-medium">
              Quick Presets (Click: PVW · Double-click: Air)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_DURATIONS.map((p) => (
                <button
                  key={p.seconds}
                  type="button"
                  onClick={() => {
                    onSetDuration(p.seconds);
                    if (!previewVisible) onTogglePreview();
                  }}
                  onDoubleClick={() => {
                    onSetDuration(p.seconds);
                    onUpdateCountdown({ visible: true });
                  }}
                  className={`px-2.5 py-1.5 rounded font-mono tabular-nums text-[12px] border transition-colors ${
                    countdown.initialSeconds === p.seconds
                      ? 'bg-blue-500/20 border-blue-500 text-blue-300'
                      : 'bg-[#0B0E14] border-white/[0.08] text-slate-300 hover:border-blue-500/50'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-0.5">
              <label className="text-[11px] text-slate-400">Custom</label>
              <input
                type="number"
                min={0}
                max={120}
                value={mins}
                onChange={(e) =>
                  onSetDuration(Math.max(0, Number(e.target.value)) * 60 + secs)
                }
                className="w-16 h-8 px-2 rounded bg-[#0B0E14] border border-white/10 font-mono tabular-nums text-[12px] text-slate-100"
              />
              <span className="text-[11px] text-slate-500">min</span>
              <input
                type="number"
                min={0}
                max={59}
                value={secs}
                onChange={(e) =>
                  onSetDuration(mins * 60 + Math.min(59, Math.max(0, Number(e.target.value))))
                }
                className="w-16 h-8 px-2 rounded bg-[#0B0E14] border border-white/10 font-mono tabular-nums text-[12px] text-slate-100"
              />
              <span className="text-[11px] text-slate-500">sec</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-slate-400 font-medium">Heading</label>
              <input
                type="text"
                value={countdown.title}
                onChange={(e) => onUpdateCountdown({ title: e.target.value })}
                placeholder="Sunday Worship Begins In"
                className="h-8 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100 placeholder:text-slate-500"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-slate-400 font-medium">Subtitle</label>
              <input
                type="text"
                value={countdown.subtitle}
                onChange={(e) => onUpdateCountdown({ subtitle: e.target.value })}
                placeholder="Welcome! Grab a seat and say hello in the chat."
                className="h-8 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100 placeholder:text-slate-500"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Right-hand Live Control column matching Lower Thirds */}
      <div className="flex flex-col gap-2.5 lg:border-l lg:border-white/[0.08] lg:pl-4 h-full">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold text-slate-200">
            Live Control
          </span>
          <span
            className={`font-mono text-[11px] font-semibold ${
              countdown.visible
                ? 'text-red-400'
                : previewVisible
                ? 'text-emerald-400'
                : 'text-slate-500'
            }`}
          >
            {countdown.visible ? 'ON AIR' : previewVisible ? 'PREVIEW' : 'READY'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5 bg-[#0B0E14] border border-white/[0.08] rounded p-0.5">
          {(['fullscreen', 'corner'] as CountdownLayout[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onUpdateCountdown({ layout: mode })}
              className={`h-7 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                countdown.layout === mode
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {mode === 'fullscreen' ? 'Full Screen' : 'Corner Overlay'}
            </button>
          ))}
        </div>

        <select
          aria-label="Auto switch when countdown reaches zero"
          value={countdown.autoSwitchCameraId ?? ''}
          onChange={(e) =>
            onUpdateCountdown({
              autoSwitchCameraId: e.target.value || null,
            })
          }
          className="h-8 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-200"
        >
          <option value="">At 00:00: Just hide countdown</option>
          {cameras.map((cam) => (
            <option key={cam.id} value={cam.id}>
              At 00:00: Cut to {cam.label}
            </option>
          ))}
        </select>

        <div className="grid grid-cols-2 gap-2 mt-auto pt-1">
          <button
            type="button"
            onClick={onTogglePreview}
            className={`h-9 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors ${
              previewVisible
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-white/[0.08] hover:bg-white/[0.15] text-slate-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{previewVisible ? 'Hide PVW' : 'Preview'}</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateCountdown({ visible: !countdown.visible })}
            className={`h-9 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors ${
              countdown.visible
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-blue-600 hover:bg-blue-500 text-white'
            }`}
          >
            {countdown.visible ? (
              <>
                <EyeOff className="w-3.5 h-3.5" />
                <span>Off Air</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span>On Air</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
