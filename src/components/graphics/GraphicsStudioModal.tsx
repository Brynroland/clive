import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Clock,
  Copy,
  Eye,
  Globe,
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Sliders,
  Square,
  Trash2,
  Tv,
  Type,
  X,
} from 'lucide-react';
import type {
  GraphicsEngineSnapshot,
  GraphicsSource,
  LowerThirdItem,
  TransitionKind,
  WipeDirection,
} from '../../../server/engine/graphics/types';

interface GraphicsStudioModalProps {
  open: boolean;
  onClose: () => void;
}

type StudioTab = 'designer' | 'lower-thirds' | 'ticker-scoreboard' | 'keying-browser' | 'transitions';

const TABS: Array<{ id: StudioTab; label: string; icon: typeof Layers }> = [
  { id: 'designer', label: 'Overlay Designer', icon: Layers },
  { id: 'lower-thirds', label: 'Lower Thirds', icon: Type },
  { id: 'ticker-scoreboard', label: 'Ticker & Score', icon: Clock },
  { id: 'keying-browser', label: 'Keying & Browser', icon: Scissors },
  { id: 'transitions', label: 'Transitions', icon: Sliders },
];

const CANVAS_W = 640;
const CANVAS_H = 360;

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function rgbToCbCr(r: number, g: number, b: number) {
  return {
    cb: 128 - 0.168736 * r - 0.331264 * g + 0.5 * b,
    cr: 128 + 0.5 * r - 0.418688 * g - 0.081312 * b,
  };
}

function hexToRgb(hex: string) {
  const clean = hex.replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return { r: 0, g: 255, b: 0 };
}

export function GraphicsStudioModal({ open, onClose }: GraphicsStudioModalProps) {
  const [tab, setTab] = useState<StudioTab>('designer');
  const [snapshot, setSnapshot] = useState<GraphicsEngineSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [designerBus, setDesignerBus] = useState<'preview' | 'program'>('preview');
  const [showGuides, setShowGuides] = useState(true);

  // Add overlay form
  const [newOverlayName, setNewOverlayName] = useState('');
  const [newOverlayText, setNewOverlayText] = useState('LIVE BROADCAST');

  // Lower-third form
  const [ltName, setLtName] = useState('');
  const [ltLine1, setLtLine1] = useState('');
  const [ltLine2, setLtLine2] = useState('');
  const [ltLine3, setLtLine3] = useState('');
  const [ltLines, setLtLines] = useState<2 | 3>(2);
  const [ltAccent, setLtAccent] = useState('#3b82f6');

  // Ticker form
  const [newTickerTag, setNewTickerTag] = useState('NEWS');
  const [newTickerText, setNewTickerText] = useState('');

  // Scoreboard form
  const [sbHomeName, setSbHomeName] = useState('HOME');
  const [sbAwayName, setSbAwayName] = useState('AWAY');
  const [sbPeriod, setSbPeriod] = useState('1ST HALF');

  // Keying preview state
  const [ckEnabled, setCkEnabled] = useState(true);
  const [ckColor, setCkColor] = useState('#00d936');
  const [ckSimilarity, setCkSimilarity] = useState(0.32);
  const [ckSmoothness, setCkSmoothness] = useState(0.12);
  const [ckSpill, setCkSpill] = useState(0.5);
  const [ckFilterStr, setCkFilterStr] = useState('');

  const [lkEnabled, setLkEnabled] = useState(false);
  const [lkThreshold, setLkThreshold] = useState(0.2);
  const [lkSoftness, setLkSoftness] = useState(0.12);
  const [lkInvert, setLkInvert] = useState(false);
  const [lkFilterStr, setLkFilterStr] = useState('');

  // Browser source form
  const [brwName, setBrwName] = useState('');
  const [brwMode, setBrwMode] = useState<'url' | 'local-html'>('url');
  const [brwTarget, setBrwTarget] = useState('https://example.com/overlay');

  // Transition state
  const [trKind, setTrKind] = useState<TransitionKind>('fade');
  const [trDuration, setTrDuration] = useState(450);
  const [trWipeDir, setTrWipeDir] = useState<WipeDirection>('left');

  const designerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const keyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ id: string; offX: number; offY: number } | null>(null);

  const showToast = useCallback((msg: string) => {
    setNotice(msg);
    setError(null);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 2500);
  }, []);

  const loadSnapshot = useCallback(async () => {
    try {
      const snap = await apiJson<GraphicsEngineSnapshot>('/api/engine/graphics/status');
      setSnapshot(snap);
      setSbHomeName(snap.scoreboard.data.homeName);
      setSbAwayName(snap.scoreboard.data.awayName);
      setSbPeriod(snap.scoreboard.data.periodLabel);
      setTrKind(snap.transition.selectedKind);
      setTrDuration(snap.transition.durationMs);
      setTrWipeDir(snap.transition.wipeDirection);
      if (!selectedSourceId && snap.sources.length > 0) {
        setSelectedSourceId(snap.sources[0].id);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Graphics Engine status.');
    }
  }, [selectedSourceId]);

  useEffect(() => {
    if (!open) return;
    void loadSnapshot();
  }, [open, loadSnapshot]);

  // Keyboard shortcuts while Graphics Studio is open (Esc clears active Program lower thirds, Ctrl+Shift+1..3 triggers hotkey slots)
  useEffect(() => {
    if (!open || !snapshot) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void (async () => {
          const data = await apiJson<{ snapshot: GraphicsEngineSnapshot }>('/api/engine/graphics/clear-all', {
            method: 'POST',
            body: JSON.stringify({ bus: 'program' }),
          });
          setSnapshot(data.snapshot);
          showToast('Cleared all Program graphics.');
        })();
      }
      if (e.ctrlKey && e.shiftKey && ['1', '2', '3'].includes(e.key)) {
        const slot = Number(e.key);
        const target = snapshot.lowerThirds.find((l) => l.hotkeySlot === slot);
        if (target) {
          e.preventDefault();
          void apiJson<{ snapshot: GraphicsEngineSnapshot }>(
            `/api/engine/graphics/lower-thirds/${target.id}/trigger`,
            {
              method: 'POST',
              body: JSON.stringify({ bus: 'program', active: !target.programActive }),
            }
          ).then((d) => setSnapshot(d.snapshot));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, snapshot, showToast]);

  // Draw interactive 16:9 Overlay Designer canvas
  useEffect(() => {
    if (!open || tab !== 'designer' || !snapshot) return;
    const canvas = designerCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0a0e16';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle broadcast grid
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= CANVAS_W; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_H);
      ctx.stroke();
    }
    for (let y = 0; y <= CANVAS_H; y += 60) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(CANVAS_W, y);
      ctx.stroke();
    }

    // Safe area & center guides
    if (showGuides) {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(56,189,248,0.35)';
      ctx.strokeRect(CANVAS_W * 0.05, CANVAS_H * 0.05, CANVAS_W * 0.9, CANVAS_H * 0.9);
      ctx.strokeStyle = 'rgba(251,191,36,0.28)';
      ctx.strokeRect(CANVAS_W * 0.1, CANVAS_H * 0.1, CANVAS_W * 0.8, CANVAS_H * 0.8);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.moveTo(CANVAS_W / 2, 0);
      ctx.lineTo(CANVAS_W / 2, CANVAS_H);
      ctx.moveTo(0, CANVAS_H / 2);
      ctx.lineTo(CANVAS_W, CANVAS_H / 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw overlay sources for active designer bus
    const sorted = [...snapshot.sources].sort((a, b) => a.zIndex - b.zIndex);
    for (const src of sorted) {
      const visible = designerBus === 'preview' ? src.previewVisible : src.programVisible;
      const x = src.transform.x * CANVAS_W;
      const y = src.transform.y * CANVAS_H;
      const w = src.transform.width * CANVAS_W;
      const h = src.transform.height * CANVAS_H;
      ctx.save();
      ctx.globalAlpha = visible ? src.transform.opacity : 0.28;
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate((src.transform.rotation * Math.PI) / 180);

      ctx.fillStyle = src.textStyle?.backgroundColor || '#1e293b';
      ctx.fillRect(-w / 2, -h / 2, w, h);

      ctx.strokeStyle =
        src.id === selectedSourceId
          ? '#38bdf8'
          : visible
          ? 'rgba(16,185,129,0.75)'
          : 'rgba(148,163,184,0.35)';
      ctx.lineWidth = src.id === selectedSourceId ? 2 : 1;
      ctx.strokeRect(-w / 2, -h / 2, w, h);

      ctx.fillStyle = src.textStyle?.color || '#f8fafc';
      ctx.font = '700 12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(src.textStyle?.content || src.name, 0, 0, w - 8);
      ctx.restore();
    }

    // Preview active lower thirds on this bus
    for (const lt of snapshot.lowerThirds) {
      const active = designerBus === 'preview' ? lt.previewActive : lt.programActive;
      if (!active) continue;
      const x = 32;
      const y = CANVAS_H - 78;
      const w = 310;
      const h = lt.lines === 3 ? 58 : 46;
      ctx.fillStyle = lt.backgroundColor;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = lt.accentColor;
      ctx.fillRect(x, y, 5, h);
      ctx.fillStyle = lt.textColor;
      ctx.font = '700 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(lt.line1, x + 12, y + 18, w - 20);
      ctx.font = '500 11px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(241,245,249,0.85)';
      ctx.fillText(lt.line2, x + 12, y + 34, w - 20);
      if (lt.lines === 3 && lt.line3) {
        ctx.fillText(lt.line3, x + 12, y + 48, w - 20);
      }
    }

    // Bus badge
    ctx.fillStyle = designerBus === 'program' ? '#dc2626' : '#059669';
    ctx.fillRect(8, 8, 76, 20);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(designerBus === 'program' ? 'PROGRAM' : 'PREVIEW', 46, 21);
  }, [open, tab, snapshot, designerBus, showGuides, selectedSourceId]);

  // Draw real-time pixel Chroma & Luma Key test pattern on canvas
  useEffect(() => {
    if (!open || tab !== 'keying-browser') return;
    const canvas = keyCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 360;
    const h = 180;
    // Draw checkerboard background so keyed transparency is clearly visible
    for (let y = 0; y < h; y += 15) {
      for (let x = 0; x < w; x += 15) {
        ctx.fillStyle = ((x / 15 + y / 15) & 1) === 0 ? '#1f2937' : '#334155';
        ctx.fillRect(x, y, 15, 15);
      }
    }

    // Draw synthetic green-screen subject into offscreen canvas
    const src = document.createElement('canvas');
    src.width = w;
    src.height = h;
    const sctx = src.getContext('2d');
    if (!sctx) return;
    sctx.fillStyle = '#00d936';
    sctx.fillRect(0, 0, w, h);
    // Dark box to demonstrate luma key
    sctx.fillStyle = '#111827';
    sctx.fillRect(16, 20, 74, 140);
    sctx.fillStyle = '#f8fafc';
    sctx.font = '700 11px monospace';
    sctx.fillText('LUMA TEST', 20, 94);
    // Subject silhouette + soft green-spill edge
    sctx.fillStyle = '#d1a07c';
    sctx.beginPath();
    sctx.arc(215, 62, 26, 0, Math.PI * 2);
    sctx.fill();
    sctx.fillStyle = '#1d4ed8';
    sctx.fillRect(172, 92, 86, 88);
    sctx.fillStyle = '#4ade80';
    sctx.fillRect(168, 92, 6, 88);

    const img = sctx.getImageData(0, 0, w, h);
    const data = img.data;
    const keyRgb = hexToRgb(ckColor);
    const keyCc = rgbToCbCr(keyRgb.r, keyRgb.g, keyRgb.b);
    const simDist = Math.max(0.001, ckSimilarity) * 181;
    const smoothDist = Math.max(0.001, ckSmoothness) * 181;

    for (let i = 0; i < data.length; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      let a = 1;

      if (ckEnabled) {
        const { cb, cr } = rgbToCbCr(r, g, b);
        const dist = Math.hypot(cb - keyCc.cb, cr - keyCc.cr);
        let matte = dist <= simDist ? 0 : dist < simDist + smoothDist ? (dist - simDist) / smoothDist : 1;
        a *= matte;
        if (ckSpill > 0 && a > 0) {
          const avgRB = (r + b) * 0.5;
          if (g > avgRB) {
            g = Math.round(g - (g - avgRB) * ckSpill * (1 - 0.5 * matte));
          }
        }
      }

      if (lkEnabled) {
        const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        const soft = Math.max(0.001, lkSoftness);
        let lMatte = luma <= lkThreshold - soft / 2 ? 0 : luma >= lkThreshold + soft / 2 ? 1 : (luma - (lkThreshold - soft / 2)) / soft;
        if (lkInvert) lMatte = 1 - lMatte;
        a *= lMatte;
      }

      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    }

    sctx.putImageData(img, 0, 0);
    ctx.drawImage(src, 0, 0);
  }, [open, tab, ckEnabled, ckColor, ckSimilarity, ckSmoothness, ckSpill, lkEnabled, lkThreshold, lkSoftness, lkInvert]);

  if (!open) return null;

  const selectedSource: GraphicsSource | undefined = snapshot?.sources.find((s) => s.id === selectedSourceId);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!snapshot || !designerCanvasRef.current) return;
    const rect = designerCanvasRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const py = ((e.clientY - rect.top) / rect.height) * CANVAS_H;

    const hit = [...snapshot.sources]
      .sort((a, b) => b.zIndex - a.zIndex)
      .find((s) => {
        const x = s.transform.x * CANVAS_W;
        const y = s.transform.y * CANVAS_H;
        return px >= x && px <= x + s.transform.width * CANVAS_W && py >= y && py <= y + s.transform.height * CANVAS_H;
      });
    if (hit) {
      setSelectedSourceId(hit.id);
      dragRef.current = {
        id: hit.id,
        offX: px / CANVAS_W - hit.transform.x,
        offY: py / CANVAS_H - hit.transform.y,
      };
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || !snapshot || !designerCanvasRef.current) return;
    const rect = designerCanvasRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(0.95, (e.clientX - rect.left) / rect.width - dragRef.current.offX));
    const ny = Math.max(0, Math.min(0.95, (e.clientY - rect.top) / rect.height - dragRef.current.offY));
    const dragId = dragRef.current.id;
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            sources: prev.sources.map((s) =>
              s.id === dragId ? { ...s, transform: { ...s.transform, x: nx, y: ny } } : s
            ),
          }
        : prev
    );
  };

  const handleCanvasPointerUp = async () => {
    if (!dragRef.current || !snapshot) return;
    const dragId = dragRef.current.id;
    dragRef.current = null;
    const src = snapshot.sources.find((s) => s.id === dragId);
    if (!src) return;
    try {
      await apiJson(`/api/engine/graphics/sources/${dragId}`, {
        method: 'PATCH',
        body: JSON.stringify({ transform: src.transform }),
      });
    } catch {
      /* ignore transient drag save error */
    }
  };

  const mutate = async (fn: () => Promise<{ snapshot?: GraphicsEngineSnapshot }>, msg?: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      if (res.snapshot) setSnapshot(res.snapshot);
      if (msg) showToast(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-[1120px] max-h-[90vh] bg-[#0F131A] border border-white/[0.12] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="h-12 px-4 border-b border-white/[0.08] flex items-center justify-between bg-[#0B0E14] shrink-0">
          <div className="flex items-center gap-3">
            <Layers className="w-4 h-4 text-sky-400" />
            <span className="text-[13px] font-semibold tracking-wide text-slate-100 uppercase">
              Graphics, Overlays &amp; Keying Studio
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {snapshot ? `${snapshot.canvasWidth}×${snapshot.canvasHeight} · Alpha Preserved` : 'Loading...'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void mutate(
                  () =>
                    apiJson('/api/engine/graphics/clear-all', {
                      method: 'POST',
                      body: JSON.stringify({ bus: 'program' }),
                    }),
                  'Cleared all Program overlays.'
                )
              }
              className="h-7 px-2.5 bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 text-red-200 text-[11px] font-semibold uppercase tracking-wide transition-colors"
            >
              Clear PGM (Esc)
            </button>
            <button
              type="button"
              onClick={() => void loadSnapshot()}
              className="h-7 w-7 inline-flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.12] text-slate-300"
              title="Refresh"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-7 w-7 inline-flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.14] text-slate-200"
              aria-label="Close Graphics Studio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/[0.08] bg-[#0B0E14] px-2 shrink-0 overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`h-9 px-3.5 text-[12px] font-medium inline-flex items-center gap-1.5 border-b-2 whitespace-nowrap transition-colors ${
                  active
                    ? 'border-sky-400 text-white bg-white/[0.04]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Feedback */}
        {(error || notice) && (
          <div
            className={`px-4 py-1.5 text-[11.5px] font-medium border-b shrink-0 ${
              error
                ? 'bg-red-950/70 border-red-500/30 text-red-200'
                : 'bg-emerald-950/70 border-emerald-500/30 text-emerald-200'
            }`}
          >
            {error || notice}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 min-h-0">
          {tab === 'designer' && snapshot && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Interactive 16:9 Canvas */}
              <div className="lg:col-span-8 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    {(['preview', 'program'] as const).map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setDesignerBus(b)}
                        className={`h-7 px-3 text-[11px] font-semibold uppercase tracking-wide border ${
                          designerBus === b
                            ? b === 'program'
                              ? 'bg-red-600 border-red-500 text-white'
                              : 'bg-emerald-600 border-emerald-500 text-white'
                            : 'bg-white/[0.04] border-white/[0.08] text-slate-400'
                        }`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showGuides}
                      onChange={(e) => setShowGuides(e.target.checked)}
                    />
                    <span>Safe Area &amp; Center Guides</span>
                  </label>
                </div>

                <div className="border border-white/[0.1] bg-black flex justify-center">
                  <canvas
                    ref={designerCanvasRef}
                    width={CANVAS_W}
                    height={CANVAS_H}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={() => void handleCanvasPointerUp()}
                    onPointerLeave={() => void handleCanvasPointerUp()}
                    className="w-full max-w-[640px] h-auto cursor-move block"
                  />
                </div>

                {/* Selected layer properties */}
                {selectedSource && (
                  <div className="bg-[#0B0E14] border border-white/[0.08] p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11.5px]">
                    <div className="col-span-2 sm:col-span-4 flex items-center justify-between">
                      <span className="font-semibold text-slate-100">{selectedSource.name}</span>
                      <span className="font-mono text-[10.5px] text-slate-400 uppercase">{selectedSource.type}</span>
                    </div>
                    <label className="space-y-1">
                      <span className="text-slate-400">Opacity ({Math.round(selectedSource.transform.opacity * 100)}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={selectedSource.transform.opacity}
                        onChange={(e) =>
                          void mutate(() =>
                            apiJson(`/api/engine/graphics/sources/${selectedSource.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                transform: { ...selectedSource.transform, opacity: Number(e.target.value) },
                              }),
                            })
                          )
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Rotation ({Math.round(selectedSource.transform.rotation)}°)</span>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={1}
                        value={selectedSource.transform.rotation}
                        onChange={(e) =>
                          void mutate(() =>
                            apiJson(`/api/engine/graphics/sources/${selectedSource.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                transform: { ...selectedSource.transform, rotation: Number(e.target.value) },
                              }),
                            })
                          )
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Width ({Math.round(selectedSource.transform.width * 100)}%)</span>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.01}
                        value={selectedSource.transform.width}
                        onChange={(e) =>
                          void mutate(() =>
                            apiJson(`/api/engine/graphics/sources/${selectedSource.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                transform: { ...selectedSource.transform, width: Number(e.target.value) },
                              }),
                            })
                          )
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Height ({Math.round(selectedSource.transform.height * 100)}%)</span>
                      <input
                        type="range"
                        min={0.04}
                        max={1}
                        step={0.01}
                        value={selectedSource.transform.height}
                        onChange={(e) =>
                          void mutate(() =>
                            apiJson(`/api/engine/graphics/sources/${selectedSource.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                transform: { ...selectedSource.transform, height: Number(e.target.value) },
                              }),
                            })
                          )
                        }
                        className="w-full"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Layer Stack & Add Overlay */}
              <div className="lg:col-span-4 space-y-3">
                <div className="bg-[#0B0E14] border border-white/[0.08] p-3 space-y-2">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">Add Text Overlay</div>
                  <input
                    value={newOverlayName}
                    onChange={(e) => setNewOverlayName(e.target.value)}
                    placeholder="Layer name"
                    className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                  />
                  <input
                    value={newOverlayText}
                    onChange={(e) => setNewOverlayText(e.target.value)}
                    placeholder="Overlay text"
                    className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void mutate(
                        () =>
                          apiJson('/api/engine/graphics/sources', {
                            method: 'POST',
                            body: JSON.stringify({
                              name: newOverlayName.trim() || 'Text Overlay',
                              type: 'text',
                              textStyle: { content: newOverlayText.trim() || 'LIVE' },
                            }),
                          }),
                        'Added overlay source.'
                      ).then(() => setNewOverlayName(''))
                    }
                    className="w-full h-8 bg-sky-600 hover:bg-sky-500 text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Layer</span>
                  </button>
                </div>

                <div className="bg-[#0B0E14] border border-white/[0.08] p-2 space-y-1.5">
                  <div className="px-1 text-[11px] font-mono uppercase tracking-wider text-slate-400">
                    Overlay Layers ({snapshot.sources.length})
                  </div>
                  {snapshot.sources.map((src) => (
                    <div
                      key={src.id}
                      onClick={() => setSelectedSourceId(src.id)}
                      className={`p-2 border cursor-pointer space-y-1.5 ${
                        selectedSourceId === src.id
                          ? 'border-sky-500/60 bg-sky-500/10'
                          : 'border-white/[0.06] bg-[#0F131A]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-slate-100 truncate">{src.name}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void mutate(() =>
                                apiJson(`/api/engine/graphics/sources/${src.id}/duplicate`, { method: 'POST' })
                              );
                            }}
                            className="p-1 text-slate-400 hover:text-slate-100"
                            title="Duplicate"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void mutate(() =>
                                apiJson(`/api/engine/graphics/sources/${src.id}`, { method: 'DELETE' })
                              );
                            }}
                            className="p-1 text-slate-400 hover:text-red-400"
                            title="Delete"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void mutate(() =>
                              apiJson(`/api/engine/graphics/sources/${src.id}/visibility`, {
                                method: 'POST',
                                body: JSON.stringify({ bus: 'preview', visible: !src.previewVisible }),
                              })
                            );
                          }}
                          className={`flex-1 h-6 text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 border ${
                            src.previewVisible
                              ? 'bg-emerald-600/30 border-emerald-500/50 text-emerald-200'
                              : 'bg-white/[0.03] border-white/[0.08] text-slate-400'
                          }`}
                        >
                          <Eye className="w-3 h-3" />
                          <span>PVW</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void mutate(() =>
                              apiJson(`/api/engine/graphics/sources/${src.id}/visibility`, {
                                method: 'POST',
                                body: JSON.stringify({ bus: 'program', visible: !src.programVisible }),
                              })
                            );
                          }}
                          className={`flex-1 h-6 text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 border ${
                            src.programVisible
                              ? 'bg-red-600/40 border-red-500/60 text-red-100'
                              : 'bg-white/[0.03] border-white/[0.08] text-slate-400'
                          }`}
                        >
                          <Tv className="w-3 h-3" />
                          <span>PGM</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'lower-thirds' && snapshot && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 bg-[#0B0E14] border border-white/[0.08] p-3 space-y-2.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">Create Lower Third</div>
                <input
                  value={ltName}
                  onChange={(e) => setLtName(e.target.value)}
                  placeholder="Preset name"
                  className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                />
                <div className="flex items-center gap-2 text-[12px] text-slate-300">
                  <button
                    type="button"
                    onClick={() => setLtLines(2)}
                    className={`flex-1 h-7 border ${ltLines === 2 ? 'border-sky-400 bg-sky-500/20 text-white' : 'border-white/[0.1]'}`}
                  >
                    2-Line
                  </button>
                  <button
                    type="button"
                    onClick={() => setLtLines(3)}
                    className={`flex-1 h-7 border ${ltLines === 3 ? 'border-sky-400 bg-sky-500/20 text-white' : 'border-white/[0.1]'}`}
                  >
                    3-Line
                  </button>
                  <input
                    type="color"
                    value={ltAccent}
                    onChange={(e) => setLtAccent(e.target.value)}
                    className="h-7 w-10 bg-transparent border border-white/[0.1]"
                    aria-label="Accent color"
                  />
                </div>
                <input
                  value={ltLine1}
                  onChange={(e) => setLtLine1(e.target.value)}
                  placeholder="Line 1 (Primary Name / Headline)"
                  className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                />
                <input
                  value={ltLine2}
                  onChange={(e) => setLtLine2(e.target.value)}
                  placeholder="Line 2 (Title / Subtitle)"
                  className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                />
                {ltLines === 3 && (
                  <input
                    value={ltLine3}
                    onChange={(e) => setLtLine3(e.target.value)}
                    placeholder="Line 3 (Location / Note)"
                    className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                  />
                )}
                <button
                  type="button"
                  disabled={busy || !ltLine1.trim()}
                  onClick={() =>
                    void mutate(
                      () =>
                        apiJson('/api/engine/graphics/lower-thirds', {
                          method: 'POST',
                          body: JSON.stringify({
                            name: ltName.trim() || ltLine1.trim(),
                            lines: ltLines,
                            line1: ltLine1.trim(),
                            line2: ltLine2.trim(),
                            line3: ltLine3.trim(),
                            accentColor: ltAccent,
                          }),
                        }),
                      'Created lower third.'
                    ).then(() => {
                      setLtName('');
                      setLtLine1('');
                      setLtLine2('');
                      setLtLine3('');
                    })
                  }
                  className="w-full h-8 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[12px] font-semibold"
                >
                  Save Lower Third
                </button>
              </div>

              <div className="lg:col-span-7 space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Lower-Third Playout (Ctrl+Shift+1..3 toggles Program)
                </div>
                {snapshot.lowerThirds.map((lt: LowerThirdItem) => (
                  <div key={lt.id} className="bg-[#0B0E14] border border-white/[0.08] p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="w-1.5 h-10 shrink-0 bg-sky-500" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-slate-100 truncate">
                          {lt.line1}{' '}
                          {lt.hotkeySlot && (
                            <span className="ml-1 text-[10px] font-mono text-slate-400">[{lt.hotkeySlot}]</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">{lt.line2}</div>
                        {lt.lines === 3 && lt.line3 && (
                          <div className="text-[10.5px] text-slate-500 truncate">{lt.line3}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void mutate(() =>
                            apiJson(`/api/engine/graphics/lower-thirds/${lt.id}/trigger`, {
                              method: 'POST',
                              body: JSON.stringify({ bus: 'preview', active: !lt.previewActive }),
                            })
                          )
                        }
                        className={`h-7 px-2.5 text-[11px] font-semibold border ${
                          lt.previewActive
                            ? 'bg-emerald-600 border-emerald-500 text-white'
                            : 'bg-white/[0.04] border-white/[0.1] text-slate-300'
                        }`}
                      >
                        {lt.previewActive ? 'Clear PVW' : 'Preview'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void mutate(() =>
                            apiJson(`/api/engine/graphics/lower-thirds/${lt.id}/trigger`, {
                              method: 'POST',
                              body: JSON.stringify({ bus: 'program', active: !lt.programActive }),
                            })
                          )
                        }
                        className={`h-7 px-2.5 text-[11px] font-semibold border ${
                          lt.programActive
                            ? 'bg-red-600 border-red-500 text-white'
                            : 'bg-white/[0.04] border-white/[0.1] text-slate-300'
                        }`}
                      >
                        {lt.programActive ? 'Take Off' : 'Take PGM'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'ticker-scoreboard' && snapshot && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Ticker */}
              <div className="bg-[#0B0E14] border border-white/[0.08] p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold uppercase tracking-wide text-slate-100">News Ticker</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        void mutate(() =>
                          apiJson('/api/engine/graphics/ticker/control', {
                            method: 'POST',
                            body: JSON.stringify({ action: snapshot.ticker.running && !snapshot.ticker.paused ? 'pause' : 'start' }),
                          })
                        )
                      }
                      className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      {snapshot.ticker.running && !snapshot.ticker.paused ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      <span>{snapshot.ticker.running && !snapshot.ticker.paused ? 'Pause' : 'Start'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void mutate(() =>
                          apiJson('/api/engine/graphics/ticker/control', {
                            method: 'POST',
                            body: JSON.stringify({ action: 'stop' }),
                          })
                        )
                      }
                      className="h-7 px-2 bg-white/[0.06] text-slate-200 text-[11px]"
                      title="Stop"
                    >
                      <Square className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void mutate(() =>
                          apiJson('/api/engine/graphics/ticker/control', {
                            method: 'POST',
                            body: JSON.stringify({
                              action: snapshot.ticker.programVisible ? 'hide' : 'show',
                              bus: 'program',
                            }),
                          })
                        )
                      }
                      className={`h-7 px-2.5 text-[11px] font-semibold border ${
                        snapshot.ticker.programVisible
                          ? 'bg-red-600 border-red-500 text-white'
                          : 'bg-white/[0.04] border-white/[0.1] text-slate-300'
                      }`}
                    >
                      {snapshot.ticker.programVisible ? 'PGM ON' : 'Show PGM'}
                    </button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <input
                    value={newTickerTag}
                    onChange={(e) => setNewTickerTag(e.target.value)}
                    placeholder="Tag"
                    className="w-20 h-8 px-2 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                  />
                  <input
                    value={newTickerText}
                    onChange={(e) => setNewTickerText(e.target.value)}
                    placeholder="Add headline live..."
                    className="flex-1 h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={!newTickerText.trim()}
                    onClick={() =>
                      void mutate(
                        () =>
                          apiJson('/api/engine/graphics/ticker/messages', {
                            method: 'POST',
                            body: JSON.stringify({ tag: newTickerTag, text: newTickerText }),
                          }),
                        'Ticker message added.'
                      ).then(() => setNewTickerText(''))
                    }
                    className="h-8 px-3 bg-sky-600 text-white text-[12px] font-semibold disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>

                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {snapshot.ticker.messages.map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-2 bg-[#0F131A] border border-white/[0.06] px-2.5 py-1.5 text-[11.5px]">
                      <div className="truncate text-slate-200">
                        {m.tag && <span className="font-mono text-amber-400 mr-1.5">[{m.tag}]</span>}
                        {m.text}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void mutate(() =>
                            apiJson(`/api/engine/graphics/ticker/messages/${m.id}`, { method: 'DELETE' })
                          )
                        }
                        className="text-slate-500 hover:text-red-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3 text-[11.5px]">
                  <label className="space-y-1">
                    <span className="text-slate-400">Speed ({snapshot.ticker.speedPxPerSec} px/s)</span>
                    <input
                      type="range"
                      min={20}
                      max={300}
                      value={snapshot.ticker.speedPxPerSec}
                      onChange={(e) =>
                        void mutate(() =>
                          apiJson('/api/engine/graphics/ticker', {
                            method: 'PATCH',
                            body: JSON.stringify({ speedPxPerSec: Number(e.target.value) }),
                          })
                        )
                      }
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Direction</span>
                    <select
                      value={snapshot.ticker.direction}
                      onChange={(e) =>
                        void mutate(() =>
                          apiJson('/api/engine/graphics/ticker', {
                            method: 'PATCH',
                            body: JSON.stringify({ direction: e.target.value }),
                          })
                        )
                      }
                      className="w-full h-7 px-2 bg-[#0F131A] border border-white/[0.1] text-slate-200"
                    >
                      <option value="left">Scroll Left</option>
                      <option value="right">Scroll Right</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Scoreboard */}
              <div className="bg-[#0B0E14] border border-white/[0.08] p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold uppercase tracking-wide text-slate-100">
                    Live Scoreboard
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void mutate(() =>
                        apiJson('/api/engine/graphics/scoreboard/control', {
                          method: 'POST',
                          body: JSON.stringify({
                            action: snapshot.scoreboard.programVisible ? 'hide' : 'show',
                            bus: 'program',
                          }),
                        })
                      )
                    }
                    className={`h-7 px-2.5 text-[11px] font-semibold border ${
                      snapshot.scoreboard.programVisible
                        ? 'bg-red-600 border-red-500 text-white'
                        : 'bg-white/[0.04] border-white/[0.1] text-slate-300'
                    }`}
                  >
                    {snapshot.scoreboard.programVisible ? 'PGM ON' : 'Show PGM'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-[#0F131A] border border-white/[0.06] p-2.5 space-y-2 text-center">
                    <input
                      value={sbHomeName}
                      onChange={(e) => setSbHomeName(e.target.value)}
                      onBlur={() =>
                        void mutate(() =>
                          apiJson('/api/engine/graphics/scoreboard', {
                            method: 'PATCH',
                            body: JSON.stringify({ homeName: sbHomeName }),
                          })
                        )
                      }
                      className="w-full h-7 px-2 bg-[#0B0E14] border border-white/[0.08] text-center text-[12px] font-semibold text-slate-100"
                    />
                    <div className="text-3xl font-mono font-bold text-white">{snapshot.scoreboard.data.homeScore}</div>
                    <div className="flex justify-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void mutate(() =>
                            apiJson('/api/engine/graphics/scoreboard/control', {
                              method: 'POST',
                              body: JSON.stringify({ action: 'home-' }),
                            })
                          )
                        }
                        className="h-7 w-9 bg-white/[0.08] hover:bg-white/[0.15] text-white font-bold"
                      >
                        -
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void mutate(() =>
                            apiJson('/api/engine/graphics/scoreboard/control', {
                              method: 'POST',
                              body: JSON.stringify({ action: 'home+' }),
                            })
                          )
                        }
                        className="h-7 w-9 bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="bg-[#0F131A] border border-white/[0.06] p-2.5 space-y-2 text-center">
                    <input
                      value={sbAwayName}
                      onChange={(e) => setSbAwayName(e.target.value)}
                      onBlur={() =>
                        void mutate(() =>
                          apiJson('/api/engine/graphics/scoreboard', {
                            method: 'PATCH',
                            body: JSON.stringify({ awayName: sbAwayName }),
                          })
                        )
                      }
                      className="w-full h-7 px-2 bg-[#0B0E14] border border-white/[0.08] text-center text-[12px] font-semibold text-slate-100"
                    />
                    <div className="text-3xl font-mono font-bold text-white">{snapshot.scoreboard.data.awayScore}</div>
                    <div className="flex justify-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void mutate(() =>
                            apiJson('/api/engine/graphics/scoreboard/control', {
                              method: 'POST',
                              body: JSON.stringify({ action: 'away-' }),
                            })
                          )
                        }
                        className="h-7 w-9 bg-white/[0.08] hover:bg-white/[0.15] text-white font-bold"
                      >
                        -
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void mutate(() =>
                            apiJson('/api/engine/graphics/scoreboard/control', {
                              method: 'POST',
                              body: JSON.stringify({ action: 'away+' }),
                            })
                          )
                        }
                        className="h-7 w-9 bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    value={sbPeriod}
                    onChange={(e) => setSbPeriod(e.target.value)}
                    onBlur={() =>
                      void mutate(() =>
                        apiJson('/api/engine/graphics/scoreboard', {
                          method: 'PATCH',
                          body: JSON.stringify({ periodLabel: sbPeriod }),
                        })
                      )
                    }
                    className="flex-1 h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void mutate(() =>
                        apiJson('/api/engine/graphics/scoreboard/control', {
                          method: 'POST',
                          body: JSON.stringify({
                            action: snapshot.scoreboard.data.timerRunning ? 'timer-pause' : 'timer-start',
                          }),
                        })
                      )
                    }
                    className="h-8 px-3 bg-sky-600 text-white text-[11.5px] font-semibold"
                  >
                    {snapshot.scoreboard.data.timerRunning ? 'Pause Clock' : 'Start Clock'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void mutate(() =>
                        apiJson('/api/engine/graphics/scoreboard/control', {
                          method: 'POST',
                          body: JSON.stringify({ action: 'timer-reset', baseMs: 0 }),
                        })
                      )
                    }
                    className="h-8 w-8 bg-white/[0.06] inline-flex items-center justify-center text-slate-300"
                    title="Reset Timer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'keying-browser' && snapshot && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Real-time Chroma & Luma Key Canvas */}
              <div className="lg:col-span-7 bg-[#0B0E14] border border-white/[0.08] p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold uppercase tracking-wide text-slate-100">
                    Real-Time Chroma &amp; Luma Key Preview
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const ck = await apiJson<{ ffmpegFilter: string }>('/api/engine/graphics/chroma-key', {
                        method: 'PUT',
                        body: JSON.stringify({
                          targetId: 'default_camera',
                          enabled: ckEnabled,
                          keyColor: ckColor,
                          similarity: ckSimilarity,
                          smoothness: ckSmoothness,
                          spillSuppression: ckSpill,
                        }),
                      });
                      const lk = await apiJson<{ ffmpegFilter: string }>('/api/engine/graphics/luma-key', {
                        method: 'PUT',
                        body: JSON.stringify({
                          targetId: 'default_camera',
                          enabled: lkEnabled,
                          threshold: lkThreshold,
                          softness: lkSoftness,
                          invert: lkInvert,
                        }),
                      });
                      setCkFilterStr(ck.ffmpegFilter);
                      setLkFilterStr(lk.ffmpegFilter);
                      showToast('Saved Chroma & Luma Key settings to engine.');
                    }}
                    className="h-7 px-3 bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold"
                  >
                    Apply to Engine
                  </button>
                </div>

                <div className="border border-white/[0.1] flex justify-center bg-black">
                  <canvas ref={keyCanvasRef} width={360} height={180} className="w-full max-w-[480px] h-auto block" />
                </div>

                <div className="grid grid-cols-2 gap-3 text-[11.5px]">
                  <div className="bg-[#0F131A] border border-white/[0.06] p-2.5 space-y-2">
                    <label className="flex items-center justify-between font-semibold text-slate-100">
                      <span>Chroma Key</span>
                      <input type="checkbox" checked={ckEnabled} onChange={(e) => setCkEnabled(e.target.checked)} />
                    </label>
                    <label className="flex items-center justify-between text-slate-400">
                      <span>Key Color</span>
                      <input type="color" value={ckColor} onChange={(e) => setCkColor(e.target.value)} className="h-6 w-10 bg-transparent" />
                    </label>
                    <label className="block space-y-0.5 text-slate-400">
                      <span>Similarity ({ckSimilarity.toFixed(2)})</span>
                      <input type="range" min={0.05} max={0.8} step={0.01} value={ckSimilarity} onChange={(e) => setCkSimilarity(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="block space-y-0.5 text-slate-400">
                      <span>Smoothness ({ckSmoothness.toFixed(2)})</span>
                      <input type="range" min={0.01} max={0.5} step={0.01} value={ckSmoothness} onChange={(e) => setCkSmoothness(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="block space-y-0.5 text-slate-400">
                      <span>Spill Suppression ({ckSpill.toFixed(2)})</span>
                      <input type="range" min={0} max={1} step={0.02} value={ckSpill} onChange={(e) => setCkSpill(Number(e.target.value))} className="w-full" />
                    </label>
                  </div>

                  <div className="bg-[#0F131A] border border-white/[0.06] p-2.5 space-y-2">
                    <label className="flex items-center justify-between font-semibold text-slate-100">
                      <span>Luma Key</span>
                      <input type="checkbox" checked={lkEnabled} onChange={(e) => setLkEnabled(e.target.checked)} />
                    </label>
                    <label className="block space-y-0.5 text-slate-400">
                      <span>Threshold ({lkThreshold.toFixed(2)})</span>
                      <input type="range" min={0} max={1} step={0.01} value={lkThreshold} onChange={(e) => setLkThreshold(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="block space-y-0.5 text-slate-400">
                      <span>Softness ({lkSoftness.toFixed(2)})</span>
                      <input type="range" min={0.01} max={0.5} step={0.01} value={lkSoftness} onChange={(e) => setLkSoftness(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="flex items-center justify-between text-slate-400">
                      <span>Invert Mask</span>
                      <input type="checkbox" checked={lkInvert} onChange={(e) => setLkInvert(e.target.checked)} />
                    </label>
                  </div>
                </div>

                {(ckFilterStr || lkFilterStr) && (
                  <div className="text-[10.5px] font-mono text-slate-400 bg-black/40 border border-white/[0.06] p-2 truncate">
                    FFmpeg: {[ckFilterStr, lkFilterStr].filter(Boolean).join(' | ')}
                  </div>
                )}
              </div>

              {/* Sandboxed Browser Sources */}
              <div className="lg:col-span-5 bg-[#0B0E14] border border-white/[0.08] p-3 space-y-2.5">
                <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-slate-100">
                  <Globe className="w-3.5 h-3.5 text-sky-400" />
                  <span>Sandboxed Browser Sources</span>
                </div>
                <input
                  value={brwName}
                  onChange={(e) => setBrwName(e.target.value)}
                  placeholder="Overlay name"
                  className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                />
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setBrwMode('url')}
                    className={`flex-1 h-7 text-[11px] border ${brwMode === 'url' ? 'border-sky-400 bg-sky-500/20 text-white' : 'border-white/[0.1] text-slate-400'}`}
                  >
                    HTTP/HTTPS URL
                  </button>
                  <button
                    type="button"
                    onClick={() => setBrwMode('local-html')}
                    className={`flex-1 h-7 text-[11px] border ${brwMode === 'local-html' ? 'border-sky-400 bg-sky-500/20 text-white' : 'border-white/[0.1] text-slate-400'}`}
                  >
                    Local HTML File
                  </button>
                </div>
                <input
                  value={brwTarget}
                  onChange={(e) => setBrwTarget(e.target.value)}
                  placeholder={brwMode === 'url' ? 'https://...' : 'public/overlay.html'}
                  className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100 font-mono"
                />
                <button
                  type="button"
                  onClick={() =>
                    void mutate(
                      () =>
                        apiJson('/api/engine/graphics/browser-sources', {
                          method: 'POST',
                          body: JSON.stringify({
                            name: brwName.trim() || 'Browser Overlay',
                            mode: brwMode,
                            url: brwMode === 'url' ? brwTarget : undefined,
                            localFilePath: brwMode === 'local-html' ? brwTarget : undefined,
                          }),
                        }),
                      'Registered sandboxed browser source.'
                    )
                  }
                  className="w-full h-8 bg-sky-600 hover:bg-sky-500 text-white text-[12px] font-semibold"
                >
                  Add Sandboxed Source
                </button>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {snapshot.browserSources.map((b) => (
                    <div key={b.id} className="bg-[#0F131A] border border-white/[0.06] p-2 text-[11px] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100 truncate">{b.name}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              void mutate(() =>
                                apiJson(`/api/engine/graphics/browser-sources/${b.id}/refresh`, { method: 'POST' })
                              )
                            }
                            className="p-1 text-slate-400 hover:text-white"
                          >
                            <RefreshCw className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void mutate(() =>
                                apiJson(`/api/engine/graphics/browser-sources/${b.id}`, { method: 'DELETE' })
                              )
                            }
                            className="p-1 text-slate-400 hover:text-red-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 truncate">
                        {b.url || b.localFilePath} · sandbox=&quot;{b.sandboxPolicy}&quot;
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'transitions' && snapshot && (
            <div className="max-w-2xl space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {(['cut', 'fade', 'dissolve', 'wipe', 'stinger'] as TransitionKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setTrKind(k);
                      void mutate(() =>
                        apiJson('/api/engine/graphics/transitions/select', {
                          method: 'POST',
                          body: JSON.stringify({ kind: k, durationMs: trDuration, wipeDirection: trWipeDir }),
                        })
                      );
                    }}
                    className={`h-12 uppercase text-[11.5px] font-semibold border tracking-wide ${
                      trKind === k
                        ? 'bg-sky-600 border-sky-400 text-white'
                        : 'bg-[#0B0E14] border-white/[0.1] text-slate-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>

              <div className="bg-[#0B0E14] border border-white/[0.08] p-3 grid grid-cols-1 sm:grid-cols-2 gap-4 text-[12px]">
                <label className="space-y-1">
                  <span className="text-slate-300">Duration ({trDuration} ms)</span>
                  <input
                    type="range"
                    min={50}
                    max={3000}
                    step={50}
                    value={trDuration}
                    onChange={(e) => setTrDuration(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
                {trKind === 'wipe' && (
                  <label className="space-y-1">
                    <span className="text-slate-300">Wipe Direction</span>
                    <select
                      value={trWipeDir}
                      onChange={(e) => setTrWipeDir(e.target.value as WipeDirection)}
                      className="w-full h-8 px-2 bg-[#0F131A] border border-white/[0.1] text-slate-100"
                    >
                      <option value="left">Left</option>
                      <option value="right">Right</option>
                      <option value="up">Up</option>
                      <option value="down">Down</option>
                    </select>
                  </label>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void mutate(
                      () =>
                        apiJson('/api/engine/graphics/transitions/start', {
                          method: 'POST',
                          body: JSON.stringify({ kind: trKind, durationMs: trDuration }),
                        }),
                      `Triggered ${trKind.toUpperCase()} transition.`
                    )
                  }
                  className="h-9 px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-[12px] font-semibold uppercase tracking-wide"
                >
                  Trigger Transition Preview
                </button>
              </div>

              {snapshot.transition.fallbackNotice && (
                <div className="bg-amber-950/60 border border-amber-500/40 text-amber-200 px-3 py-2 text-[12px]">
                  {snapshot.transition.fallbackNotice}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Performance Footer */}
        <div className="h-9 px-4 border-t border-white/[0.08] bg-[#0B0E14] flex items-center justify-between text-[11px] font-mono text-slate-400 shrink-0">
          <span>
            Sources: {snapshot?.performance.activeSourceCount ?? 0} · PVW Layers:{' '}
            {snapshot?.performance.previewLayerCount ?? 0} · PGM Layers:{' '}
            {snapshot?.performance.programLayerCount ?? 0}
          </span>
          <span>
            Render: {snapshot?.performance.lastRenderTimeMs.toFixed(2) ?? '0.00'} ms · Dropped:{' '}
            {snapshot?.performance.droppedFrames ?? 0} · {snapshot?.performance.idle ? 'IDLE' : 'ACTIVE'}
          </span>
        </div>
      </div>
    </div>
  );
}
