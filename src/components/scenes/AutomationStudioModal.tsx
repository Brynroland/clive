import { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  KeyRound,
  LayoutGrid,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Square,
  Trash2,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import type {
  AutomationSnapshot,
  MacroExecutionResult,
  RemotePermissionScope,
  SceneTransitionType,
  SceneWorkspaceSnapshot,
} from '../../../server/engine/scenes/types';

interface AutomationStudioModalProps {
  open: boolean;
  onClose: () => void;
}

type StudioTab = 'scenes' | 'auto-switch' | 'rules' | 'macros' | 'control';

const TABS: Array<{ id: StudioTab; label: string; icon: typeof LayoutGrid }> = [
  { id: 'scenes', label: 'Scenes', icon: LayoutGrid },
  { id: 'auto-switch', label: 'Auto-Switch', icon: Mic },
  { id: 'rules', label: 'Rules & Schedules', icon: Workflow },
  { id: 'macros', label: 'Macros', icon: Zap },
  { id: 'control', label: 'Control API & Log', icon: Shield },
];

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function AutomationStudioModal({ open, onClose }: AutomationStudioModalProps) {
  const [tab, setTab] = useState<StudioTab>('scenes');
  const [sceneSnap, setSceneSnap] = useState<SceneWorkspaceSnapshot | null>(null);
  const [autoSnap, setAutoSnap] = useState<AutomationSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Scene form
  const [newSceneName, setNewSceneName] = useState('');
  const [newSceneGroup, setNewSceneGroup] = useState('Main Cameras');
  const [trType, setTrType] = useState<SceneTransitionType>('fade');
  const [trDuration, setTrDuration] = useState(450);

  // Schedule form
  const [schName, setSchName] = useState('');
  const [schTime, setSchTime] = useState('09:00');
  const [schSceneId, setSchSceneId] = useState('scn_wide');

  // Macro execution result
  const [lastMacroResult, setLastMacroResult] = useState<MacroExecutionResult | null>(null);

  // Remote token state
  const [tokLabel, setTokLabel] = useState('Stream Deck Local');
  const [tokAllowRemote, setTokAllowRemote] = useState(false);
  const [tokScopes, setTokScopes] = useState<RemotePermissionScope[]>(['read', 'scene', 'macro', 'graphics']);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setNotice(msg);
    setError(null);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 2600);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [sc, au] = await Promise.all([
        apiJson<SceneWorkspaceSnapshot>('/api/engine/scene-control/status'),
        apiJson<AutomationSnapshot>('/api/engine/automation/status'),
      ]);
      setSceneSnap(sc);
      setAutoSnap(au);
      setTrType(sc.defaultTransition);
      setTrDuration(sc.defaultTransitionDurationMs);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Scene & Automation Engine.');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void refresh();
  }, [open, refresh]);

  if (!open) return null;

  const runAction = async (fn: () => Promise<void>, msg?: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      if (msg) showToast(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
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
            <LayoutGrid className="w-4 h-4 text-emerald-400" />
            <span className="text-[13px] font-semibold tracking-wide text-slate-100 uppercase">
              Scenes, Automation &amp; Macros
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {sceneSnap ? `${sceneSnap.scenes.length} Scenes` : 'Loading...'}
              {autoSnap?.globalPaused ? ' · AUTOMATION PAUSED' : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void runAction(async () => {
                  const res = await apiJson<{ snapshot: AutomationSnapshot }>('/api/engine/automation/pause', {
                    method: 'POST',
                    body: JSON.stringify({ paused: !(autoSnap?.globalPaused ?? false) }),
                  });
                  setAutoSnap(res.snapshot);
                })
              }
              className={`h-7 px-2.5 text-[11px] font-semibold uppercase tracking-wide border inline-flex items-center gap-1 ${
                autoSnap?.globalPaused
                  ? 'bg-amber-600/30 border-amber-400/50 text-amber-200'
                  : 'bg-white/[0.05] border-white/[0.1] text-slate-200 hover:bg-white/[0.1]'
              }`}
            >
              {autoSnap?.globalPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              <span>{autoSnap?.globalPaused ? 'Resume Auto' : 'Pause Auto'}</span>
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              className="h-7 w-7 inline-flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.12] text-slate-300"
              title="Refresh"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-7 w-7 inline-flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.14] text-slate-200"
              aria-label="Close Scenes & Automation Studio"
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
                    ? 'border-emerald-400 text-white bg-white/[0.04]'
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
          {tab === 'scenes' && sceneSnap && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Scene Grid */}
              <div className="lg:col-span-8 space-y-3">
                <div className="bg-[#0B0E14] border border-white/[0.08] p-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <select
                      value={trType}
                      onChange={(e) => setTrType(e.target.value as SceneTransitionType)}
                      className="h-8 px-2 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100 uppercase"
                    >
                      <option value="cut">Cut</option>
                      <option value="fade">Fade</option>
                      <option value="dissolve">Dissolve</option>
                      <option value="wipe">Wipe</option>
                      <option value="stinger">Stinger</option>
                    </select>
                    <input
                      type="number"
                      min={50}
                      max={5000}
                      step={50}
                      value={trDuration}
                      onChange={(e) => setTrDuration(Number(e.target.value) || 450)}
                      className="w-20 h-8 px-2 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100 font-mono"
                    />
                    <span className="text-[11px] text-slate-500">ms</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy || !sceneSnap.previewSceneId}
                      onClick={() =>
                        void runAction(async () => {
                          const res = await apiJson<{ snapshot: SceneWorkspaceSnapshot; automation: AutomationSnapshot }>(
                            '/api/engine/scene-control/take',
                            { method: 'POST', body: JSON.stringify({ type: 'cut', durationMs: 0 }) }
                          );
                          setSceneSnap(res.snapshot);
                          setAutoSnap(res.automation);
                        }, 'Cut Preview to Program.')
                      }
                      className="h-8 px-3 bg-white/[0.1] hover:bg-white/[0.2] text-white text-[11.5px] font-semibold uppercase"
                    >
                      Cut
                    </button>
                    <button
                      type="button"
                      disabled={busy || !sceneSnap.previewSceneId}
                      onClick={() =>
                        void runAction(async () => {
                          const res = await apiJson<{ snapshot: SceneWorkspaceSnapshot; automation: AutomationSnapshot }>(
                            '/api/engine/scene-control/take',
                            { method: 'POST', body: JSON.stringify({ type: 'fade', durationMs: trDuration }) }
                          );
                          setSceneSnap(res.snapshot);
                          setAutoSnap(res.automation);
                        }, 'Faded Preview to Program.')
                      }
                      className="h-8 px-3 bg-amber-600 hover:bg-amber-500 text-white text-[11.5px] font-semibold uppercase"
                    >
                      Fade
                    </button>
                    <button
                      type="button"
                      disabled={busy || !sceneSnap.previewSceneId}
                      onClick={() =>
                        void runAction(async () => {
                          const res = await apiJson<{ snapshot: SceneWorkspaceSnapshot; automation: AutomationSnapshot }>(
                            '/api/engine/scene-control/take',
                            { method: 'POST', body: JSON.stringify({ type: trType, durationMs: trDuration }) }
                          );
                          setSceneSnap(res.snapshot);
                          setAutoSnap(res.automation);
                        }, `Took Preview live via ${trType.toUpperCase()}.`)
                      }
                      className="h-8 px-4 bg-red-600 hover:bg-red-500 text-white text-[11.5px] font-semibold uppercase"
                    >
                      Take Live
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {sceneSnap.scenes.map((sc) => {
                    const isPvw = sceneSnap.previewSceneId === sc.id;
                    const isPgm = sceneSnap.programSceneId === sc.id;
                    return (
                      <div
                        key={sc.id}
                        onClick={() =>
                          void runAction(async () => {
                            const res = await apiJson<{ snapshot: SceneWorkspaceSnapshot }>(
                              '/api/engine/scene-control/select',
                              { method: 'POST', body: JSON.stringify({ sceneId: sc.id }) }
                            );
                            setSceneSnap(res.snapshot);
                          })
                        }
                        className={`p-3 border cursor-pointer transition-colors space-y-2 ${
                          isPgm
                            ? 'bg-red-950/35 border-red-500/70'
                            : isPvw
                            ? 'bg-emerald-950/30 border-emerald-500/70'
                            : 'bg-[#0B0E14] border-white/[0.08] hover:border-white/[0.22]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold text-slate-100 truncate">{sc.name}</div>
                            <div className="text-[10.5px] text-slate-400 truncate">
                              {sc.group} · {sc.hotkey || 'No key'}
                            </div>
                          </div>
                          <div className="flex gap-1 shrink-0">
                            {isPvw && (
                              <span className="px-1.5 py-0.5 text-[9.5px] font-mono font-bold bg-emerald-600 text-white">
                                PVW
                              </span>
                            )}
                            {isPgm && (
                              <span className="px-1.5 py-0.5 text-[9.5px] font-mono font-bold bg-red-600 text-white">
                                PGM
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                          <span>{sc.sources.length} source(s)</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void runAction(async () => {
                                  const res = await apiJson<{ snapshot: SceneWorkspaceSnapshot }>(
                                    `/api/engine/scene-control/scenes/${sc.id}/duplicate`,
                                    { method: 'POST' }
                                  );
                                  setSceneSnap(res.snapshot);
                                }, 'Duplicated scene.');
                              }}
                              className="p-1 hover:text-white"
                              title="Duplicate"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void runAction(async () => {
                                  const res = await apiJson<{ snapshot: SceneWorkspaceSnapshot }>(
                                    `/api/engine/scene-control/scenes/${sc.id}`,
                                    { method: 'DELETE' }
                                  );
                                  setSceneSnap(res.snapshot);
                                }, 'Deleted scene.');
                              }}
                              className="p-1 hover:text-red-400"
                              title="Delete"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Add Scene & Collection Settings */}
              <div className="lg:col-span-4 space-y-3">
                <div className="bg-[#0B0E14] border border-white/[0.08] p-3 space-y-2">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">Add Scene</div>
                  <input
                    value={newSceneName}
                    onChange={(e) => setNewSceneName(e.target.value)}
                    placeholder="Scene name"
                    className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                  />
                  <input
                    value={newSceneGroup}
                    onChange={(e) => setNewSceneGroup(e.target.value)}
                    placeholder="Group"
                    className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={busy || !newSceneName.trim()}
                    onClick={() =>
                      void runAction(async () => {
                        const res = await apiJson<{ snapshot: SceneWorkspaceSnapshot }>(
                          '/api/engine/scene-control/scenes',
                          {
                            method: 'POST',
                            body: JSON.stringify({ name: newSceneName, group: newSceneGroup }),
                          }
                        );
                        setSceneSnap(res.snapshot);
                        setNewSceneName('');
                      }, 'Created scene.')
                    }
                    className="w-full h-8 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Scene</span>
                  </button>
                </div>

                <div className="bg-[#0B0E14] border border-white/[0.08] p-3 space-y-2.5 text-[12px]">
                  <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                    <span>Auto-Take on Select</span>
                    <input
                      type="checkbox"
                      checked={sceneSnap.autoTakeOnSelect}
                      onChange={(e) =>
                        void runAction(async () => {
                          const res = await apiJson<{ snapshot: SceneWorkspaceSnapshot }>(
                            '/api/engine/scene-control/auto-take',
                            { method: 'POST', body: JSON.stringify({ enabled: e.target.checked }) }
                          );
                          setSceneSnap(res.snapshot);
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(async () => {
                        const data = await apiJson<Record<string, unknown>>(
                          '/api/engine/scene-control/collections/export'
                        );
                        await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
                      }, 'Exported scene collection JSON to clipboard.')
                    }
                    className="w-full h-8 bg-white/[0.07] hover:bg-white/[0.14] text-slate-100 text-[11.5px] font-medium"
                  >
                    Copy Collection JSON (Export)
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'auto-switch' && autoSnap && (
            <div className="space-y-4">
              <div className="bg-[#0B0E14] border border-white/[0.08] p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[12.5px] font-semibold text-slate-100">
                    Audio-Triggered Multi-Camera Switching
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {autoSnap.autoSwitch.lastDecisionReason} · Switches: {autoSnap.autoSwitch.totalAutoSwitches} · Suppressed: {autoSnap.autoSwitch.suppressedSwitches}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {autoSnap.autoSwitch.manualOverrideActive && (
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(async () => {
                          const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                            '/api/engine/automation/override/clear',
                            { method: 'POST' }
                          );
                          setAutoSnap(res.snapshot);
                        }, 'Cleared manual override.')
                      }
                      className="h-8 px-3 bg-amber-600/30 border border-amber-500/50 text-amber-200 text-[11.5px] font-semibold"
                    >
                      Clear Manual Override
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(async () => {
                        const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                          '/api/engine/automation/auto-switch',
                          {
                            method: 'PATCH',
                            body: JSON.stringify({ enabled: !autoSnap.autoSwitchConfig.enabled }),
                          }
                        );
                        setAutoSnap(res.snapshot);
                      })
                    }
                    className={`h-8 px-3.5 text-[11.5px] font-semibold uppercase ${
                      autoSnap.autoSwitchConfig.enabled
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white/[0.08] text-slate-200'
                    }`}
                  >
                    {autoSnap.autoSwitchConfig.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11.5px]">
                <label className="bg-[#0B0E14] border border-white/[0.08] p-2.5 space-y-1">
                  <span className="text-slate-400">Activation Delay ({autoSnap.autoSwitchConfig.activationDelayMs} ms)</span>
                  <input
                    type="range"
                    min={0}
                    max={2000}
                    step={50}
                    value={autoSnap.autoSwitchConfig.activationDelayMs}
                    onChange={(e) =>
                      void runAction(async () => {
                        const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                          '/api/engine/automation/auto-switch',
                          { method: 'PATCH', body: JSON.stringify({ activationDelayMs: Number(e.target.value) }) }
                        );
                        setAutoSnap(res.snapshot);
                      })
                    }
                    className="w-full"
                  />
                </label>
                <label className="bg-[#0B0E14] border border-white/[0.08] p-2.5 space-y-1">
                  <span className="text-slate-400">Hold Time ({autoSnap.autoSwitchConfig.holdTimeMs} ms)</span>
                  <input
                    type="range"
                    min={300}
                    max={10000}
                    step={100}
                    value={autoSnap.autoSwitchConfig.holdTimeMs}
                    onChange={(e) =>
                      void runAction(async () => {
                        const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                          '/api/engine/automation/auto-switch',
                          { method: 'PATCH', body: JSON.stringify({ holdTimeMs: Number(e.target.value) }) }
                        );
                        setAutoSnap(res.snapshot);
                      })
                    }
                    className="w-full"
                  />
                </label>
                <label className="bg-[#0B0E14] border border-white/[0.08] p-2.5 space-y-1">
                  <span className="text-slate-400">Min Scene Duration ({autoSnap.autoSwitchConfig.minSceneDurationMs} ms)</span>
                  <input
                    type="range"
                    min={500}
                    max={10000}
                    step={100}
                    value={autoSnap.autoSwitchConfig.minSceneDurationMs}
                    onChange={(e) =>
                      void runAction(async () => {
                        const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                          '/api/engine/automation/auto-switch',
                          { method: 'PATCH', body: JSON.stringify({ minSceneDurationMs: Number(e.target.value) }) }
                        );
                        setAutoSnap(res.snapshot);
                      })
                    }
                    className="w-full"
                  />
                </label>
                <label className="bg-[#0B0E14] border border-white/[0.08] p-2.5 space-y-1">
                  <span className="text-slate-400">Cooldown ({autoSnap.autoSwitchConfig.cooldownMs} ms)</span>
                  <input
                    type="range"
                    min={0}
                    max={8000}
                    step={100}
                    value={autoSnap.autoSwitchConfig.cooldownMs}
                    onChange={(e) =>
                      void runAction(async () => {
                        const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                          '/api/engine/automation/auto-switch',
                          { method: 'PATCH', body: JSON.stringify({ cooldownMs: Number(e.target.value) }) }
                        );
                        setAutoSnap(res.snapshot);
                      })
                    }
                    className="w-full"
                  />
                </label>
              </div>

              <div className="space-y-2">
                {autoSnap.autoSwitchConfig.mics.map((m) => {
                  const st = autoSnap.autoSwitch.micStates.find((s) => s.micId === m.micId);
                  return (
                    <div
                      key={m.micId}
                      className="bg-[#0B0E14] border border-white/[0.08] p-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
                    >
                      <div>
                        <span className="font-semibold text-slate-100">{m.label}</span>
                        <span className="ml-2 text-[11px] font-mono text-slate-400">
                          → {m.mappedSceneId || 'Unmapped'} · Priority {m.priority} · Act {m.activationThresholdDb} dB / Rel {m.releaseThresholdDb} dB
                        </span>
                      </div>
                      <span
                        className={`text-[10.5px] font-mono px-2 py-0.5 border ${
                          st?.active
                            ? 'bg-emerald-600/30 border-emerald-500/50 text-emerald-200'
                            : 'bg-white/[0.04] border-white/[0.08] text-slate-400'
                        }`}
                      >
                        RMS {st?.rmsDb.toFixed(1) ?? '-96.0'} dBFS
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'rules' && autoSnap && sceneSnap && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Automation Rules (Trigger → Action)
                </div>
                {autoSnap.rules.map((r) => (
                  <div key={r.id} className="bg-[#0B0E14] border border-white/[0.08] p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold text-slate-100 truncate">{r.name}</div>
                      <div className="text-[10.5px] font-mono text-slate-400">
                        {r.trigger.type} → {r.action.type} (P{r.priority})
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(async () => {
                          const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                            `/api/engine/automation/rules/${r.id}`,
                            { method: 'PATCH', body: JSON.stringify({ enabled: !r.enabled }) }
                          );
                          setAutoSnap(res.snapshot);
                        })
                      }
                      className={`h-6 px-2 text-[10.5px] font-semibold border ${
                        r.enabled
                          ? 'bg-emerald-600/30 border-emerald-500/50 text-emerald-200'
                          : 'bg-white/[0.04] border-white/[0.08] text-slate-400'
                      }`}
                    >
                      {r.enabled ? 'ON' : 'OFF'}
                    </button>
                  </div>
                ))}
              </div>

              <div className="space-y-2.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Broadcast Schedules
                </div>
                <div className="bg-[#0B0E14] border border-white/[0.08] p-2.5 flex flex-wrap gap-2">
                  <input
                    value={schName}
                    onChange={(e) => setSchName(e.target.value)}
                    placeholder="Schedule name"
                    className="flex-1 min-w-[120px] h-8 px-2 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                  />
                  <input
                    type="time"
                    value={schTime}
                    onChange={(e) => setSchTime(e.target.value)}
                    className="h-8 px-2 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100 font-mono"
                  />
                  <select
                    value={schSceneId}
                    onChange={(e) => setSchSceneId(e.target.value)}
                    className="h-8 px-2 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                  >
                    {sceneSnap.scenes.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!schName.trim()}
                    onClick={() =>
                      void runAction(async () => {
                        const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                          '/api/engine/automation/schedules',
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              name: schName.trim(),
                              mode: 'repeat',
                              startTime: schTime,
                              sceneId: schSceneId,
                            }),
                          }
                        );
                        setAutoSnap(res.snapshot);
                        setSchName('');
                      }, 'Added schedule.')
                    }
                    className="h-8 px-3 bg-emerald-600 text-white text-[12px] font-semibold disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
                {autoSnap.schedules.map((s) => (
                  <div key={s.id} className="bg-[#0B0E14] border border-white/[0.08] p-2.5 flex items-center justify-between gap-2 text-[12px]">
                    <div>
                      <span className="font-semibold text-slate-100">{s.name}</span>
                      <span className="ml-2 text-[10.5px] font-mono text-slate-400">
                        {s.startTime} ({s.timeZone}) · {s.status.toUpperCase()}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(async () => {
                          const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                            `/api/engine/automation/schedules/${s.id}`,
                            { method: 'DELETE' }
                          );
                          setAutoSnap(res.snapshot);
                        })
                      }
                      className="text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'macros' && autoSnap && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {autoSnap.macros.map((m) => (
                  <div key={m.id} className="bg-[#0B0E14] border border-white/[0.08] p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[12.5px] font-semibold text-slate-100">{m.name}</div>
                        <div className="text-[11px] text-slate-400">{m.description}</div>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 uppercase">{m.lastRunStatus}</span>
                    </div>
                    <div className="text-[10.5px] font-mono text-slate-400">
                      {m.steps.length} step(s) · {m.hotkey || 'No shortcut'}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            const res = await apiJson<{
                              result: MacroExecutionResult;
                              snapshot: AutomationSnapshot;
                              scenes: SceneWorkspaceSnapshot;
                            }>(`/api/engine/automation/macros/${m.id}/run`, { method: 'POST' });
                            setLastMacroResult(res.result);
                            setAutoSnap(res.snapshot);
                            setSceneSnap(res.scenes);
                          }, `Executed macro "${m.name}".`)
                        }
                        className="h-7 px-3 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Play className="w-3 h-3" />
                        <span>Execute</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                              '/api/engine/automation/macros/stop',
                              { method: 'POST' }
                            );
                            setAutoSnap(res.snapshot);
                          })
                        }
                        className="h-7 px-2.5 bg-white/[0.07] text-slate-200 text-[11px] inline-flex items-center gap-1"
                      >
                        <Square className="w-3 h-3" />
                        <span>Stop</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {lastMacroResult && (
                <div className="bg-[#0B0E14] border border-white/[0.08] p-3 text-[11.5px] space-y-1">
                  <div className="font-semibold text-slate-100">
                    Last Run: {lastMacroResult.macroName} — {lastMacroResult.status.toUpperCase()}
                  </div>
                  {lastMacroResult.executedSteps.map((s) => (
                    <div key={s.stepId} className="font-mono text-[10.5px] text-slate-300">
                      [{s.status.toUpperCase()}] {s.label} ({s.durationMs} ms){s.error ? ` — ${s.error}` : ''}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'control' && autoSnap && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-[#0B0E14] border border-white/[0.08] p-3 space-y-2.5">
                <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-slate-100">
                  <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                  <span>Remote Control API Tokens</span>
                </div>
                <input
                  value={tokLabel}
                  onChange={(e) => setTokLabel(e.target.value)}
                  placeholder="Client label"
                  className="w-full h-8 px-2.5 bg-[#0F131A] border border-white/[0.1] text-[12px] text-slate-100"
                />
                <div className="flex flex-wrap gap-2 text-[11px] text-slate-300">
                  {(['read', 'scene', 'macro', 'graphics', 'recording'] as RemotePermissionScope[]).map((sc) => (
                    <label key={sc} className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tokScopes.includes(sc)}
                        onChange={(e) =>
                          setTokScopes((prev) =>
                            e.target.checked ? Array.from(new Set([...prev, sc])) : prev.filter((x) => x !== sc)
                          )
                        }
                      />
                      <span className="font-mono">{sc}</span>
                    </label>
                  ))}
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tokAllowRemote}
                    onChange={(e) => setTokAllowRemote(e.target.checked)}
                  />
                  <span>Allow non-localhost IP (default: localhost only)</span>
                </label>
                <button
                  type="button"
                  disabled={tokScopes.length === 0}
                  onClick={() =>
                    void runAction(async () => {
                      const res = await apiJson<{ plaintextToken: string; snapshot: AutomationSnapshot }>(
                        '/api/engine/automation/remote-tokens',
                        {
                          method: 'POST',
                          body: JSON.stringify({ label: tokLabel, scopes: tokScopes, allowRemoteIp: tokAllowRemote }),
                        }
                      );
                      setRevealedToken(res.plaintextToken);
                      setAutoSnap(res.snapshot);
                    }, 'Created scoped Bearer control token (copy now).')
                  }
                  className="w-full h-8 bg-amber-600 hover:bg-amber-500 text-white text-[12px] font-semibold"
                >
                  Generate Control Token
                </button>
                {revealedToken && (
                  <div className="bg-black/50 border border-amber-500/40 p-2 text-[10.5px] font-mono text-amber-200 break-all">
                    Shown once: {revealedToken}
                  </div>
                )}
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {autoSnap.remoteTokens.map((t) => (
                    <div key={t.id} className="flex items-center justify-between bg-[#0F131A] border border-white/[0.06] px-2.5 py-1.5 text-[11px]">
                      <div className="min-w-0 truncate text-slate-200">
                        <span className={t.revoked ? 'line-through text-slate-500' : ''}>{t.label}</span>
                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                          [{t.scopes.join(',')}] {t.allowRemoteIp ? 'LAN' : 'LOCAL'}
                        </span>
                      </div>
                      {!t.revoked && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              const res = await apiJson<{ snapshot: AutomationSnapshot }>(
                                `/api/engine/automation/remote-tokens/${t.id}`,
                                { method: 'DELETE' }
                              );
                              setAutoSnap(res.snapshot);
                            }, 'Revoked token.')
                          }
                          className="text-red-400 hover:text-red-300 text-[10.5px] font-semibold"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[#0B0E14] border border-white/[0.08] p-3 space-y-2">
                <div className="text-[12px] font-semibold uppercase tracking-wide text-slate-100">
                  Automation &amp; Control Audit Log
                </div>
                <div className="space-y-1 max-h-72 overflow-y-auto font-mono text-[10.5px]">
                  {autoSnap.history.length === 0 && (
                    <div className="text-slate-500">No automation events logged yet.</div>
                  )}
                  {autoSnap.history.map((h) => (
                    <div
                      key={h.id}
                      className={`px-2 py-1 border-l-2 bg-[#0F131A] ${
                        h.level === 'error'
                          ? 'border-red-500 text-red-200'
                          : h.level === 'warn'
                          ? 'border-amber-500 text-amber-200'
                          : 'border-emerald-500/60 text-slate-300'
                      }`}
                    >
                      [{h.source}] {h.action} — {h.message}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="h-9 px-4 border-t border-white/[0.08] bg-[#0B0E14] flex items-center justify-between text-[11px] font-mono text-slate-400 shrink-0">
          <span>
            Switches: {sceneSnap?.performance.switchCount ?? 0} · Last Latency:{' '}
            {sceneSnap?.performance.lastSwitchLatencyMs.toFixed(2) ?? '0.00'} ms
          </span>
          <span>
            Override: {autoSnap?.autoSwitch.manualOverrideActive ? 'MANUAL' : 'AUTO'} · Events:{' '}
            {autoSnap?.history.length ?? 0}
          </span>
        </div>
      </div>
    </div>
  );
}
