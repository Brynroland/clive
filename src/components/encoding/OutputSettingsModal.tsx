import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDrive,
  Loader2,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { formatBytes } from '../../utils/formatters';

type TabId = 'simple' | 'advanced' | 'info';
type VideoCodec = 'h264' | 'hevc' | 'av1';
type AudioCodec = 'aac' | 'opus' | 'pcm_s16le';
type EncoderPresetId = 'performance' | 'balanced' | 'quality' | 'max-quality' | 'custom';
type RateControlMode = 'cbr' | 'vbr' | 'cqp' | 'crf';
type OutputContainer = 'mkv' | 'mp4' | 'mov' | 'flv';

interface DetectedEncoderInfo {
  id: string;
  name: string;
  vendor: 'nvidia' | 'intel' | 'amd' | 'software';
  codec: VideoCodec;
  hardwareAccelerated: boolean;
  compiled: boolean;
  initSucceeded: boolean;
  initError: string | null;
  profiles: string[];
  maxResolution: string;
}

interface EncoderPresetDefinition {
  id: EncoderPresetId;
  label: string;
  description: string;
  x264Preset: string;
  nvencPreset: string;
  qsvPreset: string;
  amfQuality: string;
  rateControl: RateControlMode;
  crfOrQp: number;
  bitrateKbps1080p: number;
  bFrames: number;
  lookaheadFrames: number;
  profile: 'baseline' | 'main' | 'high';
  multipass: boolean;
}

interface DiskSpaceInfo {
  directory: string;
  writable: boolean;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  lowSpaceWarning: boolean;
  permissionError: string | null;
}

interface RecordingLibraryEntry {
  fileName: string;
  filePath: string;
  format: string;
  sizeBytes: number;
  durationSeconds: number;
  createdAt: string;
  videoCodec: string | null;
  audioCodec: string | null;
  resolution: string | null;
  playable: boolean;
}

interface SelectionCheckResult {
  selection: {
    encoderId: string;
    vendor: string;
    hardwareAccelerated: boolean;
    usedFallback: boolean;
    notice: string | null;
  };
  compatibility: {
    ok: boolean;
    reason: string | null;
    warnings: string[];
  };
}

interface AudioTrackState {
  trackIndex: number;
  enabled: boolean;
  label: string;
  sourceBus: 'master' | 'mic' | 'music' | 'media' | 'aux1' | 'aux2';
  codec: AudioCodec;
  sampleRate: 44100 | 48000;
  channels: 1 | 2;
  bitrateKbps: number;
}

interface OutputSettingsModalProps {
  open: boolean;
  onClose: () => void;
  defaultFormat?: 'mkv' | 'mp4' | 'mov';
  defaultFps?: 30 | 60;
}

const DEFAULT_AUDIO_TRACKS: AudioTrackState[] = [
  { trackIndex: 1, enabled: true, label: 'Master Broadcast Mix', sourceBus: 'master', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 192 },
  { trackIndex: 2, enabled: false, label: 'Microphones Isolated', sourceBus: 'mic', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 160 },
  { trackIndex: 3, enabled: false, label: 'Worship Music Bus', sourceBus: 'music', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 192 },
  { trackIndex: 4, enabled: false, label: 'Media Playback', sourceBus: 'media', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 160 },
  { trackIndex: 5, enabled: false, label: 'Aux 1', sourceBus: 'aux1', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 128 },
  { trackIndex: 6, enabled: false, label: 'Aux 2', sourceBus: 'aux2', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 128 },
];

export function OutputSettingsModal({
  open,
  onClose,
  defaultFormat = 'mkv',
  defaultFps = 30,
}: OutputSettingsModalProps) {
  const [tab, setTab] = useState<TabId>('simple');
  const [encoders, setEncoders] = useState<DetectedEncoderInfo[]>([]);
  const [ffmpegVersion, setFfmpegVersion] = useState('');
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [presets, setPresets] = useState<EncoderPresetDefinition[]>([]);
  const [disk, setDisk] = useState<DiskSpaceInfo | null>(null);
  const [library, setLibrary] = useState<RecordingLibraryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [probing, setProbing] = useState(false);
  const [remuxingFile, setRemuxingFile] = useState<string | null>(null);
  const [renamingFile, setRenamingFile] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Encoding configuration state
  const [preset, setPreset] = useState<EncoderPresetId>('balanced');
  const [container, setContainer] = useState<OutputContainer>(defaultFormat);
  const [codec, setCodec] = useState<VideoCodec>('h264');
  const [requestedEncoder, setRequestedEncoder] = useState('auto');
  const [fps, setFps] = useState<30 | 60>(defaultFps);
  const [resolution, setResolution] = useState<'1920x1080' | '1280x720'>('1920x1080');
  const [streamBitrateKbps, setStreamBitrateKbps] = useState(4500);
  const [rateControl, setRateControl] = useState<RateControlMode>('crf');
  const [bitrateKbps, setBitrateKbps] = useState(6500);
  const [qualityLevel, setQualityLevel] = useState(20);
  const [keyframeIntervalSeconds, setKeyframeIntervalSeconds] = useState(2);
  const [profile, setProfile] = useState<'baseline' | 'main' | 'high' | 'main10'>('high');
  const [bFrames, setBFrames] = useState(2);
  const [lookahead, setLookahead] = useState(false);
  const [lookaheadFrames, setLookaheadFrames] = useState(12);
  const [multipass, setMultipass] = useState(false);
  const [pixelFormat, setPixelFormat] = useState<'yuv420p' | 'nv12' | 'p010le'>('yuv420p');
  const [colorSpace, setColorSpace] = useState<'bt709' | 'bt601' | 'bt2020nc'>('bt709');
  const [colorRange, setColorRange] = useState<'tv' | 'pc'>('tv');
  const [audioTracks, setAudioTracks] = useState<AudioTrackState[]>(DEFAULT_AUDIO_TRACKS);
  const [selectionCheck, setSelectionCheck] = useState<SelectionCheckResult | null>(null);
  const [checkingSelection, setCheckingSelection] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setActionError(null);
    try {
      const [detRes, presetRes, libRes] = await Promise.all([
        fetch('/api/engine/encoding/detectors'),
        fetch('/api/engine/encoding/presets'),
        fetch('/api/engine/encoding/library'),
      ]);
      if (detRes.ok) {
        const det = await detRes.json();
        setEncoders(Array.isArray(det.encoders) ? det.encoders : []);
        setFfmpegVersion(det.ffmpegVersion || '');
        setCheckedAt(det.checkedAt || null);
      }
      if (presetRes.ok) {
        const pr = await presetRes.json();
        setPresets(Array.isArray(pr.presets) ? pr.presets : []);
      }
      if (libRes.ok) {
        const lib = await libRes.json();
        setLibrary(Array.isArray(lib.files) ? lib.files : []);
        setDisk(lib.disk || null);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to load encoding engine info.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadAll();
  }, [open, loadAll]);

  const handleRefreshProbe = async () => {
    setProbing(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await fetch('/api/engine/encoding/detectors/refresh', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Encoder probe failed.');
      setEncoders(Array.isArray(data.encoders) ? data.encoders : []);
      setFfmpegVersion(data.ffmpegVersion || '');
      setCheckedAt(data.checkedAt || null);
      const ready = (data.encoders || []).filter((e: DetectedEncoderInfo) => e.initSucceeded).length;
      setActionNotice(`Probe complete: ${ready} initialized encoder${ready === 1 ? '' : 's'} verified.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Encoder probe failed.');
    } finally {
      setProbing(false);
    }
  };

  const applyPreset = (id: EncoderPresetId) => {
    setPreset(id);
    const found = presets.find((p) => p.id === id);
    if (!found || id === 'custom') return;
    setRateControl(found.rateControl);
    setQualityLevel(found.crfOrQp);
    setBitrateKbps(found.bitrateKbps1080p);
    setBFrames(found.bFrames);
    setLookahead(found.lookaheadFrames > 0);
    setLookaheadFrames(found.lookaheadFrames);
    setProfile(found.profile);
    setMultipass(found.multipass);
  };

  const handleVerifyConfig = async () => {
    setCheckingSelection(true);
    setActionError(null);
    try {
      const [width, height] = resolution.split('x').map(Number);
      const enabledCodecs = audioTracks.filter((t) => t.enabled).map((t) => t.codec);
      const res = await fetch('/api/engine/encoding/select', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          container,
          audioCodecs: enabledCodecs.length > 0 ? enabledCodecs : ['aac'],
          video: {
            codec,
            requestedEncoder,
            preset,
            width,
            height,
            fps,
            rateControl,
            bitrateKbps,
            qualityLevel,
            keyframeIntervalSeconds,
            profile,
            bFrames,
            lookahead,
            lookaheadFrames,
            multipass,
            pixelFormat,
            colorSpace,
            colorRange,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not validate encoder selection.');
      setSelectionCheck(data);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Validation failed.');
    } finally {
      setCheckingSelection(false);
    }
  };

  const handleRemux = async (fileName: string, targetFormat: 'mp4' | 'mov') => {
    setRemuxingFile(fileName);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await fetch('/api/engine/encoding/library/remux', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName, targetFormat }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Remux failed.');
      setActionNotice(`Lossless remux saved: ${data.outputName}`);
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Remux failed.');
    } finally {
      setRemuxingFile(null);
    }
  };

  const handleRenameSubmit = async (oldName: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    setActionError(null);
    try {
      const res = await fetch('/api/engine/encoding/library/rename', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldName, newName: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Rename failed.');
      setRenamingFile(null);
      setRenameDraft('');
      setActionNotice(`Renamed to ${data.file?.fileName ?? trimmed}`);
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Rename failed.');
    }
  };

  const handleDelete = async (fileName: string) => {
    setActionError(null);
    try {
      const res = await fetch(`/api/engine/encoding/library/${encodeURIComponent(fileName)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Delete failed.');
      setConfirmDeleteFile(null);
      setActionNotice(`Deleted ${fileName}`);
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  if (!open) return null;

  const usedPct =
    disk && disk.totalBytes > 0 ? Math.min(100, Math.round((disk.usedBytes / disk.totalBytes) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Output and Encoding Settings"
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-[#0E1219] border border-white/15 rounded-md overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#131720] border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-blue-400" />
            <h2 className="text-[13px] font-semibold tracking-wide">Output &amp; Encoding Engine</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close output settings"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="flex items-center gap-1 px-4 pt-2 border-b border-white/[0.08] bg-[#0B0E14]">
          {(
            [
              { id: 'simple', label: 'Simple Output' },
              { id: 'advanced', label: 'Advanced Output' },
              { id: 'info', label: 'Encoder Information' },
            ] as Array<{ id: TabId; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-[11.5px] font-medium border-b-2 transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Feedback Banners */}
        {(actionError || actionNotice) && (
          <div className="px-4 pt-2">
            {actionError && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-red-500/15 border border-red-500/30 text-[11px] text-red-200">
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}
            {actionNotice && !actionError && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[11px] text-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{actionNotice}</span>
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === 'simple' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-[#0B0E14] border border-white/[0.08] rounded p-3 space-y-2">
                  <span className="text-[11px] font-semibold text-slate-200">Quality Preset</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['performance', 'balanced', 'quality', 'max-quality'] as EncoderPresetId[]).map((id) => {
                      const def = presets.find((p) => p.id === id);
                      const active = preset === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => applyPreset(id)}
                          className={`text-left px-2.5 py-2 rounded border text-[11px] transition-colors ${
                            active
                              ? 'bg-blue-600/25 border-blue-500 text-white'
                              : 'bg-[#131720] border-white/[0.08] text-slate-300 hover:border-white/20'
                          }`}
                        >
                          <div className="font-semibold">{def?.label ?? id}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {def ? `${def.x264Preset} · CRF ${def.crfOrQp}` : ''}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-[#0B0E14] border border-white/[0.08] rounded p-3 space-y-2.5">
                  <span className="text-[11px] font-semibold text-slate-200">Container &amp; Encoder</span>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] text-slate-400 space-y-1">
                      Recording Format
                      <select
                        value={container}
                        onChange={(e) => setContainer(e.target.value as OutputContainer)}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                      >
                        <option value="mkv">MKV (Crash-Safe)</option>
                        <option value="mp4">MP4 (Direct)</option>
                        <option value="mov">MOV (Editorial)</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-slate-400 space-y-1">
                      Encoder Selection
                      <select
                        value={requestedEncoder}
                        onChange={(e) => setRequestedEncoder(e.target.value)}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                      >
                        <option value="auto">Auto (Hardware First)</option>
                        {encoders.map((enc) => (
                          <option key={enc.id} value={enc.id}>
                            {enc.id} {enc.initSucceeded ? '· Ready' : '· Unavailable'}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-[10px] text-slate-400 space-y-1">
                      Canvas Output
                      <select
                        value={resolution}
                        onChange={(e) => setResolution(e.target.value as '1920x1080' | '1280x720')}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                      >
                        <option value="1920x1080">1920×1080 (Full HD)</option>
                        <option value="1280x720">1280×720 (HD)</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-slate-400 space-y-1">
                      Frame Rate
                      <select
                        value={fps}
                        onChange={(e) => setFps(Number(e.target.value) === 60 ? 60 : 30)}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                      >
                        <option value={30}>30 FPS (CFR)</option>
                        <option value={60}>60 FPS (CFR)</option>
                      </select>
                    </label>
                  </div>
                  <label className="block text-[10px] text-slate-400 space-y-1">
                    Streaming Bitrate (Kbps)
                    <input
                      type="number"
                      min={1000}
                      max={20000}
                      step={250}
                      value={streamBitrateKbps}
                      onChange={(e) => setStreamBitrateKbps(Math.max(1000, Math.min(20000, Number(e.target.value) || 4500)))}
                      className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                    />
                  </label>
                </div>
              </div>

              {container === 'mp4' && (
                <div className="flex items-start gap-2 px-3 py-2 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Recording directly to MP4 can leave an unplayable file on sudden power loss. MKV with lossless MP4 remuxing is recommended for live church services.
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 bg-[#0B0E14] border border-white/[0.08] rounded p-3">
                <div className="text-[11px] text-slate-300 space-y-0.5">
                  <div className="font-semibold text-slate-100">Verify Active Encoder &amp; Compatibility</div>
                  <div className="text-[10.5px] text-slate-400">
                    Runs the real backend selector to report exact encoder fallback or container warnings.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={checkingSelection}
                  onClick={() => void handleVerifyConfig()}
                  className="h-8 px-3 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {checkingSelection && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Validate Output</span>
                </button>
              </div>

              {selectionCheck && (
                <div className="bg-[#131720] border border-white/[0.08] rounded p-3 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-slate-100">
                      Selected: <strong>{selectionCheck.selection.encoderId}</strong> ({selectionCheck.selection.vendor})
                    </span>
                    <span className={`font-mono text-[10px] ${selectionCheck.compatibility.ok ? 'text-emerald-400' : 'text-red-400'}`}>
                      {selectionCheck.compatibility.ok ? 'COMPATIBLE' : 'INCOMPATIBLE'}
                    </span>
                  </div>
                  {selectionCheck.selection.notice && (
                    <div className="text-amber-300 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{selectionCheck.selection.notice}</span>
                    </div>
                  )}
                  {!selectionCheck.compatibility.ok && selectionCheck.compatibility.reason && (
                    <div className="text-red-300">{selectionCheck.compatibility.reason}</div>
                  )}
                  {selectionCheck.compatibility.warnings.map((w, i) => (
                    <div key={i} className="text-amber-200/90 text-[10.5px]">{w}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'advanced' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-[#0B0E14] border border-white/[0.08] rounded p-3">
                <label className="text-[10px] text-slate-400 space-y-1">
                  Video Codec
                  <select
                    value={codec}
                    onChange={(e) => {
                      setPreset('custom');
                      setCodec(e.target.value as VideoCodec);
                    }}
                    className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                  >
                    <option value="h264">H.264</option>
                    <option value="hevc">HEVC (H.265)</option>
                    <option value="av1">AV1</option>
                  </select>
                </label>
                <label className="text-[10px] text-slate-400 space-y-1">
                  Rate Control
                  <select
                    value={rateControl}
                    onChange={(e) => {
                      setPreset('custom');
                      setRateControl(e.target.value as RateControlMode);
                    }}
                    className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                  >
                    <option value="crf">CRF (Quality)</option>
                    <option value="cbr">CBR (Constant)</option>
                    <option value="vbr">VBR (Variable)</option>
                    <option value="cqp">CQP (Fixed QP)</option>
                  </select>
                </label>
                <label className="text-[10px] text-slate-400 space-y-1">
                  {rateControl === 'crf' || rateControl === 'cqp' ? 'CRF / QP (1–51)' : 'Bitrate (Kbps)'}
                  {rateControl === 'crf' || rateControl === 'cqp' ? (
                    <input
                      type="number"
                      min={1}
                      max={51}
                      value={qualityLevel}
                      onChange={(e) => {
                        setPreset('custom');
                        setQualityLevel(Math.max(1, Math.min(51, Number(e.target.value) || 20)));
                      }}
                      className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                    />
                  ) : (
                    <input
                      type="number"
                      min={250}
                      max={100000}
                      value={bitrateKbps}
                      onChange={(e) => {
                        setPreset('custom');
                        setBitrateKbps(Math.max(250, Math.min(100000, Number(e.target.value) || 6500)));
                      }}
                      className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                    />
                  )}
                </label>
                <label className="text-[10px] text-slate-400 space-y-1">
                  Keyframe Interval (s)
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={keyframeIntervalSeconds}
                    onChange={(e) => setKeyframeIntervalSeconds(Math.max(1, Math.min(10, Number(e.target.value) || 2)))}
                    className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                  />
                </label>
                <label className="text-[10px] text-slate-400 space-y-1">
                  Profile
                  <select
                    value={profile}
                    onChange={(e) => setProfile(e.target.value as 'baseline' | 'main' | 'high' | 'main10')}
                    className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                  >
                    <option value="baseline">Baseline</option>
                    <option value="main">Main</option>
                    <option value="high">High</option>
                    <option value="main10">Main10</option>
                  </select>
                </label>
                <label className="text-[10px] text-slate-400 space-y-1">
                  Max B-Frames
                  <input
                    type="number"
                    min={0}
                    max={4}
                    value={bFrames}
                    onChange={(e) => setBFrames(Math.max(0, Math.min(4, Number(e.target.value) || 0)))}
                    className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                  />
                </label>
                <label className="text-[10px] text-slate-400 space-y-1">
                  Pixel Format
                  <select
                    value={pixelFormat}
                    onChange={(e) => setPixelFormat(e.target.value as 'yuv420p' | 'nv12' | 'p010le')}
                    className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                  >
                    <option value="yuv420p">YUV 4:2:0 (8-bit)</option>
                    <option value="nv12">NV12 (Hardware)</option>
                    <option value="p010le">P010LE (10-bit)</option>
                  </select>
                </label>
                <label className="text-[10px] text-slate-400 space-y-1">
                  Color Space / Range
                  <div className="grid grid-cols-2 gap-1">
                    <select
                      value={colorSpace}
                      onChange={(e) => setColorSpace(e.target.value as 'bt709' | 'bt601' | 'bt2020nc')}
                      className="h-7 rounded bg-[#131720] border border-white/10 px-1 font-mono text-[10px] text-slate-100"
                    >
                      <option value="bt709">709</option>
                      <option value="bt601">601</option>
                      <option value="bt2020nc">2020</option>
                    </select>
                    <select
                      value={colorRange}
                      onChange={(e) => setColorRange(e.target.value as 'tv' | 'pc')}
                      className="h-7 rounded bg-[#131720] border border-white/10 px-1 font-mono text-[10px] text-slate-100"
                    >
                      <option value="tv">TV</option>
                      <option value="pc">Full</option>
                    </select>
                  </div>
                </label>
                <div className="col-span-2 sm:col-span-4 flex flex-wrap items-center gap-4 pt-1 text-[11px] text-slate-300">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={lookahead}
                      onChange={(e) => setLookahead(e.target.checked)}
                      className="accent-blue-500"
                    />
                    <span>Lookahead</span>
                  </label>
                  {lookahead && (
                    <label className="inline-flex items-center gap-1.5 text-[10.5px] text-slate-400">
                      Frames:
                      <input
                        type="number"
                        min={0}
                        max={64}
                        value={lookaheadFrames}
                        onChange={(e) => setLookaheadFrames(Math.max(0, Math.min(64, Number(e.target.value) || 0)))}
                        className="h-6 w-14 rounded bg-[#131720] border border-white/10 px-1.5 font-mono text-[11px] text-slate-100"
                      />
                    </label>
                  )}
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={multipass}
                      onChange={(e) => setMultipass(e.target.checked)}
                      className="accent-blue-500"
                    />
                    <span>Multipass Encoding</span>
                  </label>
                </div>
              </div>

              {/* Multi-track audio routing */}
              <div className="bg-[#0B0E14] border border-white/[0.08] rounded p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-200">Audio Recording Tracks (1–6)</span>
                  <span className="text-[10px] font-mono text-slate-500">48 kHz broadcast default</span>
                </div>
                <div className="space-y-1.5">
                  {audioTracks.map((tr, idx) => (
                    <div
                      key={tr.trackIndex}
                      className="grid grid-cols-[54px_minmax(0,1fr)_96px_96px_78px_72px] gap-1.5 items-center text-[10.5px]"
                    >
                      <label className="inline-flex items-center gap-1 font-mono text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tr.enabled}
                          onChange={(e) =>
                            setAudioTracks((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, enabled: e.target.checked } : row))
                            )
                          }
                          className="accent-blue-500"
                        />
                        T{tr.trackIndex}
                      </label>
                      <input
                        type="text"
                        value={tr.label}
                        onChange={(e) =>
                          setAudioTracks((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row))
                          )
                        }
                        className="h-6 rounded bg-[#131720] border border-white/10 px-2 text-slate-100 min-w-0"
                      />
                      <select
                        value={tr.sourceBus}
                        onChange={(e) =>
                          setAudioTracks((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, sourceBus: e.target.value as AudioTrackState['sourceBus'] } : row
                            )
                          )
                        }
                        className="h-6 rounded bg-[#131720] border border-white/10 px-1 font-mono text-[10px] text-slate-200"
                      >
                        <option value="master">Master</option>
                        <option value="mic">Mic Bus</option>
                        <option value="music">Music Bus</option>
                        <option value="media">Media</option>
                        <option value="aux1">Aux 1</option>
                        <option value="aux2">Aux 2</option>
                      </select>
                      <select
                        value={tr.codec}
                        onChange={(e) =>
                          setAudioTracks((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, codec: e.target.value as AudioCodec } : row))
                          )
                        }
                        className="h-6 rounded bg-[#131720] border border-white/10 px-1 font-mono text-[10px] text-slate-200"
                      >
                        <option value="aac">AAC</option>
                        <option value="opus">Opus</option>
                        <option value="pcm_s16le">PCM 16-bit</option>
                      </select>
                      <select
                        value={tr.sampleRate}
                        onChange={(e) =>
                          setAudioTracks((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, sampleRate: Number(e.target.value) === 44100 ? 44100 : 48000 } : row
                            )
                          )
                        }
                        className="h-6 rounded bg-[#131720] border border-white/10 px-1 font-mono text-[10px] text-slate-200"
                      >
                        <option value={48000}>48 kHz</option>
                        <option value={44100}>44.1 kHz</option>
                      </select>
                      <input
                        type="number"
                        min={64}
                        max={512}
                        step={32}
                        disabled={tr.codec === 'pcm_s16le'}
                        value={tr.bitrateKbps}
                        onChange={(e) =>
                          setAudioTracks((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, bitrateKbps: Math.max(64, Math.min(512, Number(e.target.value) || 160)) } : row
                            )
                          )
                        }
                        className="h-6 rounded bg-[#131720] border border-white/10 px-1 font-mono text-[10px] text-slate-200 disabled:opacity-40"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'info' && (
            <div className="space-y-4">
              {/* Hardware / Software Probe */}
              <div className="bg-[#0B0E14] border border-white/[0.08] rounded p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-blue-400" />
                    <div>
                      <div className="text-[11.5px] font-semibold text-slate-100">Detected FFmpeg Encoders</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {ffmpegVersion || 'Probe required to inspect FFmpeg build'}
                        {checkedAt ? ` · Last probe ${new Date(checkedAt).toLocaleTimeString()}` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={probing}
                    onClick={() => void handleRefreshProbe()}
                    className="h-7 px-2.5 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[11px] font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
                    <span>{probing ? 'Probing...' : 'Refresh Probe'}</span>
                  </button>
                </div>

                {loading && encoders.length === 0 ? (
                  <div className="py-6 text-center text-[11px] text-slate-400">Loading encoder status...</div>
                ) : encoders.length === 0 ? (
                  <div className="py-4 text-[11px] text-slate-400">
                    No cached probe results yet. Click <strong>Refresh Probe</strong> to run real 1-frame initialization tests.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-white/[0.06] rounded">
                    <table className="w-full text-left text-[10.5px] font-mono">
                      <thead className="bg-[#131720] text-slate-400 border-b border-white/[0.06]">
                        <tr>
                          <th className="px-2.5 py-1.5">Encoder</th>
                          <th className="px-2 py-1.5">Vendor</th>
                          <th className="px-2 py-1.5">Codec</th>
                          <th className="px-2 py-1.5">Compiled</th>
                          <th className="px-2 py-1.5">Init Test</th>
                          <th className="px-2.5 py-1.5">Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {encoders.map((enc) => (
                          <tr key={enc.id} className="hover:bg-white/[0.02]">
                            <td className="px-2.5 py-1.5 text-slate-100">{enc.id}</td>
                            <td className="px-2 py-1.5 uppercase text-slate-400">{enc.vendor}</td>
                            <td className="px-2 py-1.5 uppercase text-slate-300">{enc.codec}</td>
                            <td className="px-2 py-1.5">
                              <span className={enc.compiled ? 'text-emerald-400' : 'text-slate-500'}>
                                {enc.compiled ? 'YES' : 'NO'}
                              </span>
                            </td>
                            <td className="px-2 py-1.5">
                              <span className={enc.initSucceeded ? 'text-emerald-400 font-semibold' : 'text-amber-400'}>
                                {enc.initSucceeded ? 'READY' : 'FAILED'}
                              </span>
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-400 max-w-[260px] truncate" title={enc.initError || ''}>
                              {enc.initSucceeded ? '1-frame init verified' : enc.initError || 'Unavailable'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Disk Space */}
              {disk && (
                <div className="bg-[#0B0E14] border border-white/[0.08] rounded p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                      <HardDrive className="w-3.5 h-3.5 text-blue-400" />
                      Recording Disk Space
                    </span>
                    <span className={`font-mono text-[10.5px] ${disk.lowSpaceWarning || !disk.writable ? 'text-amber-400' : 'text-emerald-400'}`}>
                      {disk.writable ? `${formatBytes(disk.freeBytes)} free` : 'Not writable'}
                    </span>
                  </div>
                  <progress
                    max={100}
                    value={usedPct}
                    aria-label="Disk space used percentage"
                    className={`w-full h-2 rounded overflow-hidden bg-[#131720] ${
                      disk.lowSpaceWarning ? 'accent-amber-500' : 'accent-blue-500'
                    }`}
                  />
                  <div className="text-[10px] font-mono text-slate-500 truncate" title={disk.directory}>
                    {disk.directory}
                  </div>
                </div>
              )}

              {/* Recording Library */}
              <div className="bg-[#0B0E14] border border-white/[0.08] rounded p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold text-slate-100">
                    Recording Library ({library.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadAll()}
                    className="text-[10.5px] text-blue-400 hover:text-blue-300"
                  >
                    Refresh
                  </button>
                </div>

                {library.length === 0 ? (
                  <div className="text-[11px] text-slate-400 py-3">
                    No recordings saved in the server recordings folder yet.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {library.map((file) => (
                      <div
                        key={file.fileName}
                        className="flex flex-wrap items-center justify-between gap-2 bg-[#131720] border border-white/[0.06] rounded px-2.5 py-2 text-[11px]"
                      >
                        <div className="min-w-0 flex-1">
                          {renamingFile === file.fileName ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                className="h-6 flex-1 min-w-0 rounded bg-[#0B0E14] border border-blue-500 px-2 font-mono text-[10.5px] text-white"
                              />
                              <button
                                type="button"
                                onClick={() => void handleRenameSubmit(file.fileName)}
                                className="h-6 px-2 rounded bg-blue-600 text-white text-[10px] font-semibold"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingFile(null)}
                                className="h-6 px-2 rounded bg-white/10 text-slate-300 text-[10px]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="font-mono text-slate-100 truncate" title={file.fileName}>
                              {file.fileName}
                            </div>
                          )}
                          <div className="text-[10px] font-mono text-slate-400">
                            {file.format} · {formatBytes(file.sizeBytes)} · {file.durationSeconds.toFixed(1)}s
                            {file.resolution ? ` · ${file.resolution}` : ''}
                            {file.videoCodec ? ` · ${file.videoCodec}` : ''}
                            {file.audioCodec ? `/${file.audioCodec}` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {file.format === 'MKV' && (
                            <button
                              type="button"
                              disabled={remuxingFile === file.fileName}
                              onClick={() => void handleRemux(file.fileName, 'mp4')}
                              className="h-6 px-2 rounded bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-200 text-[10px] font-medium disabled:opacity-50"
                            >
                              {remuxingFile === file.fileName ? 'Remuxing...' : 'Remux MP4'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingFile(file.fileName);
                              setRenameDraft(file.fileName.replace(/\.[^.]+$/, ''));
                            }}
                            title="Rename recording"
                            className="h-6 w-6 rounded bg-white/[0.06] hover:bg-white/[0.14] text-slate-300 inline-flex items-center justify-center"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          {confirmDeleteFile === file.fileName ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(file.fileName)}
                                className="h-6 px-2 rounded bg-red-600 text-white text-[10px] font-semibold"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteFile(null)}
                                className="h-6 px-1.5 rounded bg-white/10 text-slate-300 text-[10px]"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteFile(file.fileName)}
                              title="Delete recording"
                              className="h-6 w-6 rounded bg-white/[0.06] hover:bg-red-500/25 text-slate-300 hover:text-red-300 inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2 bg-[#131720] border-t border-white/[0.08]">
          <span className="text-[10px] font-mono text-slate-500">
            Phase 4 Encoding Subsystem · Hardware-First with Transparent Fallback
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-7 px-3 rounded bg-white/[0.08] hover:bg-white/[0.15] text-slate-100 text-[11px] font-medium"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
