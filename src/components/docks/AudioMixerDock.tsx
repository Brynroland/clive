import { useState } from 'react';
import {
  Camera,
  Film,
  Headphones,
  Mic,
  MicOff,
  Monitor,
  Plus,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AudioChannelKind, AudioChannelState } from '../../types/broadcast';
import { AudioInputDeviceOption } from '../../hooks/useAudioAnalyser';

interface AudioMixerDockProps {
  channels: AudioChannelState[];
  masterMuted: boolean;
  masterGain: number;
  masterMonitor: boolean;
  masterLevelLeft: number;
  masterLevelRight: number;
  audioError: string | null;
  availableDevices: AudioInputDeviceOption[];
  onRefreshDevices: () => Promise<void>;
  onAddMicInput: (deviceId?: string, label?: string) => Promise<void>;
  onRemoveChannel: (id: string) => void;
  onUpdateChannel: (
    id: string,
    patch: Partial<
      Pick<
        AudioChannelState,
        'gain' | 'pan' | 'muted' | 'solo' | 'playInProgram' | 'audioFollowVideo' | 'monitorLocal'
      >
    >
  ) => void;
  onToggleMasterMute: () => void;
  onChangeMasterGain: (gain: number) => void;
  onToggleMasterMonitor: () => void;
}

function formatDb(gain: number, muted: boolean): string {
  if (muted || gain <= 0.005) return '-∞ dB';
  const db = 20 * Math.log10(gain);
  const sign = db > 0.05 ? '+' : '';
  return `${sign}${db.toFixed(1)} dB`;
}

function getMeterColor(pct: number): string {
  if (pct > 85) return 'bg-red-500';
  if (pct > 65) return 'bg-blue-400';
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
  masterMuted,
  masterGain,
  masterMonitor,
  masterLevelLeft,
  masterLevelRight,
  audioError,
  availableDevices,
  onRefreshDevices,
  onAddMicInput,
  onRemoveChannel,
  onUpdateChannel,
  onToggleMasterMute,
  onChangeMasterGain,
  onToggleMasterMonitor,
}: AudioMixerDockProps) {
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const anySolo = channels.some((c) => c.solo);

  const masterLPct = Math.round(Math.min(100, masterLevelLeft * 100));
  const masterRPct = Math.round(Math.min(100, masterLevelRight * 100));

  const handleAddSelected = () => {
    const dev = availableDevices.find((d) => d.deviceId === selectedDeviceId);
    void onAddMicInput(dev?.deviceId, dev?.label?.slice(0, 22)).catch(() => undefined);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_270px] gap-3 items-stretch">
      {/* Left: Horizontal Channel Strips for all mics, line-ins & audio-bearing video/cam inputs */}
      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-slate-200 whitespace-nowrap">
              Audio Inputs &amp; Mixer ({channels.length})
            </span>
            {anySolo && (
              <span className="font-mono text-[10px] font-semibold text-amber-400">
                SOLO ACTIVE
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
              className="h-6 px-2 rounded bg-[#0B0E14] border border-white/10 text-[10.5px] text-slate-200 max-w-[175px]"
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
              className="h-6 w-6 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 inline-flex items-center justify-center"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={handleAddSelected}
              className="h-6 px-2.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              <span>Add Audio</span>
            </button>
          </div>
        </div>

        <div className="flex items-stretch gap-2 overflow-x-auto studio-scroll pb-1 min-h-[126px]">
          {channels.length === 0 ? (
            <div className="flex-1 bg-[#0B0E14] border border-dashed border-white/[0.12] rounded-md px-4 flex items-center justify-between gap-4">
              <div className="text-[12px] text-slate-400">
                No audio inputs active yet. Add a microphone/line-in above, or load a video, webcam, or screen share with audio — it will appear here automatically.
              </div>
              <button
                type="button"
                onClick={handleAddSelected}
                className="h-8 px-3 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Connect Mic</span>
              </button>
            </div>
          ) : (
            channels.map((ch) => {
              const peakPct = Math.round(Math.min(100, Math.max(ch.levelLeft, ch.levelRight) * 100));
              const isCameraSource = Boolean(ch.cameraId);
              const isOnPgm =
                !ch.muted &&
                !masterMuted &&
                (!anySolo || ch.solo) &&
                ch.playInProgram &&
                (!ch.audioFollowVideo || ch.isActiveOnProgram !== false);
              const panLabel =
                Math.abs(ch.pan) < 0.08
                  ? 'C'
                  : ch.pan < 0
                  ? `L${Math.round(Math.abs(ch.pan) * 100)}`
                  : `R${Math.round(ch.pan * 100)}`;

              return (
                <div
                  key={ch.id}
                  className={`w-[162px] shrink-0 bg-[#0B0E14] border rounded-md p-2 flex flex-col justify-between gap-1.5 transition-colors ${
                    ch.muted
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
                      <span
                        className="text-[11px] font-semibold text-slate-100 truncate"
                        title={ch.label}
                      >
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

                  {/* Meter + dB */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[9.5px] font-mono tabular-nums">
                      <span
                        className={
                          ch.muted
                            ? 'text-red-400 font-semibold'
                            : isOnPgm
                            ? 'text-emerald-400 font-semibold'
                            : 'text-slate-500'
                        }
                      >
                        {ch.muted ? 'MUTED' : isOnPgm ? 'IN PGM' : ch.audioFollowVideo ? 'AFV STBY' : 'OFF PGM'}
                      </span>
                      <span className="text-slate-300">{formatDb(ch.gain, ch.muted)}</span>
                    </div>
                    <div className="h-1.5 bg-[#131720] rounded-sm overflow-hidden flex gap-px">
                      <div className="flex-1 bg-[#131720] overflow-hidden">
                        <div
                          className={`h-full transition-[width] duration-75 ${getMeterColor(
                            Math.round(ch.levelLeft * 100)
                          )}`}
                          style={{ width: `${Math.round(ch.levelLeft * 100)}%` }}
                        />
                      </div>
                      <div className="flex-1 bg-[#131720] overflow-hidden">
                        <div
                          className={`h-full transition-[width] duration-75 ${getMeterColor(peakPct)}`}
                          style={{ width: `${Math.round(ch.levelRight * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Volume + Pan sliders */}
                  <div className="space-y-1">
                    <label className="flex items-center gap-1.5 text-[9.5px] text-slate-400">
                      <span className="w-6 shrink-0">Vol</span>
                      <input
                        type="range"
                        min={0}
                        max={1.5}
                        step={0.02}
                        value={ch.gain}
                        onChange={(e) => onUpdateChannel(ch.id, { gain: Number(e.target.value) })}
                        className="flex-1 accent-blue-500 min-w-0 h-1"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-[9.5px] text-slate-400">
                      <span className="w-6 shrink-0 font-mono">{panLabel}</span>
                      <input
                        type="range"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={ch.pan}
                        onChange={(e) => onUpdateChannel(ch.id, { pan: Number(e.target.value) })}
                        className="flex-1 accent-slate-400 min-w-0 h-1"
                      />
                    </label>
                  </div>

                  {/* Standard Broadcast Channel Buttons */}
                  <div className={`grid gap-1 ${isCameraSource ? 'grid-cols-5' : 'grid-cols-4'}`}>
                    <button
                      type="button"
                      onClick={() => onUpdateChannel(ch.id, { muted: !ch.muted })}
                      title="Mute channel"
                      className={`h-6 rounded text-[9.5px] font-mono font-semibold transition-colors ${
                        ch.muted
                          ? 'bg-red-600 text-white'
                          : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
                      }`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateChannel(ch.id, { solo: !ch.solo })}
                      title="Solo channel"
                      className={`h-6 rounded text-[9.5px] font-mono font-semibold transition-colors ${
                        ch.solo
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
                      }`}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateChannel(ch.id, { playInProgram: !ch.playInProgram })
                      }
                      title="Play in Program (send to stream & recording)"
                      className={`h-6 rounded text-[9.5px] font-mono font-semibold transition-colors ${
                        ch.playInProgram
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white/[0.06] text-slate-400 hover:bg-white/[0.12]'
                      }`}
                    >
                      PGM
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateChannel(ch.id, { monitorLocal: !ch.monitorLocal })
                      }
                      title="Monitor in local speakers/headphones"
                      className={`h-6 rounded text-[9.5px] font-mono font-semibold transition-colors ${
                        ch.monitorLocal
                          ? 'bg-blue-600 text-white'
                          : 'bg-white/[0.06] text-slate-400 hover:bg-white/[0.12]'
                      }`}
                    >
                      MON
                    </button>
                    {isCameraSource && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateChannel(ch.id, { audioFollowVideo: !ch.audioFollowVideo })
                        }
                        title="Audio Follow Video (play only when camera is live on Program)"
                        className={`h-6 rounded text-[9.5px] font-mono font-semibold transition-colors ${
                          ch.audioFollowVideo
                            ? 'bg-violet-600 text-white'
                            : 'bg-white/[0.06] text-slate-400 hover:bg-white/[0.12]'
                        }`}
                      >
                        AFV
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right: Pinned Master Program Output Bus */}
      <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-2.5 flex flex-col justify-between gap-2 lg:border-l-blue-500/40">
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
            <div className="h-2 bg-[#131720] rounded-sm overflow-hidden">
              <div
                className={`h-full transition-[width] duration-75 ${getMeterColor(masterLPct)}`}
                style={{ width: `${masterLPct}%` }}
              />
            </div>
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>PGM Right</span>
              <span className="font-mono tabular-nums">{masterRPct}%</span>
            </div>
            <div className="h-2 bg-[#131720] rounded-sm overflow-hidden">
              <div
                className={`h-full transition-[width] duration-75 ${getMeterColor(masterRPct)}`}
                style={{ width: `${masterRPct}%` }}
              />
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
            className={`h-8 rounded inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold transition-colors ${
              masterMuted
                ? 'bg-red-600 text-white'
                : 'bg-white/[0.08] hover:bg-white/[0.15] text-slate-100'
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
            className={`h-8 rounded inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold transition-colors ${
              masterMonitor
                ? 'bg-blue-600 text-white'
                : 'bg-white/[0.08] hover:bg-white/[0.15] text-slate-200'
            }`}
          >
            {masterMonitor ? (
              <Headphones className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span>{masterMonitor ? 'Mon On' : 'Monitor'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
