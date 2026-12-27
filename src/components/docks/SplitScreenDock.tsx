import { ArrowLeftRight, Eye, EyeOff, Tag } from 'lucide-react';
import {
  CameraSource,
  FitMode,
  SplitBorderStyle,
  SplitLayoutId,
  SplitScreenState,
} from '../../types/broadcast';
import { getSplitLayoutDef, SPLIT_LAYOUTS } from '../../utils/splitLayouts';

interface SplitScreenDockProps {
  cameras: CameraSource[];
  splitScreen: SplitScreenState;
  previewVisible: boolean;
  onUpdate: (patch: Partial<SplitScreenState>) => void;
  onSetSlot: (slotIndex: number, cameraId: string) => void;
  onSwapSlots: (idxA: number, idxB: number) => void;
  onTogglePreview: () => void;
  onToggleVisible: () => void;
}

const GAP_OPTIONS = [0, 4, 8, 12];

export function SplitScreenDock({
  cameras,
  splitScreen,
  previewVisible,
  onUpdate,
  onSetSlot,
  onSwapSlots,
  onTogglePreview,
  onToggleVisible,
}: SplitScreenDockProps) {
  const activeLayout = getSplitLayoutDef(splitScreen.layout);

  const handleSelectLayout = (id: SplitLayoutId) => {
    const def = getSplitLayoutDef(id);
    const nextSlots = Array.from({ length: 4 }, (_, i) => {
      const existing = splitScreen.slots[i];
      if (existing && cameras.some((c) => c.id === existing)) return existing;
      return cameras[i % Math.max(1, cameras.length)]?.id ?? '';
    });
    onUpdate({
      layout: def.id,
      slots: nextSlots,
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4">
      {/* Left: News-style Layout Picker + Feed Assignment */}
      <div className="flex flex-col gap-2 min-w-0">
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-semibold text-slate-200">
              News Split Layouts (2–4 Feeds)
            </span>
            <span className="text-[11px] font-mono text-slate-500">
              {activeLayout.label} · {activeLayout.feedCount} feeds
            </span>
          </div>

          <div className="flex items-stretch gap-1.5 overflow-x-auto studio-scroll pb-1">
            {SPLIT_LAYOUTS.map((layout) => {
              const selected = layout.id === splitScreen.layout;
              return (
                <button
                  key={layout.id}
                  type="button"
                  onClick={() => handleSelectLayout(layout.id)}
                  title={`${layout.label} (${layout.feedCount} feeds)`}
                  className={`w-[74px] shrink-0 p-1 rounded border transition-colors flex flex-col gap-0.5 items-center ${
                    selected
                      ? 'bg-blue-500/20 border-blue-500 text-blue-200'
                      : 'bg-[#0B0E14] border-white/[0.08] text-slate-400 hover:border-white/25 hover:text-slate-200'
                  }`}
                >
                  <div className="relative w-full aspect-video bg-[#06080C] rounded-[2px] overflow-hidden">
                    {layout.rects.map((r, i) => (
                      <div
                        key={i}
                        style={{
                          left: `${r.x * 100}%`,
                          top: `${r.y * 100}%`,
                          width: `${r.w * 100}%`,
                          height: `${r.h * 100}%`,
                        }}
                        className={`absolute p-[1px] ${r.inset ? 'z-10' : ''}`}
                      >
                        <div
                          className={`w-full h-full flex items-center justify-center text-[8px] font-mono font-bold rounded-[1px] ${
                            selected
                              ? 'bg-blue-500/45 border border-blue-300/80 text-white'
                              : 'bg-slate-700/70 border border-slate-500/40 text-slate-200'
                          }`}
                        >
                          {i + 1}
                        </div>
                      </div>
                    ))}
                  </div>
                  <span className="text-[10px] font-medium leading-tight whitespace-nowrap truncate w-full text-center">
                    {layout.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Feed Slot Assignment */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-semibold text-slate-200">Feed Inputs</span>
            <button
              type="button"
              onClick={() => onSwapSlots(0, 1)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-400 hover:text-blue-300"
            >
              <ArrowLeftRight className="w-3 h-3" />
              <span>Swap 1 ↔ 2</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
            {Array.from({ length: activeLayout.feedCount }, (_, idx) => {
              const currentId =
                splitScreen.slots[idx] ||
                cameras[idx % Math.max(1, cameras.length)]?.id ||
                '';
              return (
                <div
                  key={idx}
                  className="bg-[#0B0E14] border border-white/[0.08] rounded p-2 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono font-semibold text-blue-400">
                      Feed {idx + 1}
                    </span>
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => onSwapSlots(idx - 1, idx)}
                        title={`Swap Feed ${idx} and Feed ${idx + 1}`}
                        className="text-[10px] text-slate-400 hover:text-slate-100 inline-flex items-center gap-0.5"
                      >
                        <ArrowLeftRight className="w-2.5 h-2.5" />
                        <span>Swap</span>
                      </button>
                    )}
                  </div>
                  <select
                    aria-label={`Split screen feed ${idx + 1}`}
                    value={currentId}
                    onChange={(e) => onSetSlot(idx, e.target.value)}
                    className="h-8 px-2 rounded bg-[#131720] border border-white/10 text-[12px] text-slate-100"
                  >
                    {cameras.map((cam) => (
                      <option key={cam.id} value={cam.id}>
                        {cam.label}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right-hand Live Control column matching all other overlays */}
      <div className="flex flex-col gap-2.5 lg:border-l lg:border-white/[0.08] lg:pl-4 h-full">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold text-slate-200">
            Live Control
          </span>
          <span
            className={`font-mono text-[11px] font-semibold ${
              splitScreen.visible
                ? 'text-red-400'
                : previewVisible
                ? 'text-emerald-400'
                : 'text-slate-500'
            }`}
          >
            {splitScreen.visible ? 'ON AIR' : previewVisible ? 'PREVIEW' : 'READY'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            <span>Border Style</span>
            <select
              aria-label="Split screen border style"
              value={splitScreen.borderStyle}
              onChange={(e) =>
                onUpdate({ borderStyle: e.target.value as SplitBorderStyle })
              }
              className="h-8 px-2 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-200"
            >
              <option value="blue">News Blue</option>
              <option value="dark">Studio Dark</option>
              <option value="white">Crisp White</option>
              <option value="none">Borderless</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            <span>Feed Fit</span>
            <select
              aria-label="Split screen feed fit"
              value={splitScreen.fitMode}
              onChange={(e) => onUpdate({ fitMode: e.target.value as FitMode })}
              className="h-8 px-2 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-200"
            >
              <option value="cover">Fill / Cover</option>
              <option value="contain">Fit Whole</option>
              <option value="fill">Stretch</option>
            </select>
          </label>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 bg-[#0B0E14] border border-white/[0.08] rounded p-0.5">
            {GAP_OPTIONS.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => onUpdate({ gap: g })}
                className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                  splitScreen.gap === g
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {g}px
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onUpdate({ showLabels: !splitScreen.showLabels })}
            className={`h-8 px-2.5 rounded inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
              splitScreen.showLabels
                ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.1]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>{splitScreen.showLabels ? 'Labels On' : 'Labels Off'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 mt-auto pt-1">
          <button
            type="button"
            onClick={onTogglePreview}
            disabled={cameras.length === 0}
            className={`h-9 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors disabled:opacity-40 ${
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
            onClick={onToggleVisible}
            disabled={cameras.length === 0}
            className={`h-9 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors disabled:opacity-40 ${
              splitScreen.visible
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-blue-600 hover:bg-blue-500 text-white'
            }`}
          >
            {splitScreen.visible ? (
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
