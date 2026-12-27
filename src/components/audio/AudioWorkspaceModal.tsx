import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AudioChannelState } from '../../types/broadcast';
import type { AudioBusUiState } from '../../hooks/useAudioAnalyser';
import {
  computeEqCurvePoints,
  createDefaultChannelDsp,
  dbToMeterPercent,
  formatDb,
  type AudioBusId,
  type AudioMonitorMode,
  type ChannelDspState,
  type EnhanceVoicePreset,
} from '../../utils/audioDsp';

interface AudioWorkspaceModalProps {
  open: boolean;
  initialChannelId?: string | null;
  initialTab?: 'enhance' | 'filters' | 'routing' | 'buses';
  channels: AudioChannelState[];
  buses: AudioBusUiState[];
  meterDecayDbPerSec: number;
  sampleRate: number;
  latencyMs: number;
  feedbackWarnings: string[];
  onClose: () => void;
  onUpdateChannel: (
    channelId: string,
    patch: Partial<
      Pick<
        AudioChannelState,
        | 'gain'
        | 'volumeDb'
        | 'pan'
        | 'muted'
        | 'solo'
        | 'monitorMode'
        | 'syncOffsetMs'
        | 'busSends'
        | 'recordingTracks'
      >
    >
  ) => void;
  onUpdateChannelDsp: (channelId: string, nextDsp: ChannelDspState) => void;
  onEnhanceVoice: (channelId: string, preset: EnhanceVoicePreset) => void;
  onUpdateBus: (busId: AudioBusId, patch: Partial<Pick<AudioBusUiState, 'volumeDb' | 'muted'>>) => void;
  onChangeMeterDecay: (dbPerSec: number) => void;
  onRenameChannel?: (channelId: string, name: string) => void;
}

const ALL_BUS_IDS: AudioBusId[] = ['master', 'mic', 'music', 'media', 'aux1', 'aux2'];

function EqCurveSvg({ dsp, sampleRate }: { dsp: ChannelDspState; sampleRate: number }) {
  const pathD = useMemo(() => {
    const pts = computeEqCurvePoints(dsp.eq.bands, sampleRate, 72);
    const w = 440;
    const h = 110;
    const minLog = Math.log10(20);
    const maxLog = Math.log10(20000);
    return pts
      .map((p, idx) => {
        const x = ((Math.log10(Math.max(20, p.frequency)) - minLog) / (maxLog - minLog)) * w;
        const y = h / 2 - (Math.max(-18, Math.min(18, p.gainDb)) / 18) * (h / 2 - 8);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [dsp.eq.bands, sampleRate]);

  return (
    <div className="bg-[#080B10] border border-white/10 p-2">
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1">
        <span>20 Hz</span>
        <span>100 Hz</span>
        <span>1 kHz</span>
        <span>5 kHz</span>
        <span>20 kHz</span>
      </div>
      <svg viewBox="0 0 440 110" className="w-full h-[110px] block">
        <line x1="0" y1="55" x2="440" y2="55" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        <line x1="0" y1="27" x2="440" y2="27" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
        <line x1="0" y1="83" x2="440" y2="83" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
        <path
          d={pathD}
          fill="none"
          stroke={dsp.eq.enabled && !dsp.enhancementBypassed ? '#38bdf8' : '#64748b'}
          strokeWidth="2.2"
        />
      </svg>
    </div>
  );
}

export function AudioWorkspaceModal({
  open,
  initialChannelId,
  initialTab = 'enhance',
  channels,
  buses,
  meterDecayDbPerSec,
  sampleRate,
  latencyMs,
  feedbackWarnings,
  onClose,
  onUpdateChannel,
  onUpdateChannelDsp,
  onEnhanceVoice,
  onUpdateBus,
  onChangeMeterDecay,
  onRenameChannel,
}: AudioWorkspaceModalProps) {
  const [selectedId, setSelectedId] = useState<string | null>(initialChannelId ?? null);
  const [tab, setTab] = useState<'enhance' | 'filters' | 'routing' | 'buses'>(initialTab);
  const [voicePreset, setVoicePreset] = useState<EnhanceVoicePreset>('broadcast');

  if (!open) return null;

  const activeChannel =
    channels.find((c) => c.id === selectedId) ??
    channels.find((c) => c.id === initialChannelId) ??
    channels[0] ??
    null;
  const dsp = activeChannel?.dsp ?? createDefaultChannelDsp();

  const patchDsp = (partial: Partial<ChannelDspState>) => {
    if (!activeChannel) return;
    onUpdateChannelDsp(activeChannel.id, { ...dsp, ...partial });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-[980px] max-h-[88vh] bg-[#0F131A] border border-white/15 flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#0B0E14] border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-sky-400 shrink-0" />
            <h2 className="text-[13px] font-semibold tracking-wide uppercase">
              Audio Mixer &amp; Processing Workspace
            </h2>
            <span className="text-[10.5px] font-mono text-slate-400 border border-white/10 px-1.5 py-0.5">
              {sampleRate / 1000} kHz · {latencyMs.toFixed(1)} ms
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-7 w-7 border border-white/10 hover:bg-white/10 inline-flex items-center justify-center text-slate-300"
            title="Close audio workspace"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Feedback warnings */}
        {feedbackWarnings.length > 0 && (
          <div className="px-4 py-1.5 bg-amber-500/15 border-b border-amber-500/40 text-amber-200 text-[11px] flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{feedbackWarnings[0]}</span>
          </div>
        )}

        {/* Navigation tabs */}
        <div className="flex items-center border-b border-white/10 bg-[#0B0E14] px-2">
          {(
            [
              { id: 'enhance', label: 'Enhance Voice' },
              { id: 'filters', label: 'Filters & EQ' },
              { id: 'routing', label: 'Routing & Sync' },
              { id: 'buses', label: 'Audio Buses (6)' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-2 text-[11.5px] font-semibold border-b-2 transition-colors ${
                tab === item.id
                  ? 'border-sky-400 text-sky-300 bg-white/[0.03]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)]">
          {/* Channel List Rail */}
          <div className="border-r border-white/10 bg-[#0B0E14] overflow-y-auto p-2 space-y-1">
            <div className="text-[10px] font-mono uppercase text-slate-500 px-1 pb-1">
              Channels ({channels.length})
            </div>
            {channels.length === 0 ? (
              <div className="text-[11px] text-slate-500 px-1 py-2">
                No active audio channels. Connect a microphone or load a media input with audio.
              </div>
            ) : (
              channels.map((ch) => {
                const isSel = activeChannel?.id === ch.id;
                const peakPct = Math.round(dbToMeterPercent(Math.max(ch.peakLeftDb ?? -96, ch.peakRightDb ?? -96)));
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setSelectedId(ch.id)}
                    className={`w-full text-left px-2 py-2 border transition-colors ${
                      isSel
                        ? 'bg-sky-500/15 border-sky-400/70 text-white'
                        : 'bg-[#11161F] border-white/[0.06] text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11.5px] font-semibold truncate">{ch.label}</span>
                      <span className="text-[9.5px] font-mono text-slate-400">
                        {ch.muted ? 'M' : ch.solo ? 'S' : formatDb(ch.volumeDb ?? 0, false)}
                      </span>
                    </div>
                    <div className="mt-1 h-1 bg-[#080B10] overflow-hidden">
                      <div
                        className={`h-full ${ch.clipLeft || ch.clipRight ? 'bg-red-500' : peakPct > 80 ? 'bg-amber-400' : 'bg-emerald-500'}`}
                        style={{ width: `${peakPct}%` }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Active panel */}
          <div className="overflow-y-auto p-4 space-y-4">
            {tab === 'buses' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold">Independent Broadcast Audio Buses</span>
                  <label className="flex items-center gap-2 text-[11px] text-slate-400">
                    <span>Meter Decay</span>
                    <select
                      value={meterDecayDbPerSec}
                      onChange={(e) => onChangeMeterDecay(Number(e.target.value))}
                      className="bg-[#0B0E14] border border-white/15 px-2 py-1 text-[11px] text-slate-200"
                    >
                      <option value={12}>Slow (12 dB/s)</option>
                      <option value={24}>Broadcast (24 dB/s)</option>
                      <option value={42}>Fast (42 dB/s)</option>
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {buses.map((bus) => {
                    const pL = Math.round(dbToMeterPercent(bus.peakLeftDb));
                    const pR = Math.round(dbToMeterPercent(bus.peakRightDb));
                    return (
                      <div key={bus.id} className="bg-[#0B0E14] border border-white/10 p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[12px] font-semibold">{bus.label}</span>
                          <span className="font-mono text-[10.5px] text-slate-300">
                            {formatDb(bus.volumeDb, bus.muted)}
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="h-1.5 bg-[#151A24] overflow-hidden">
                            <div
                              className={`h-full ${bus.clipLeft ? 'bg-red-500' : 'bg-emerald-500'}`}
                              style={{ width: `${pL}%` }}
                            />
                          </div>
                          <div className="h-1.5 bg-[#151A24] overflow-hidden">
                            <div
                              className={`h-full ${bus.clipRight ? 'bg-red-500' : 'bg-emerald-500'}`}
                              style={{ width: `${pR}%` }}
                            />
                          </div>
                        </div>
                        <input
                          type="range"
                          min={-48}
                          max={12}
                          step={0.5}
                          value={Math.max(-48, bus.volumeDb)}
                          onChange={(e) => onUpdateBus(bus.id, { volumeDb: Number(e.target.value) })}
                          className="w-full accent-sky-400"
                        />
                        <button
                          type="button"
                          onClick={() => onUpdateBus(bus.id, { muted: !bus.muted })}
                          className={`w-full h-7 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 border ${
                            bus.muted
                              ? 'bg-red-600 border-red-500 text-white'
                              : 'bg-white/[0.06] border-white/10 text-slate-200 hover:bg-white/10'
                          }`}
                        >
                          {bus.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                          <span>{bus.muted ? 'Muted' : 'Active'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : !activeChannel ? (
              <div className="text-[12px] text-slate-400 py-8 text-center">
                Select or connect an audio input to configure processing, routing, and sync.
              </div>
            ) : tab === 'enhance' ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold">{activeChannel.label}</div>
                    <div className="text-[11px] text-slate-400">
                      Analyzes incoming audio samples, applies rumble suppression, voice EQ, de-essing, compression, and safety limiting.
                    </div>
                  </div>
                  {onRenameChannel && (
                    <input
                      type="text"
                      value={activeChannel.label}
                      onChange={(e) => onRenameChannel(activeChannel.id, e.target.value)}
                      aria-label="Channel name"
                      className="h-7 px-2 bg-[#0B0E14] border border-white/15 text-[11px] text-slate-100 w-44"
                    />
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'natural', title: 'Natural Voice', desc: 'Gentle clarity, transparent dynamics' },
                      { id: 'broadcast', title: 'Broadcast Voice', desc: 'Balanced church/podcast speech' },
                      { id: 'studio', title: 'Studio Voice', desc: 'Polished presence and tight control' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setVoicePreset(p.id)}
                      className={`p-3 border text-left transition-colors ${
                        voicePreset === p.id
                          ? 'border-sky-400 bg-sky-500/15'
                          : 'border-white/10 bg-[#0B0E14] hover:border-white/25'
                      }`}
                    >
                      <div className="text-[12px] font-semibold">{p.title}</div>
                      <div className="text-[10.5px] text-slate-400 mt-0.5">{p.desc}</div>
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onEnhanceVoice(activeChannel.id, voicePreset)}
                    className="h-9 px-4 bg-sky-600 hover:bg-sky-500 text-white text-[12px] font-semibold inline-flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>ENHANCE VOICE</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => patchDsp({ enhancementBypassed: !dsp.enhancementBypassed })}
                    className={`h-9 px-3 border text-[11.5px] font-semibold ${
                      dsp.enhancementBypassed
                        ? 'bg-amber-600 border-amber-500 text-white'
                        : 'bg-white/[0.06] border-white/15 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {dsp.enhancementBypassed ? 'Bypassed (Click to Enable)' : 'Bypass Chain'}
                  </button>
                </div>

                {dsp.lastAnalysisSummary && (
                  <div className="p-2.5 bg-[#0B0E14] border border-emerald-500/30 text-[11px] font-mono text-emerald-300">
                    {dsp.lastAnalysisSummary}
                  </div>
                )}

                <EqCurveSvg dsp={dsp} sampleRate={sampleRate} />
              </div>
            ) : tab === 'filters' ? (
              <div className="space-y-3">
                {/* Input Gain + Noise Suppression + De-esser */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <div className="bg-[#0B0E14] border border-white/10 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold">Input Gain Trim</span>
                      <span className="font-mono text-sky-300">{formatDb(dsp.inputGainDb)}</span>
                    </div>
                    <input
                      type="range"
                      min={-24}
                      max={24}
                      step={0.5}
                      value={dsp.inputGainDb}
                      onChange={(e) => patchDsp({ inputGainDb: Number(e.target.value) })}
                      className="w-full accent-sky-400"
                    />
                  </div>

                  <div className="bg-[#0B0E14] border border-white/10 p-2.5 space-y-1.5">
                    <label className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold">Noise Suppress (HPF)</span>
                      <input
                        type="checkbox"
                        checked={dsp.noiseSuppression.enabled}
                        onChange={(e) =>
                          patchDsp({
                            noiseSuppression: { ...dsp.noiseSuppression, enabled: e.target.checked },
                          })
                        }
                      />
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={dsp.noiseSuppression.strength}
                      onChange={(e) =>
                        patchDsp({
                          noiseSuppression: { ...dsp.noiseSuppression, strength: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-sky-400"
                    />
                    <div className="text-[9.5px] text-slate-500">
                      Strength {Math.round(dsp.noiseSuppression.strength * 100)}% · RNNoise native addon optional
                    </div>
                  </div>

                  <div className="bg-[#0B0E14] border border-white/10 p-2.5 space-y-1.5">
                    <label className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold">De-esser ({dsp.deEsser.frequency} Hz)</span>
                      <input
                        type="checkbox"
                        checked={dsp.deEsser.enabled}
                        onChange={(e) =>
                          patchDsp({ deEsser: { ...dsp.deEsser, enabled: e.target.checked } })
                        }
                      />
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={15}
                      step={0.5}
                      value={dsp.deEsser.reductionDb}
                      onChange={(e) =>
                        patchDsp({ deEsser: { ...dsp.deEsser, reductionDb: Number(e.target.value) } })
                      }
                      className="w-full accent-sky-400"
                    />
                    <div className="text-[9.5px] text-slate-500 font-mono">
                      Cut -{dsp.deEsser.reductionDb.toFixed(1)} dB
                    </div>
                  </div>
                </div>

                {/* Parametric EQ */}
                <div className="bg-[#0B0E14] border border-white/10 p-3 space-y-2">
                  <label className="flex items-center justify-between text-[11.5px]">
                    <span className="font-semibold">5-Band Parametric EQ</span>
                    <input
                      type="checkbox"
                      checked={dsp.eq.enabled}
                      onChange={(e) => patchDsp({ eq: { ...dsp.eq, enabled: e.target.checked } })}
                    />
                  </label>
                  <EqCurveSvg dsp={dsp} sampleRate={sampleRate} />
                  <div className="grid grid-cols-5 gap-2">
                    {dsp.eq.bands.map((band, idx) => (
                      <div key={band.id} className="bg-[#121721] border border-white/[0.06] p-2 space-y-1">
                        <div className="text-[9.5px] font-mono text-slate-400 flex justify-between">
                          <span>{band.type === 'lowshelf' ? 'LOW' : band.type === 'highshelf' ? 'HIGH' : `B${idx}`}</span>
                          <span>{band.gainDb >= 0 ? '+' : ''}{band.gainDb.toFixed(1)}</span>
                        </div>
                        <input
                          type="range"
                          min={-15}
                          max={15}
                          step={0.5}
                          value={band.gainDb}
                          onChange={(e) => {
                            const nextBands = dsp.eq.bands.map((b, bi) =>
                              bi === idx ? { ...b, gainDb: Number(e.target.value) } : b
                            );
                            patchDsp({ eq: { ...dsp.eq, bands: nextBands } });
                          }}
                          className="w-full accent-sky-400"
                        />
                        <input
                          type="number"
                          min={20}
                          max={18000}
                          value={band.frequency}
                          onChange={(e) => {
                            const nextBands = dsp.eq.bands.map((b, bi) =>
                              bi === idx ? { ...b, frequency: Number(e.target.value) || b.frequency } : b
                            );
                            patchDsp({ eq: { ...dsp.eq, bands: nextBands } });
                          }}
                          className="w-full bg-[#080B10] border border-white/10 px-1 py-0.5 text-[9.5px] font-mono text-slate-200"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Compressor & Limiter */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div className="bg-[#0B0E14] border border-white/10 p-2.5 space-y-2">
                    <label className="flex items-center justify-between text-[11.5px]">
                      <span className="font-semibold">Compressor</span>
                      <input
                        type="checkbox"
                        checked={dsp.compressor.enabled}
                        onChange={(e) =>
                          patchDsp({ compressor: { ...dsp.compressor, enabled: e.target.checked } })
                        }
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-400">
                      <label>
                        Threshold ({dsp.compressor.thresholdDb} dB)
                        <input
                          type="range" min={-48} max={0} step={1}
                          value={dsp.compressor.thresholdDb}
                          onChange={(e) => patchDsp({ compressor: { ...dsp.compressor, thresholdDb: Number(e.target.value) } })}
                          className="w-full accent-sky-400"
                        />
                      </label>
                      <label>
                        Ratio ({dsp.compressor.ratio.toFixed(1)}:1)
                        <input
                          type="range" min={1} max={12} step={0.5}
                          value={dsp.compressor.ratio}
                          onChange={(e) => patchDsp({ compressor: { ...dsp.compressor, ratio: Number(e.target.value) } })}
                          className="w-full accent-sky-400"
                        />
                      </label>
                      <label>
                        Makeup (+{dsp.compressor.makeupGainDb.toFixed(1)} dB)
                        <input
                          type="range" min={0} max={15} step={0.5}
                          value={dsp.compressor.makeupGainDb}
                          onChange={(e) => patchDsp({ compressor: { ...dsp.compressor, makeupGainDb: Number(e.target.value) } })}
                          className="w-full accent-sky-400"
                        />
                      </label>
                      <label>
                        Attack ({dsp.compressor.attackMs} ms)
                        <input
                          type="range" min={1} max={80} step={1}
                          value={dsp.compressor.attackMs}
                          onChange={(e) => patchDsp({ compressor: { ...dsp.compressor, attackMs: Number(e.target.value) } })}
                          className="w-full accent-sky-400"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="bg-[#0B0E14] border border-white/10 p-2.5 space-y-2">
                    <label className="flex items-center justify-between text-[11.5px]">
                      <span className="font-semibold">Brickwall Safety Limiter</span>
                      <input
                        type="checkbox"
                        checked={dsp.limiter.enabled}
                        onChange={(e) =>
                          patchDsp({ limiter: { ...dsp.limiter, enabled: e.target.checked } })
                        }
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-400">
                      <label>
                        Ceiling ({dsp.limiter.ceilingDb.toFixed(1)} dBFS)
                        <input
                          type="range" min={-12} max={0} step={0.5}
                          value={dsp.limiter.ceilingDb}
                          onChange={(e) => patchDsp({ limiter: { ...dsp.limiter, ceilingDb: Number(e.target.value) } })}
                          className="w-full accent-red-400"
                        />
                      </label>
                      <label>
                        Release ({dsp.limiter.releaseMs} ms)
                        <input
                          type="range" min={10} max={300} step={10}
                          value={dsp.limiter.releaseMs}
                          onChange={(e) => patchDsp({ limiter: { ...dsp.limiter, releaseMs: Number(e.target.value) } })}
                          className="w-full accent-sky-400"
                        />
                      </label>
                    </div>
                    <div className="text-[10px] text-slate-500 pt-1">
                      Note: Downward Expander &amp; Noise Gate run in the headless Node/PCM engine (`server/engine/audio`). Native RNNoise/WASAPI/ASIO require Windows C++ addons.
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* Routing & Sync */
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="bg-[#0B0E14] border border-white/10 p-3 space-y-2">
                    <div className="text-[11.5px] font-semibold">Audio Monitoring Mode</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'output-only', label: 'Output Only' },
                          { id: 'monitor-only', label: 'Monitor Only' },
                          { id: 'monitor-and-output', label: 'Monitor + Output' },
                          { id: 'off', label: 'Disabled' },
                        ] as Array<{ id: AudioMonitorMode; label: string }>
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onUpdateChannel(activeChannel.id, { monitorMode: m.id })}
                          className={`h-8 text-[11px] font-semibold border ${
                            (activeChannel.monitorMode ?? 'output-only') === m.id
                              ? 'bg-sky-600 border-sky-400 text-white'
                              : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bg-[#0B0E14] border border-white/10 p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="font-semibold">Audio Sync Offset (Lip Sync)</span>
                      <span className="font-mono text-sky-300">
                        {activeChannel.syncOffsetMs ?? 0} ms
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={500}
                      step={5}
                      value={Math.max(0, activeChannel.syncOffsetMs ?? 0)}
                      onChange={(e) =>
                        onUpdateChannel(activeChannel.id, { syncOffsetMs: Number(e.target.value) })
                      }
                      className="w-full accent-sky-400"
                    />
                    <div className="text-[10px] text-slate-500">
                      Positive delay runs directly through Web Audio DelayNode. Negative offsets require delaying video in the compositor.
                    </div>
                  </div>
                </div>

                <div className="bg-[#0B0E14] border border-white/10 p-3 space-y-2">
                  <div className="text-[11.5px] font-semibold">Bus Assignment</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_BUS_IDS.map((busId) => {
                      const active = (activeChannel.busSends ?? []).includes(busId);
                      return (
                        <button
                          key={busId}
                          type="button"
                          onClick={() => {
                            const curr = activeChannel.busSends ?? [];
                            const next = active ? curr.filter((b) => b !== busId) : [...curr, busId];
                            onUpdateChannel(activeChannel.id, { busSends: next });
                          }}
                          className={`px-3 h-7 text-[11px] font-mono uppercase border ${
                            active
                              ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                              : 'bg-white/[0.04] border-white/10 text-slate-400 hover:bg-white/10'
                          }`}
                        >
                          {busId}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-[#0B0E14] border border-white/10 p-3 space-y-2">
                  <div className="text-[11.5px] font-semibold">Recording Track Assignment (1–6)</div>
                  <div className="flex flex-wrap gap-1.5">
                    {[1, 2, 3, 4, 5, 6].map((track) => {
                      const active = (activeChannel.recordingTracks ?? [1]).includes(track);
                      return (
                        <button
                          key={track}
                          type="button"
                          onClick={() => {
                            const curr = activeChannel.recordingTracks ?? [1];
                            const next = active
                              ? curr.filter((t) => t !== track)
                              : [...curr, track].sort((a, b) => a - b);
                            onUpdateChannel(activeChannel.id, { recordingTracks: next });
                          }}
                          className={`w-10 h-7 text-[11px] font-mono border ${
                            active
                              ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                              : 'bg-white/[0.04] border-white/10 text-slate-400 hover:bg-white/10'
                          }`}
                        >
                          T{track}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
