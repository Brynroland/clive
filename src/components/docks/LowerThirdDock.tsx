import { Eye, EyeOff, Plus } from 'lucide-react';
import {
  ActiveLowerThirdOverlay,
  LowerThirdPosition,
  LowerThirdPreset,
  LowerThirdStyle,
  OverlayButtonAssignment,
} from '../../types/broadcast';

interface LowerThirdDockProps {
  presets: LowerThirdPreset[];
  activeOverlay: ActiveLowerThirdOverlay;
  previewOverlay: ActiveLowerThirdOverlay;
  onUpdateDraft: (patch: Partial<ActiveLowerThirdOverlay>) => void;
  onPreviewPreset: (preset: LowerThirdPreset) => void;
  onSendPreset: (preset: LowerThirdPreset) => void;
  overlayAssignments: Array<OverlayButtonAssignment | null>;
  onAssignSlot: (slot: number, preset: LowerThirdPreset) => void;
  onTogglePreview: () => void;
  onToggleVisible: () => void;
  onSaveAsPreset: () => void;
}

export function LowerThirdDock({
  presets,
  activeOverlay,
  previewOverlay,
  onUpdateDraft,
  onPreviewPreset,
  onSendPreset,
  overlayAssignments,
  onAssignSlot,
  onTogglePreview,
  onToggleVisible,
  onSaveAsPreset,
}: LowerThirdDockProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4">
      {/* Saved presets grid */}
      <div className="flex flex-col gap-2.5 min-w-0">
        <div className="flex items-center justify-between text-[12px]">
          <span className="font-semibold text-slate-200">Saved Lower Thirds</span>
          <span className="text-slate-500">Click: Preview · Double-click: On Air · Numbers: Assign/Clear</span>
        </div>

        <div className="flex items-stretch gap-2.5 overflow-x-auto studio-scroll pb-1">
          {presets.map((preset) => {
            const isAir =
              activeOverlay.visible &&
              activeOverlay.title === preset.title &&
              activeOverlay.subtitle === preset.subtitle;
            const isPvw =
              previewOverlay.visible &&
              previewOverlay.title === preset.title &&
              previewOverlay.subtitle === preset.subtitle;
            return (
              <div
                key={preset.id}
                className={`w-[200px] shrink-0 p-2 rounded border transition-colors ${
                  isAir
                    ? 'bg-red-500/15 border-red-500'
                    : isPvw
                    ? 'bg-emerald-500/15 border-emerald-500'
                    : 'bg-[#0B0E14] border-white/[0.08] hover:border-blue-500/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPreviewPreset(preset)}
                  onDoubleClick={() => onSendPreset(preset)}
                  title="Click: Preview · Double-click: On Air"
                  className="w-full p-1 text-left"
                >
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span
                      className={`font-medium truncate ${
                        isAir ? 'text-red-400' : isPvw ? 'text-emerald-400' : 'text-blue-400'
                      }`}
                    >
                      {preset.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 shrink-0">
                      {isAir ? 'AIR' : isPvw ? 'PVW' : preset.style === 'amber' ? 'blue' : preset.style}
                    </span>
                  </div>
                  <div className="text-[13px] font-semibold text-slate-100 truncate">
                    {preset.title}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate mt-0.5">
                    {preset.subtitle}
                  </div>
                </button>
                <div className="mt-1 flex gap-1 border-t border-white/[0.06] pt-1">
                  {Array.from({ length: 6 }, (_, slot) => {
                    const isAssigned =
                      overlayAssignments[slot]?.kind === 'lower-third' &&
                      overlayAssignments[slot]?.id === preset.id;
                    return (
                      <button
                        key={slot}
                        type="button"
                        aria-label={`Assign ${preset.name} to overlay ${slot + 1}`}
                        aria-pressed={isAssigned}
                        onClick={() => onAssignSlot(slot, preset)}
                        className={`h-5 flex-1 rounded text-[9px] font-mono ${
                          isAssigned
                            ? 'bg-blue-600 text-white'
                            : 'bg-white/[0.05] text-slate-500 hover:bg-white/[0.12] hover:text-slate-200'
                        }`}
                      >
                        {slot + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live editor */}
      <div className="flex flex-col gap-2.5 lg:border-l lg:border-white/[0.08] lg:pl-4 h-full">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold text-slate-200">
            Live Editor
          </span>
          <button
            type="button"
            onClick={onSaveAsPreset}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-400 hover:text-blue-300"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Save preset</span>
          </button>
        </div>

        <input
          type="text"
          value={activeOverlay.title}
          onChange={(e) => onUpdateDraft({ title: e.target.value })}
          placeholder="Primary line (Speaker name or headline)"
          className="h-8 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100 placeholder:text-slate-500"
        />
        <input
          type="text"
          value={activeOverlay.subtitle}
          onChange={(e) => onUpdateDraft({ subtitle: e.target.value })}
          placeholder="Secondary line (Role, church, or call to action)"
          className="h-8 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100 placeholder:text-slate-500"
        />

        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label="Lower third theme"
            value={activeOverlay.style === 'amber' ? 'blue' : activeOverlay.style}
            onChange={(e) => onUpdateDraft({ style: e.target.value as LowerThirdStyle })}
            className="h-8 px-2 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-200"
          >
            <option value="blue">Studio Blue Accent</option>
            <option value="slate">Sanctuary Slate</option>
            <option value="minimal">Minimal Underline</option>
          </select>

          <select
            aria-label="Lower third position"
            value={activeOverlay.position}
            onChange={(e) =>
              onUpdateDraft({ position: e.target.value as LowerThirdPosition })
            }
            className="h-8 px-2 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-200"
          >
            <option value="bottom-left">Bottom Left</option>
            <option value="bottom-center">Bottom Center</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2 mt-auto pt-1">
          <button
            type="button"
            onClick={onTogglePreview}
            className={`h-9 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors ${
              previewOverlay.visible
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-white/[0.08] hover:bg-white/[0.15] text-slate-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{previewOverlay.visible ? 'Hide PVW' : 'Preview'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleVisible}
            className={`h-9 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors ${
              activeOverlay.visible
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-blue-600 hover:bg-blue-500 text-white'
            }`}
          >
            {activeOverlay.visible ? (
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
