import { ReactNode, useEffect, useRef } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Clock,
  Image,
  Layers,
  LayoutGrid,
  Maximize2,
  Mic,
  Music,
  Radio,
  RadioTower,
} from 'lucide-react';
import { DockTab } from '../types/broadcast';

interface BottomDockDrawerProps {
  activeDock: DockTab;
  isOpen: boolean;
  onSelectTab: (tab: DockTab) => void;
  onToggleOpen: () => void;
  onDismiss: () => void;
  onExpandFullView?: () => void;
  maxPanelHeight?: number | null;
  activeStates: {
    lyrics: { air: boolean; pvw: boolean };
    bible: { air: boolean; pvw: boolean };
    lowerThirds: { air: boolean; pvw: boolean };
    countdown: { air: boolean; pvw: boolean };
    splitScreen: { air: boolean; pvw: boolean };
    audio: { air: boolean; pvw: boolean };
    recording: { air: boolean; pvw: boolean };
    graphics: { air: boolean; pvw: boolean };
    stream: { air: boolean; pvw: boolean };
    output: { air: boolean; pvw: boolean };
  };
  children: ReactNode;
}

interface TabDef {
  id: DockTab;
  label: string;
  icon: typeof Music;
  stateKey: keyof BottomDockDrawerProps['activeStates'];
}

const LIVE_TABS: TabDef[] = [
  { id: 'lyrics', label: 'Lyrics', icon: Music, stateKey: 'lyrics' },
  { id: 'bible', label: 'Bible', icon: BookOpen, stateKey: 'bible' },
  { id: 'lower-thirds', label: 'Lower Thirds', icon: Layers, stateKey: 'lowerThirds' },
  { id: 'countdown', label: 'Countdown', icon: Clock, stateKey: 'countdown' },
  { id: 'split-screen', label: 'Split Screen', icon: LayoutGrid, stateKey: 'splitScreen' },
  { id: 'audio', label: 'Audio', icon: Mic, stateKey: 'audio' },
  { id: 'recording', label: 'Recording', icon: CircleDot, stateKey: 'recording' },
];

const STUDIO_TABS: TabDef[] = [
  { id: 'graphics', label: 'Graphics & Media', icon: Image, stateKey: 'graphics' },
  { id: 'stream', label: 'Stream Setup', icon: Radio, stateKey: 'stream' },
  { id: 'output', label: 'PGM Output', icon: RadioTower, stateKey: 'output' },
];

const STUDIO_TAB_IDS = new Set<DockTab>(['graphics', 'stream', 'output']);

export function BottomDockDrawer({
  activeDock,
  isOpen,
  onSelectTab,
  onToggleOpen,
  onDismiss,
  onExpandFullView,
  maxPanelHeight,
  activeStates,
  children,
}: BottomDockDrawerProps) {
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const isStudioTab = STUDIO_TAB_IDS.has(activeDock);
  const activeTabMeta = [...LIVE_TABS, ...STUDIO_TABS].find((t) => t.id === activeDock);
  const studioHeaderOffset = isStudioTab && onExpandFullView ? 32 : 0;
  const computedMaxHeight =
    typeof maxPanelHeight === 'number' && maxPanelHeight > 0
      ? Math.max(140, Math.round(maxPanelHeight - studioHeaderOffset))
      : undefined;

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !drawerRef.current?.contains(event.target)) {
        onDismiss();
      }
    };
    document.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [isOpen, onDismiss]);

  const renderTabButton = (tab: TabDef) => {
    const Icon = tab.icon;
    const isSelected = activeDock === tab.id && isOpen;
    const st = activeStates[tab.stateKey];

    return (
      <button
        key={tab.id}
        type="button"
        onClick={() => onSelectTab(tab.id)}
        aria-expanded={isSelected}
        className={`relative h-full px-2.5 lg:px-3 inline-flex items-center gap-1.5 text-[12.5px] font-medium transition-colors duration-200 ease-in-out whitespace-nowrap shrink-0 ${
          isSelected
            ? 'text-blue-400 bg-blue-500/[0.08]'
            : 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
        }`}
      >
        <Icon
          className={`w-4 h-4 shrink-0 transition-colors duration-200 ${
            st.air
              ? 'text-red-400'
              : st.pvw
              ? 'text-emerald-400'
              : isSelected
              ? 'text-blue-400'
              : 'text-slate-400'
          }`}
        />
        <span>{tab.label}</span>
        {st.air ? (
          <span className="text-[10px] font-mono font-semibold text-red-400">
            AIR
          </span>
        ) : st.pvw ? (
          <span className="text-[10px] font-mono font-semibold text-emerald-400">
            PVW
          </span>
        ) : null}

        <span
          aria-hidden="true"
          className={`absolute top-0 left-2 right-2 h-[2px] bg-blue-500 transition-[opacity,transform] duration-250 ease-in-out origin-center ${
            isSelected ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'
          }`}
        />
      </button>
    );
  };

  return (
    <div ref={drawerRef} className="fixed inset-x-0 bottom-0 z-40 flex flex-col pointer-events-none">
      {/* Smooth ease-in-out pull-up expandable drawer panel using grid-row height interpolation */}
      <div
        aria-hidden={!isOpen}
        className={`grid transition-[grid-template-rows,opacity,transform] duration-350 ease-in-out ${
          isOpen
            ? 'grid-rows-[1fr] opacity-100 translate-y-0 pointer-events-auto'
            : 'grid-rows-[0fr] opacity-0 translate-y-3 pointer-events-none'
        }`}
      >
        <div className="overflow-hidden min-h-0">
          <div className="bg-[#11151E] border-t border-white/[0.12] shadow-[0_-8px_16px_rgba(0,0,0,0.35)]">
            {isStudioTab && onExpandFullView && (
              <div className="max-w-[1560px] mx-auto w-full h-8 px-3 lg:px-5 flex items-center justify-between border-b border-white/[0.06]">
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  {activeTabMeta?.label}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onExpandFullView}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Full View</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleOpen}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Close</span>
                  </button>
                </div>
              </div>
            )}

            <div
              style={computedMaxHeight ? { maxHeight: `${computedMaxHeight}px` } : undefined}
              className={`max-w-[1560px] mx-auto w-full overflow-y-auto studio-scroll transition-[max-height] duration-350 ease-in-out ${
                computedMaxHeight
                  ? 'px-3 lg:px-5 py-2.5'
                  : 'max-h-[280px] px-3 lg:px-5 py-2.5'
              }`}
            >
              <div key={activeDock} className="dock-panel-reveal">
                {children}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Stuck-to-bottom footer menu bar */}
      <footer
        aria-label="Live Overlays, Media, Stream, and PGM Output Footer Menu"
        className="pointer-events-auto h-[46px] bg-[#0D1119] border-t border-white/[0.1] px-3 lg:px-6"
      >
        <div className="max-w-[1560px] mx-auto w-full h-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-0.5 lg:gap-1 overflow-x-auto studio-scroll h-full">
            {LIVE_TABS.map(renderTabButton)}
            <span
              aria-hidden="true"
              className="mx-1.5 h-5 w-px bg-white/[0.1] shrink-0"
            />
            {STUDIO_TABS.map(renderTabButton)}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleOpen}
              title={isOpen ? 'Collapse panel' : 'Expand panel'}
              className="h-7 px-2.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              {isOpen ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Hide</span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Open</span>
                </>
              )}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
