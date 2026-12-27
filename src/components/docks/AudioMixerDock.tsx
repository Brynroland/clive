import { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Film,
  Headphones,
  Mic,
  MicOff,
  Monitor,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AudioChannelKind, AudioChannelState } from '../../types/broadcast';
import { AudioInputDeviceOption, type AudioBusUiState } from '../../hooks/useAudioAnalyser';
import { AudioWorkspaceModal } from '../audio/AudioWorkspaceModal';
import {
  dbToFaderPos,
  dbToMeterPercent,
  faderPosToDb,
  type AudioBusId,
  type ChannelDspState,
  type EnhanceVoicePreset,
} from '../../utils/audioDsp';

interface AudioMixerDockProps {
  channels: AudioChannelState[];
  buses?: AudioBusUiState[];
  masterMuted: boolean;
  masterGain: number;
  masterMonitor: boolean;
  masterLevelLeft: number;
  masterLevelRight: number;
  meterDecayDbPerSec?: number;
  sampleRate?: number;
  latencyMs?: number;
  feedbackWarnings?: string[];
  audioError: string | null;
  availableDevices: AudioInputDeviceOption[];
  onRefreshDevices: () => Promise<void>;
  onAddMicInput: (deviceId?: string, label?: string) => Promise<void>;
  onRemoveChannel: (id: string) => void;
  onRenameChannel?: (id: string, name: string) => void;
  onUpdateChannel: (
    id: string,
    patch: Partial<
      Pick<
        AudioChannelState,
        | 'gain'
        | 'volumeDb'
        | 'pan'
        | 'muted'
        | 'solo'
        | 'playInProgram'
        | 'audioFollowVideo'
        | 'monitorLocal'
        | 'monitorMode'
        | 'syncOffsetMs'
        | 'busSends'
        | 'recordingTracks'
      >
    >
  ) => void;
  onUpdateChannelDsp?: (id: string, dsp: ChannelDspState) => void;
  onEnhanceVoice?: (id: string, preset: EnhanceVoicePreset) => void;
  onUpdateBus?: (busId: AudioBusId, patch: Partial<Pick<AudioBusUiState, 'volumeDb' | 'muted'>>) => void;
  onChangeMeterDecay?: (dbPerSec: number) => void;
  onToggleMasterMute: () => void;
  onChangeMasterGain: (gain: number) => void;
  onToggleMasterMonitor: () => void;
}

function formatDb(gain: number, muted: boolean, volumeDb?: number): string {
  if (muted) return '-∞ dB';
  if (volumeDb !== undefined) {
    if (volumeDb <= -95) return '-∞ dB';
    return `${volumeDb > 0.05 ? '+' : ''}${volumeDb.toFixed(1)} dB`;
  }
  if (gain <= 0.005) return '-∞ dB';
  const db = 20 * Math.log10(gain);
  const sign = db > 0.05 ? '+' : '';
  return `${sign}${db.toFixed(1)} dB`;
}

function getMeterColor(pct: number, clipped?: boolean): string {
  if (clipped || pct >= 94) return 'bg-red-500';
  if (pct > 75) return 'bg-amber-400';
  return 'bg-emerald-500';
}

function ChannelIcon({ kind }: { kind: AudioChannelKind }) {
  if (kind === 'video') return <Film className="w-3.5 h-3.5 shrink-0 text-amber-400" />;
  if (kind === 'webcam') return <Camera className="w-3.5 h-3.5 shrink-0 text-cyan-400" />;
  if (kind === 'screen') return <Monitor className="w-3.5 h-3.5 shrink-0 text-violet-400" />;
  return <Mic className="w-3.5 h-3.5 shrink-0 text-emerald-400" />;
}

export function AudioMixerDock({
  channels,
  buses = [],
  masterMuted,
  masterGain,
  masterMonitor,
  masterLevelLeft,
  masterLevelRight,
  meterDecayDbPerSec = 24,
  sampleRate = 48000,
  latencyMs = 0,
  feedbackWarnings = [],
  audioError,
  availableDevices,
  onRefreshDevices,
  onAddMicInput,
  onRemoveChannel,
  onRenameChannel,
  onUpdateChannel,
  onUpdateChannelDsp,
  onEnhanceVoice,
  onUpdateBus,
  onChangeMeterDecay,
  onToggleMasterMute,
  onChangeMasterGain,
  onToggleMasterMonitor,
}: AudioMixerDockProps) {
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceChannelId, setWorkspaceChannelId] = useState<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'enhance' | 'filters' | 'routing' | 'buses'>('enhance');

  const anySolo = channels.some((c) => c.solo);
  const masterLPct = Math.round(Math.min(100, masterLevelLeft * 100));
  const masterRPct = Math.round(Math.min(100, masterLevelRight * 100));

  const openWorkspace = (channelId: string | null, tab: 'enhance' | 'filters' | 'routing' | 'buses') => {
    setWorkspaceChannelId(channelId);
    setWorkspaceTab(tab);
    setWorkspaceOpen(true);
  };

  const handleAddSelected = () => {
    const dev = availableDevices.find((d) => d.deviceId === selectedDeviceId);
    void onAddMicInput(dev?.deviceId, dev?.label?.slice(0, 22)).catch(() => undefined);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_270px] gap-3 items-stretch">
      {/* Left: Horizontal Broadcast Channel Strips */}
      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2 text-[11px] flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-slate-200 whitespace-nowrap">
              Audio Mixer ({channels.length})
            </span>
            {anySolo && (
              <span className="font-mono text-[10px] font-semibold text-amber-400">SOLO ACTIVE</span>
            )}
            {feedbackWarnings.length > 0 && (
              <span
                className="text-amber-300 inline-flex items-center gap-1 text-[10px] truncate max-w-[260px]"
                title={feedbackWarnings[0]}
              >
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span className="truncate">Feedback risk</span>
              </span>
            )}
            {audioError && (
              <span className="text-amber-300 truncate" title={audioError}>
                · {audioError}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <select
              aria-label="Choose audio input device"
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="h-6 px-2 bg-[#0B0E14] border border-white/10 text-[10.5px] text-slate-200 max-w-[165px]"
            >
              <option value="">Default Mic / Line In</option>
              {availableDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void onRefreshDevices()}
              title="Refresh connected audio devices"
              className="h-6 w-6 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-300 inline-flex items-center justify-center"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={handleAddSelected}
              className="h-6 px-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              <span>Add Audio</span>
            </button>
            {onUpdateChannelDsp && (
              <button
                type="button"
                onClick={() => openWorkspace(channels[0]?.id ?? null, 'buses')}
                title="Open expanded audio processing & routing workspace"
                className="h-6 px-2 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-sky-300 text-[10.5px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Workspace</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-stretch gap-2 overflow-x-auto studio-scroll pb-1 min-h-[140px]">
          {channels.length === 0 ? (
            <div className="flex-1 bg-[#0B0E14] border border-dashed border-white/[0.12] px-4 flex items-center justify-between gap-4">
              <div className="text-[12px] text-slate-400">
                No audio inputs active yet. Add a microphone/line-in above, or load a video, webcam, or screen share with audio — it will appear here automatically.
              </div>
              <button
                type="button"
                onClick={handleAddSelected}
                className="h-8 px-3 bg-emerald-600 hover:bg-emerald-500 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Connect Mic</span>
              </button>
            </div>
          ) : (
            channels.map((ch) => {
              const peakLDb = ch.peakLeftDb ?? (ch.levelLeft > 0 ? 20 * Math.log10(ch.levelLeft) : -96);
              const peakRDb = ch.peakRightDb ?? (ch.levelRight > 0 ? 20 * Math.log10(ch.levelRight) : -96);
              const leftPct = Math.round(dbToMeterPercent(peakLDb));
              const rightPct = Math.round(dbToMeterPercent(peakRDb));
              const holdLPct = Math.round(dbToMeterPercent(ch.peakHoldLeftDb ?? peakLDb));
              const holdRPct = Math.round(dbToMeterPercent(ch.peakHoldRightDb ?? peakRDb));
              const faderPos = ch.volumeDb !== undefined ? dbToFaderPos(ch.volumeDb) : dbToFaderPos(ch.gain > 0 ? 20 * Math.log10(ch.gain) : -96);
              const isCameraSource = Boolean(ch.cameraId);
              const isOnPgm =
                !ch.muted &&
                !masterMuted &&
                (!anySolo || ch.solo) &&
                ch.playInProgram &&
                (!ch.audioFollowVideo || ch.isActiveOnProgram !== false);
              const enhanced = Boolean(ch.dsp?.enhancementPreset && !ch.dsp?.enhancementBypassed);

              return (
                <div
                  key={ch.id}
                  className={`w-[178px] shrink-0 bg-[#0B0E14] border p-2 flex flex-col justify-between gap-1.5 ${
                    ch.clipLeft || ch.clipRight
                      ? 'border-red-500'
                      : ch.muted
                      ? 'border-red-500/40'
                      : ch.solo
                      ? 'border-amber-500/60'
                      : isOnPgm
                      ? 'border-emerald-500/40'
                      : 'border-white/[0.08]'
                  }`}
                >
                  {/* Header */}
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <ChannelIcon kind={ch.kind} />
                      <span className="text-[11px] font-semibold text-slate-100 truncate" title={ch.label}>
                        {ch.label}
                      </span>
                    </div>
                    {ch.removable && (
                      <button
                        type="button"
                        onClick={() => onRemoveChannel(ch.id)}
                        title={`Remove ${ch.label}`}
                        className="text-slate-500 hover:text-red-400 shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* Real Peak/RMS/Clip/Peak-Hold Stereo Meter + dB */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[9.5px] font-mono tabular-nums">
                      <span
                        className={
                          ch.clipLeft || ch.clipRight
                            ? 'text-red-400 font-bold'
                            : ch.muted
                            ? 'text-red-400 font-semibold'
                            : isOnPgm
                            ? 'text-emerald-400 font-semibold'
                            : 'text-slate-500'
                        }
                      >
                        {ch.clipLeft || ch.clipRight ? 'CLIP' : ch.muted ? 'MUTED' : isOnPgm ? 'IN PGM' : ch.audioFollowVideo ? 'AFV' : 'OFF'}
                      </span>
                      <span className="text-slate-200">{formatDb(ch.gain, ch.muted, ch.volumeDb)}</span>
                    </div>
                    <div className="space-y-0.5">
                      <div className="relative h-1.5 bg-[#131720] overflow-hidden">
                        <div
                          className={`h-full transition-[width] duration-75 ${getMeterColor(leftPct, ch.clipLeft)}`}
                          style={{ width: `${leftPct}%` }}
                        />
                        {holdLPct > 2 && (
                          <div className="absolute top-0 bottom-0 w-0.5 bg-white/80" style={{ left: `${Math.min(99, holdLPct)}%` }} />
                        )}
                      </div>
                      <div className="relative h-1.5 bg-[#131720] overflow-hidden">
                        <div
                          className={`h-full transition-[width] duration-75 ${getMeterColor(rightPct, ch.clipRight)}`}
                          style={{ width: `${rightPct}%` }}
                        />
                        {holdRPct > 2 && (
                          <div className="absolute top-0 bottom-0 w-0.5 bg-white/80" style={{ left: `${Math.min(99, holdRPct)}%` }} />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Logarithmic dB Fader */}
                  <label className="flex items-center gap-1.5 text-[9.5px] text-slate-400">
                    <span className="w-5 shrink-0 font-mono">dB</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={faderPos}
                      onChange={(e) => {
                        const db = faderPosToDb(Number(e.target.value));
                        onUpdateChannel(ch.id, { volumeDb: Number(db.toFixed(1)) });
                      }}
                      className="flex-1 accent-sky-500 min-w-0 h-1"
                    />
                  </label>

                  {/* Broadcast Channel Buttons */}
                  <div className={`grid gap-1 ${isCameraSource ? 'grid-cols-5' : 'grid-cols-4'}`}>
                    <button
                      type="button"
                      onClick={() => onUpdateChannel(ch.id, { muted: !ch.muted })}
                      title="Mute channel"
                      className={`h-6 text-[9.5px] font-mono font-semibold ${ch.muted ? 'bg-red-600 text-white' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'}`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateChannel(ch.id, { solo: !ch.solo })}
                      title="Solo channel"
                      className={`h-6 text-[9.5px] font-mono font-semibold ${ch.solo ? 'bg-amber-500 text-slate-950' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'}`}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateChannel(ch.id, { playInProgram: !ch.playInProgram })}
                      title="Send to Program"
                      className={`h-6 text-[9.5px] font-mono font-semibold ${ch.playInProgram ? 'bg-emerald-600 text-white' : 'bg-white/[0.06] text-slate-400 hover:bg-white/[0.12]'}`}
                    >
                      PGM
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateChannel(ch.id, { monitorLocal: !ch.monitorLocal })}
                      title="Monitor in local headphones/speakers"
                      className={`h-6 text-[9.5px] font-mono font-semibold ${ch.monitorLocal ? 'bg-blue-600 text-white' : 'bg-white/[0.06] text-slate-400 hover:bg-white/[0.12]'}`}
                    >
                      MON
                    </button>
                    {isCameraSource && (
                      <button
                        type="button"
                        onClick={() => onUpdateChannel(ch.id, { audioFollowVideo: !ch.audioFollowVideo })}
                        title="Audio Follow Video"
                        className={`h-6 text-[9.5px] font-mono font-semibold ${ch.audioFollowVideo ? 'bg-violet-600 text-white' : 'bg-white/[0.06] text-slate-400 hover:bg-white/[0.12]'}`}
                      >
                        AFV
                      </button>
                    )}
                  </div>

                  {/* FX / Route / Enhance Voice Row */}
                  {onUpdateChannelDsp && (
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => onEnhanceVoice?.(ch.id, 'broadcast')}
                        title="One-click ENHANCE VOICE (Broadcast preset)"
                        className={`h-5 text-[9px] font-mono font-semibold inline-flex items-center justify-center gap-0.5 border ${
                          enhanced
                            ? 'bg-sky-600/40 border-sky-400 text-sky-200'
                            : 'bg-white/[0.04] border-white/10 text-sky-300 hover:bg-white/10'
                        }`}
                      >
                        <Sparkles className="w-2.5 h-2.5" />
                        <span>FX</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openWorkspace(ch.id, 'filters')}
                        title="Open EQ, Compressor, De-esser & Limiter"
                        className="h-5 text-[9px] font-mono bg-white/[0.04] border border-white/10 text-slate-300 hover:bg-white/10"
                      >
                        EQ
                      </button>
                      <button
                        type="button"
                        onClick={() => openWorkspace(ch.id, 'routing')}
                        title="Open Routing Matrix, Tracks & Sync Offset"
                        className="h-5 text-[9px] font-mono bg-white/[0.04] border border-white/10 text-slate-300 hover:bg-white/10"
                      >
                        RTE
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right: Pinned Master Program Output Bus */}
      <div className="bg-[#0B0E14] border border-white/[0.08] p-2.5 flex flex-col justify-between gap-2 lg:border-l-blue-500/40">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold text-slate-100">Master Output Bus</span>
          <span className="font-mono text-[10.5px] tabular-nums text-slate-300">
            {formatDb(masterGain, masterMuted)}
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="space-y-0.5">
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>PGM Left</span>
              <span className="font-mono tabular-nums">{masterLPct}%</span>
            </div>
            <div className="h-2 bg-[#131720] overflow-hidden">
              <div className={`h-full transition-[width] duration-75 ${getMeterColor(masterLPct)}`} style={{ width: `${masterLPct}%` }} />
            </div>
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>PGM Right</span>
              <span className="font-mono tabular-nums">{masterRPct}%</span>
            </div>
            <div className="h-2 bg-[#131720] overflow-hidden">
              <div className={`h-full transition-[width] duration-75 ${getMeterColor(masterRPct)}`} style={{ width: `${masterRPct}%` }} />
            </div>
          </div>
        </div>

        <label className="flex items-center gap-2 text-[10.5px] text-slate-400">
          <span className="shrink-0">Master</span>
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.02}
            value={masterGain}
            onChange={(e) => onChangeMasterGain(Number(e.target.value))}
            className="flex-1 accent-blue-500 min-w-0"
          />
          <span className="font-mono tabular-nums w-9 text-right text-slate-200 shrink-0">
            {Math.round(masterGain * 100)}%
          </span>
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onToggleMasterMute}
            className={`h-8 inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold transition-colors ${
              masterMuted ? 'bg-red-600 text-white' : 'bg-white/[0.08] hover:bg-white/[0.15] text-slate-100'
            }`}
          >
            {masterMuted ? (
              <>
                <MicOff className="w-3.5 h-3.5" />
                <span>Muted</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5" />
                <span>Mute All</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleMasterMonitor}
            title="Monitor mixed audio in local speakers/headphones"
            className={`h-8 inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold transition-colors ${
              masterMonitor ? 'bg-blue-600 text-white' : 'bg-white/[0.08] hover:bg-white/[0.15] text-slate-200'
            }`}
          >
            {masterMonitor ? <Headphones className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{masterMonitor ? 'Mon On' : 'Monitor'}</span>
          </button>
        </div>
      </div>

      {onUpdateChannelDsp && onEnhanceVoice && onUpdateBus && onChangeMeterDecay && (
        <AudioWorkspaceModal
          open={workspaceOpen}
          initialChannelId={workspaceChannelId}
          initialTab={workspaceTab}
          channels={channels}
          buses={buses}
          meterDecayDbPerSec={meterDecayDbPerSec}
          sampleRate={sampleRate}
          latencyMs={latencyMs}
          feedbackWarnings={feedbackWarnings}
          onClose={() => setWorkspaceOpen(false)}
          onUpdateChannel={onUpdateChannel}
          onUpdateChannelDsp={onUpdateChannelDsp}
          onEnhanceVoice={onEnhanceVoice}
          onUpdateBus={onUpdateBus}
          onChangeMeterDecay={onChangeMeterDecay}
          onRenameChannel={onRenameChannel}
        />
      )}
    </div>
  );
}

