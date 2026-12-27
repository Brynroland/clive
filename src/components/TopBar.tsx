import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Layers,
  LayoutGrid,
  MonitorPlay,
  Radio,
  Tv,
} from 'lucide-react';
import { WorkspaceView } from '../types/broadcast';
import { formatTimecode } from '../utils/formatters';
import { StreamingWorkspaceModal } from './streaming/StreamingWorkspaceModal';
import { GraphicsStudioModal } from './graphics/GraphicsStudioModal';
import { AutomationStudioModal } from './scenes/AutomationStudioModal';

interface TopBarProps {
  activeView: WorkspaceView;
  onChangeView: (view: WorkspaceView) => void;
  streamState: 'idle' | 'connecting' | 'live' | 'stopping' | 'error';
  liveSeconds: number;
  onToggleLive: () => void;
}

type OutputKey = 'pgm' | 'projector' | 'overlays' | 'clean';

const OUTPUT_LINKS: Array<{
  key: OutputKey;
  label: string;
  desc: string;
  icon: typeof MonitorPlay;
}> = [
  {
    key: 'pgm',
    label: 'PGM Out (Overlay, FHD)',
    desc: 'Low-latency 1920×1080 feed · OBS Browser Source',
    icon: Tv,
  },
  {
    key: 'projector',
    label: 'Projector (PGM + Overlays)',
    desc: 'Full output for projector or 2nd screen',
    icon: MonitorPlay,
  },
  {
    key: 'overlays',
    label: 'Overlays Only (Transparent)',
    desc: 'Transparent lyrics, Bible & lower thirds for OBS',
    icon: Layers,
  },
  {
    key: 'clean',
    label: 'Clean Feed (No Overlays)',
    desc: 'Program video only for playout / record',
    icon: Tv,
  },
];

export function TopBar({
  activeView,
  onChangeView,
  streamState,
  liveSeconds,
  onToggleLive,
}: TopBarProps) {
  const isLive = streamState === 'live';
  const isConnecting = streamState === 'connecting';
  const isStopping = streamState === 'stopping';

  const [menuOpen, setMenuOpen] = useState(false);
  const [streamModalOpen, setStreamModalOpen] = useState(false);
  const [graphicsModalOpen, setGraphicsModalOpen] = useState(false);
  const [scenesModalOpen, setScenesModalOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<OutputKey | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const isDesktop = typeof window !== 'undefined' && Boolean(window.bryneticDesktop?.isDesktop);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [menuOpen]);

  const buildOutputUrl = (key: OutputKey) => {
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?output=${key}`;
  };

  const handleCopy = async (key: OutputKey) => {
    const url = buildOutputUrl(key);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {}
      ta.remove();
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <header className="h-[52px] shrink-0 bg-[#0F131A] border-b border-white/[0.08] px-4 lg:px-6 flex items-center justify-between gap-4 relative z-30">
      {/* Brand wordmark (and return button when expanded into a full view) */}
      <div className="flex items-center gap-4 min-w-0">
        <button
          type="button"
          onClick={() => onChangeView('switcher')}
          className="font-display text-[17px] font-semibold tracking-tight text-slate-100 hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          Brynetic Church Live
        </button>

        {activeView !== 'switcher' && (
          <button
            type="button"
            onClick={() => onChangeView('switcher')}
            className="h-7 px-2.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Switcher</span>
          </button>
        )}
      </div>

      {/* Output Link Copy dropdown + Graphics & Stream Engine triggers + Primary Go Live button */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setScenesModalOpen(true)}
          className="h-8 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-slate-200 text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          title="Open Scenes, Automation & Macros Studio"
        >
          <LayoutGrid className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="hidden md:inline">Scenes</span>
        </button>

        <button
          type="button"
          onClick={() => setGraphicsModalOpen(true)}
          className="h-8 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-slate-200 text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          title="Open Graphics, Overlays & Chroma Key Studio"
        >
          <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="hidden md:inline">Graphics</span>
        </button>

        <button
          type="button"
          onClick={() => setStreamModalOpen(true)}
          className="h-8 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-slate-200 text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          title="Open Streaming Engine & Destinations"
        >
          <Activity
            className={`w-3.5 h-3.5 shrink-0 ${
              isLive ? 'text-red-400' : isConnecting ? 'text-amber-400' : 'text-emerald-400'
            }`}
          />
          <span className="hidden md:inline">Stream Engine</span>
        </button>

        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="h-8 px-3 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-slate-200 text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            title="Copy Projector / Playout Output Overlay Links"
          >
            <MonitorPlay className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span className="hidden sm:inline">Output Link</span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1.5 w-[310px] rounded-lg bg-[#131720] border border-white/[0.12] shadow-2xl p-2 space-y-1 z-50">
              <div className="px-2 py-1 text-[10.5px] font-mono uppercase tracking-wider text-slate-400">
                OBS Browser Source &amp; Playout Links
              </div>
              {OUTPUT_LINKS.map((item) => {
                const Icon = item.icon;
                const isCopied = copiedKey === item.key;
                const url = buildOutputUrl(item.key);
                return (
                  <div
                    key={item.key}
                    className="rounded-md bg-[#0B0E14] border border-white/[0.07] p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-semibold text-slate-100 truncate">
                            {item.label}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {item.desc}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isDesktop && (
                          <button
                            type="button"
                            onClick={() => {
                              void window.bryneticDesktop?.openOutputWindow(item.key);
                              setMenuOpen(false);
                            }}
                            title="Open in dedicated desktop window"
                            className="h-7 px-2 rounded bg-white/[0.08] hover:bg-white/[0.16] text-slate-100 text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition-colors"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Open</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopy(item.key)}
                          className={`h-7 px-2.5 rounded text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 transition-colors ${
                            isCopied
                              ? 'bg-emerald-600 text-white'
                              : 'bg-blue-600 hover:bg-blue-500 text-white'
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="text-[9.5px] font-mono text-slate-400 bg-black/30 rounded px-1.5 py-1 truncate select-all">
                      {url}
                    </div>
                  </div>
                );
              })}
              <div className="px-2 py-1.5 text-[10px] leading-relaxed text-slate-400">
                In OBS, add a Browser Source, paste the PGM link, and set it to 1920 × 1080. Keep OBS on the same PC as this app for the lowest latency.
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleLive}
          disabled={isStopping}
          className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-md text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
            isLive
              ? 'bg-red-600 hover:bg-red-500 text-white'
              : isConnecting
              ? 'bg-blue-600 hover:bg-blue-500 text-white'
              : 'bg-slate-100 hover:bg-white text-slate-950'
          }`}
        >
          <Radio className="w-3.5 h-3.5 shrink-0" />
          <span>
            {isLive
              ? `End Stream · ${formatTimecode(liveSeconds)}`
              : isConnecting
              ? 'Connecting...'
              : isStopping
              ? 'Stopping...'
              : 'Go Live'}
          </span>
        </button>
      </div>

      <StreamingWorkspaceModal open={streamModalOpen} onClose={() => setStreamModalOpen(false)} />
      <GraphicsStudioModal open={graphicsModalOpen} onClose={() => setGraphicsModalOpen(false)} />
      <AutomationStudioModal open={scenesModalOpen} onClose={() => setScenesModalOpen(false)} />
    </header>
  );
}
