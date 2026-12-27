import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import { formatBytes, formatTimecode } from '../../utils/formatters';

type StreamPlatformId = 'youtube' | 'facebook' | 'tiktok' | 'twitch' | 'custom-rtmp' | 'custom-rtmps';
type StreamProtocol = 'rtmp' | 'rtmps';
type StreamProfilePresetId = '720p30' | '720p60' | '1080p30' | '1080p60' | '1440p60' | '4k60' | 'custom';
type DetailTab = 'config' | 'health' | 'events';

interface StreamProfile {
  id: StreamProfilePresetId;
  label: string;
  description: string;
  videoCodec: 'h264' | 'hevc' | 'av1';
  width: number;
  height: number;
  fps: 30 | 60;
  videoBitrateKbps: number;
  rateControl: 'cbr' | 'vbr';
  keyframeIntervalSeconds: number;
  profile: 'baseline' | 'main' | 'high';
  preset: 'performance' | 'balanced' | 'quality';
  audioCodec: 'aac';
  audioBitrateKbps: number;
  audioSampleRate: 44100 | 48000;
  audioChannels: 1 | 2;
}

interface PlatformLimits {
  platform: StreamPlatformId;
  label: string;
  defaultProtocol: StreamProtocol;
  defaultServerUrl: string;
  ingestServers: Array<{ label: string; url: string; protocol: StreamProtocol }>;
  maxWidth: number;
  maxHeight: number;
  maxFps: 30 | 60;
  minVideoBitrateKbps: number;
  maxVideoBitrateKbps: number;
  recommendedKeyframeSeconds: number;
  recommendedPreset: StreamProfilePresetId;
  requiresTls: boolean;
  oauthNote: string;
  apiCapabilities: string[];
}

interface StreamDestinationRecord {
  id: string;
  name: string;
  platform: StreamPlatformId;
  protocol: StreamProtocol;
  serverUrl: string;
  enabled: boolean;
  hasStreamKey: boolean;
  maskedStreamKey: string;
  requestedEncoder: string;
  profileId: StreamProfilePresetId;
  profile: StreamProfile;
  reconnection: {
    enabled: boolean;
    maxRetries: number;
    baseDelayMs: number;
    maxDelayMs: number;
    connectionTimeoutMs: number;
  };
}

interface DestinationRuntimeStatus {
  destinationId: string;
  name: string;
  platform: StreamPlatformId;
  protocol: StreamProtocol;
  sanitizedServerUrl: string;
  state: 'idle' | 'preparing' | 'connecting' | 'connected' | 'live' | 'reconnecting' | 'stopping' | 'stopped' | 'failed';
  serverConnected: boolean;
  platformConfirmedLive: boolean;
  platformConfirmationNote: string;
  encoderUsed: string | null;
  encoderFallbackNotice: string | null;
  sharedEncoderWithId: string | null;
  packetFanOutMode: 'independent' | 'shared-tee';
  resolution: string;
  fps: number;
  reconnectionCount: number;
  reconnectAttempt: number;
  maxReconnectAttempts: number;
  nextRetryAt: string | null;
  lastError: string | null;
  tlsVerified: boolean | null;
  tlsDetail: string | null;
  stats: {
    framesEncoded: number;
    encodedFps: number;
    targetBitrateKbps: number;
    actualBitrateKbps: number;
    networkThroughputBps: number;
    bytesSent: number;
    droppedFrames: number;
    dupFrames: number;
    encodingLatencyMs: number;
    encodingLag: boolean;
    networkLatencyMs: number | null;
    durationSeconds: number;
  };
  warnings: Array<{ code: string; severity: 'warn' | 'critical'; message: string; detectedAt: string }>;
}

interface StreamEventRecord {
  id: string;
  timestamp: string;
  destinationId: string | null;
  level: 'info' | 'warn' | 'error';
  event: string;
  message: string;
}

interface ProbeResult {
  ok: boolean;
  protocol: StreamProtocol;
  latencyMs: number | null;
  tlsVerified: boolean | null;
  tlsProtocol: string | null;
  tlsCipher: string | null;
  certExpiresAt: string | null;
  error: string | null;
}

interface StreamingWorkspaceModalProps {
  open: boolean;
  onClose: () => void;
}

function stateBadgeClass(state: DestinationRuntimeStatus['state'] | undefined): string {
  switch (state) {
    case 'live':
      return 'bg-red-600/20 border-red-500/50 text-red-300';
    case 'connected':
      return 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300';
    case 'preparing':
    case 'connecting':
    case 'reconnecting':
      return 'bg-amber-500/20 border-amber-500/40 text-amber-300';
    case 'failed':
      return 'bg-red-900/30 border-red-500/40 text-red-300';
    default:
      return 'bg-white/[0.05] border-white/[0.1] text-slate-400';
  }
}

export function StreamingWorkspaceModal({ open, onClose }: StreamingWorkspaceModalProps) {
  const [destinations, setDestinations] = useState<StreamDestinationRecord[]>([]);
  const [activeStatuses, setActiveStatuses] = useState<DestinationRuntimeStatus[]>([]);
  const [platforms, setPlatforms] = useState<PlatformLimits[]>([]);
  const [profiles, setProfiles] = useState<StreamProfile[]>([]);
  const [events, setEvents] = useState<StreamEventRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>('config');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addingPlatform, setAddingPlatform] = useState<StreamPlatformId>('custom-rtmps');
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [saving, setSaving] = useState(false);

  // Editable form state for currently selected destination
  const [draftName, setDraftName] = useState('');
  const [draftProtocol, setDraftProtocol] = useState<StreamProtocol>('rtmps');
  const [draftServerUrl, setDraftServerUrl] = useState('');
  const [draftStreamKey, setDraftStreamKey] = useState('');
  const [keyRevealed, setKeyRevealed] = useState(false);
  const [draftKeyDirty, setDraftKeyDirty] = useState(false);
  const [draftEncoder, setDraftEncoder] = useState('auto');
  const [draftProfileId, setDraftProfileId] = useState<StreamProfilePresetId>('1080p30');
  const [draftVideoBitrate, setDraftVideoBitrate] = useState(4500);
  const [draftAudioBitrate, setDraftAudioBitrate] = useState(160);
  const [draftFps, setDraftFps] = useState<30 | 60>(30);
  const [draftKeyframe, setDraftKeyframe] = useState(2);
  const [draftWidth, setDraftWidth] = useState(1920);
  const [draftHeight, setDraftHeight] = useState(1080);
  const [draftReconnectEnabled, setDraftReconnectEnabled] = useState(true);
  const [draftMaxRetries, setDraftMaxRetries] = useState(5);

  const loadSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/engine/stream-engine/status', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setDestinations(Array.isArray(data.destinations) ? data.destinations : []);
      setActiveStatuses(Array.isArray(data.activeStatuses) ? data.activeStatuses : []);
      setPlatforms(Array.isArray(data.platforms) ? data.platforms : []);
      setProfiles(Array.isArray(data.profiles) ? data.profiles : []);
      setEvents(Array.isArray(data.recentEvents) ? data.recentEvents : []);
      setSelectedId((prev) =>
        prev && (data.destinations || []).some((d: StreamDestinationRecord) => d.id === prev)
          ? prev
          : data.destinations?.[0]?.id ?? null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load streaming engine status.');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void loadSnapshot().finally(() => setLoading(false));
    const timer = window.setInterval(() => {
      void loadSnapshot();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [open, loadSnapshot]);

  const selected = destinations.find((d) => d.id === selectedId) ?? null;
  const selectedStatus = activeStatuses.find((s) => s.destinationId === selectedId) ?? null;
  const selectedLimits = selected ? platforms.find((p) => p.platform === selected.platform) ?? null : null;

  useEffect(() => {
    if (!selected) return;
    setDraftName(selected.name);
    setDraftProtocol(selected.protocol);
    setDraftServerUrl(selected.serverUrl);
    setDraftStreamKey('');
    setKeyRevealed(false);
    setDraftKeyDirty(false);
    setDraftEncoder(selected.requestedEncoder);
    setDraftProfileId(selected.profileId);
    setDraftVideoBitrate(selected.profile.videoBitrateKbps);
    setDraftAudioBitrate(selected.profile.audioBitrateKbps);
    setDraftFps(selected.profile.fps);
    setDraftKeyframe(selected.profile.keyframeIntervalSeconds);
    setDraftWidth(selected.profile.width);
    setDraftHeight(selected.profile.height);
    setDraftReconnectEnabled(selected.reconnection.enabled);
    setDraftMaxRetries(selected.reconnection.maxRetries);
    setProbeResult(null);
  }, [selected?.id]);

  const handleToggleRevealKey = async () => {
    if (!selected) return;
    if (keyRevealed) {
      setKeyRevealed(false);
      if (!draftKeyDirty) setDraftStreamKey('');
      return;
    }
    if (selected.hasStreamKey && !draftKeyDirty) {
      try {
        const res = await fetch(`/api/engine/stream-engine/destinations/${selected.id}/key/reveal`, {
          method: 'POST',
        });
        const data = await res.json();
        if (res.ok && typeof data.streamKey === 'string') {
          setDraftStreamKey(data.streamKey);
        }
      } catch {}
    }
    setKeyRevealed(true);
  };

  const handleSave = async () => {
    if (!selected) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        name: draftName.trim() || selected.name,
        protocol: draftProtocol,
        serverUrl: draftServerUrl.trim(),
        requestedEncoder: draftEncoder,
        profileId: draftProfileId,
        profile: {
          ...selected.profile,
          id: draftProfileId,
          width: draftWidth,
          height: draftHeight,
          fps: draftFps,
          videoBitrateKbps: draftVideoBitrate,
          audioBitrateKbps: draftAudioBitrate,
          keyframeIntervalSeconds: draftKeyframe,
        },
        reconnection: {
          ...selected.reconnection,
          enabled: draftReconnectEnabled,
          maxRetries: draftMaxRetries,
        },
      };
      if (draftKeyDirty) {
        payload['streamKey'] = draftStreamKey.trim();
      }
      const res = await fetch(`/api/engine/stream-engine/destinations/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not save destination.');
      setDraftKeyDirty(false);
      setKeyRevealed(false);
      setDraftStreamKey('');
      setNotice('Destination saved. Stream key encrypted in server vault.');
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    if (!selected) return;
    setError(null);
    try {
      await fetch(`/api/engine/stream-engine/destinations/${selected.id}/key`, { method: 'DELETE' });
      setDraftStreamKey('');
      setDraftKeyDirty(false);
      setKeyRevealed(false);
      setNotice('Encrypted stream key removed.');
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove key.');
    }
  };

  const handleProbe = async () => {
    if (!draftServerUrl.trim()) return;
    setProbing(true);
    setProbeResult(null);
    setError(null);
    try {
      const res = await fetch('/api/engine/stream-engine/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverUrl: draftServerUrl.trim(), protocol: draftProtocol }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Probe failed.');
      setProbeResult(data.probe);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Probe failed.');
    } finally {
      setProbing(false);
    }
  };

  const handleCreate = async () => {
    setError(null);
    try {
      const res = await fetch('/api/engine/stream-engine/destinations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: addingPlatform, enabled: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not add destination.');
      setShowAddMenu(false);
      setSelectedId(data.destination?.id ?? null);
      setNotice(`Added ${data.destination?.name ?? 'destination'}.`);
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Add failed.');
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      const res = await fetch(`/api/engine/stream-engine/destinations/${id}/duplicate`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Duplicate failed.');
      setSelectedId(data.destination?.id ?? null);
      setNotice('Destination duplicated (stream key not copied).');
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Duplicate failed.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/engine/stream-engine/destinations/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed.');
      setConfirmDeleteId(null);
      setNotice('Destination removed.');
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleAction = async (id: string, action: 'start' | 'stop' | 'reconnect') => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/engine/stream-engine/destinations/${id}/${action}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Stream ${action} failed.`);
      await loadSnapshot();
      setNotice(
        action === 'stop'
          ? 'Stream stopped.'
          : action === 'reconnect'
          ? 'Reconnect requested.'
          : `Stream state: ${data.status?.state ?? 'connecting'}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : `Stream ${action} failed.`);
    }
  };

  const applyProfilePreset = (id: StreamProfilePresetId) => {
    setDraftProfileId(id);
    const prof = profiles.find((p) => p.id === id);
    if (!prof || id === 'custom') return;
    setDraftWidth(prof.width);
    setDraftHeight(prof.height);
    setDraftFps(prof.fps);
    setDraftVideoBitrate(prof.videoBitrateKbps);
    setDraftAudioBitrate(prof.audioBitrateKbps);
    setDraftKeyframe(prof.keyframeIntervalSeconds);
  };

  if (!open) return null;

  const isRunning =
    selectedStatus &&
    (selectedStatus.state === 'preparing' ||
      selectedStatus.state === 'connecting' ||
      selectedStatus.state === 'connected' ||
      selectedStatus.state === 'live' ||
      selectedStatus.state === 'reconnecting');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Live Streaming Engine Workspace"
    >
      <div className="w-full max-w-5xl max-h-[88vh] flex flex-col bg-[#0E1219] border border-white/15 rounded-md overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#131720] border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-blue-400" />
            <h2 className="text-[13px] font-semibold tracking-wide">Live Streaming Engine &amp; Destinations</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close streaming workspace"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {(error || notice) && (
          <div className="px-4 pt-2">
            {error && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-red-500/15 border border-red-500/30 text-[11px] text-red-200">
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {notice && !error && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[11px] text-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{notice}</span>
              </div>
            )}
          </div>
        )}

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[260px_minmax(0,1fr)] overflow-hidden">
          {/* Left: Destinations List */}
          <div className="border-r border-white/[0.08] bg-[#0B0E14] flex flex-col min-h-0">
            <div className="p-2.5 border-b border-white/[0.06] flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-300">
                Destinations ({destinations.length})
              </span>
              <button
                type="button"
                onClick={() => setShowAddMenu((v) => !v)}
                className="h-6 px-2 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10.5px] font-semibold inline-flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                <span>Add</span>
              </button>
            </div>

            {showAddMenu && (
              <div className="p-2 border-b border-white/[0.08] bg-[#131720] space-y-1.5">
                <select
                  value={addingPlatform}
                  onChange={(e) => setAddingPlatform(e.target.value as StreamPlatformId)}
                  className="h-7 w-full rounded bg-[#0B0E14] border border-white/10 px-2 text-[11px] text-slate-100"
                >
                  <option value="youtube">YouTube Live</option>
                  <option value="facebook">Facebook Live</option>
                  <option value="tiktok">TikTok LIVE</option>
                  <option value="twitch">Twitch</option>
                  <option value="custom-rtmp">Custom RTMP</option>
                  <option value="custom-rtmps">Custom RTMPS</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleCreate()}
                  className="h-7 w-full rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-semibold"
                >
                  Create Destination
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {loading && destinations.length === 0 ? (
                <div className="p-4 text-[11px] text-slate-400 text-center">Loading destinations...</div>
              ) : (
                destinations.map((dest) => {
                  const st = activeStatuses.find((s) => s.destinationId === dest.id);
                  const active = dest.id === selectedId;
                  return (
                    <button
                      key={dest.id}
                      type="button"
                      onClick={() => setSelectedId(dest.id)}
                      className={`w-full text-left rounded p-2 border transition-colors ${
                        active
                          ? 'bg-[#131720] border-blue-500/70'
                          : 'bg-transparent border-white/[0.06] hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[11.5px] font-semibold text-slate-100 truncate">
                          {dest.name}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded border font-mono text-[9px] uppercase ${stateBadgeClass(st?.state)}`}>
                          {st?.state ?? 'idle'}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-400">
                        <span>{dest.protocol.toUpperCase()} · {dest.profile.fps}fps</span>
                        <span>{dest.hasStreamKey ? dest.maskedStreamKey : 'No key'}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Inspector */}
          <div className="flex flex-col min-h-0 overflow-hidden">
            {/* Sub-tabs */}
            <div className="flex items-center justify-between px-4 border-b border-white/[0.08] bg-[#0B0E14]">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'config', label: 'Configuration' },
                    { id: 'health', label: 'Health & Telemetry' },
                    { id: 'events', label: `Events (${events.length})` },
                  ] as Array<{ id: DetailTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`px-3 py-2 text-[11.5px] font-medium border-b-2 whitespace-nowrap ${
                      tab === t.id ? 'border-blue-500 text-white' : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {selected && (
                <div className="flex items-center gap-1.5 py-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDuplicate(selected.id)}
                    title="Duplicate destination"
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 text-[10px] inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Duplicate</span>
                  </button>
                  {confirmDeleteId === selected.id ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleDelete(selected.id)}
                        className="h-6 px-2 rounded bg-red-600 text-white text-[10px] font-semibold"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-6 px-2 rounded bg-white/10 text-slate-300 text-[10px]"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selected.id)}
                      title="Delete destination"
                      className="h-6 w-6 rounded bg-white/[0.06] hover:bg-red-500/25 text-slate-300 hover:text-red-300 inline-flex items-center justify-center"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {!selected ? (
                <div className="py-12 text-center text-[12px] text-slate-400">
                  Select or create a streaming destination to configure.
                </div>
              ) : tab === 'config' ? (
                <div className="space-y-3">
                  {selectedLimits && (
                    <div className="flex items-start gap-2 px-3 py-2 rounded bg-blue-500/10 border border-blue-500/25 text-[10.5px] text-blue-100">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 text-blue-300" />
                      <span>{selectedLimits.oauthNote}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-[#0B0E14] border border-white/[0.08] rounded p-3">
                    <label className="text-[10px] text-slate-400 space-y-1">
                      Stream Name
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 text-[11px] text-slate-100"
                      />
                    </label>
                    <label className="text-[10px] text-slate-400 space-y-1">
                      Protocol
                      <select
                        value={draftProtocol}
                        onChange={(e) => setDraftProtocol(e.target.value as StreamProtocol)}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                      >
                        <option value="rtmps">RTMPS (TLS Encrypted)</option>
                        <option value="rtmp">RTMP (Unencrypted)</option>
                      </select>
                    </label>

                    {selectedLimits && selectedLimits.ingestServers.length > 0 && (
                      <label className="sm:col-span-2 text-[10px] text-slate-400 space-y-1">
                        Platform Ingest Preset
                        <select
                          value={draftServerUrl}
                          onChange={(e) => {
                            const preset = selectedLimits.ingestServers.find((s) => s.url === e.target.value);
                            setDraftServerUrl(e.target.value);
                            if (preset) setDraftProtocol(preset.protocol);
                          }}
                          className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[10.5px] text-slate-100"
                        >
                          {selectedLimits.ingestServers.map((s) => (
                            <option key={s.url} value={s.url}>
                              {s.label} — {s.url}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="sm:col-span-2 text-[10px] text-slate-400 space-y-1">
                      Server URL
                      <input
                        type="text"
                        value={draftServerUrl}
                        onChange={(e) => setDraftServerUrl(e.target.value)}
                        placeholder={draftProtocol === 'rtmps' ? 'rtmps://server/live' : 'rtmp://server/live'}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                      />
                    </label>

                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[10px] text-slate-400">
                        Stream Key (Encrypted · {selected.hasStreamKey ? `Stored ${selected.maskedStreamKey}` : 'Not set'})
                      </label>
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1 min-w-0">
                          <input
                            type={keyRevealed ? 'text' : 'password'}
                            value={draftStreamKey}
                            autoComplete="off"
                            onChange={(e) => {
                              setDraftStreamKey(e.target.value);
                              setDraftKeyDirty(true);
                            }}
                            placeholder={selected.hasStreamKey ? '•••••••• (unchanged)' : 'Enter stream key'}
                            className="h-7 w-full rounded bg-[#131720] border border-white/10 pl-2 pr-8 font-mono text-[11px] text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => void handleToggleRevealKey()}
                            aria-label={keyRevealed ? 'Hide stream key' : 'Reveal stream key'}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                          >
                            {keyRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        {selected.hasStreamKey && (
                          <button
                            type="button"
                            onClick={() => void handleClearKey()}
                            className="h-7 px-2.5 rounded bg-white/[0.06] hover:bg-red-500/25 text-[10.5px] text-slate-300 hover:text-red-200 whitespace-nowrap"
                          >
                            Clear Key
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Encoding Profile */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-[#0B0E14] border border-white/[0.08] rounded p-3">
                    <label className="text-[10px] text-slate-400 space-y-1">
                      Profile Preset
                      <select
                        value={draftProfileId}
                        onChange={(e) => applyProfilePreset(e.target.value as StreamProfilePresetId)}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                      >
                        <option value="720p30">720p30</option>
                        <option value="720p60">720p60</option>
                        <option value="1080p30">1080p30</option>
                        <option value="1080p60">1080p60</option>
                        <option value="1440p60">1440p60</option>
                        <option value="4k60">4K60</option>
                        <option value="custom">Custom</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-slate-400 space-y-1">
                      Video Encoder
                      <select
                        value={draftEncoder}
                        onChange={(e) => setDraftEncoder(e.target.value)}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                      >
                        <option value="auto">Auto (HW First)</option>
                        <option value="libx264">libx264 (CPU)</option>
                        <option value="h264_nvenc">NVENC H.264</option>
                        <option value="h264_qsv">QSV H.264</option>
                        <option value="h264_amf">AMF H.264</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-slate-400 space-y-1">
                      Video Bitrate (kbps)
                      <input
                        type="number"
                        min={500}
                        max={50000}
                        step={250}
                        value={draftVideoBitrate}
                        onChange={(e) => {
                          setDraftProfileId('custom');
                          setDraftVideoBitrate(Math.max(500, Math.min(50000, Number(e.target.value) || 4500)));
                        }}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                      />
                    </label>
                    <label className="text-[10px] text-slate-400 space-y-1">
                      Audio Bitrate (kbps)
                      <input
                        type="number"
                        min={64}
                        max={320}
                        step={32}
                        value={draftAudioBitrate}
                        onChange={(e) => setDraftAudioBitrate(Math.max(64, Math.min(320, Number(e.target.value) || 160)))}
                        className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100"
                      />
                    </label>
                    <label className="text-[10px] text-slate-400 space-y-1">
                      FPS / Keyframe (s)
                      <div className="grid grid-cols-2 gap-1">
                        <select
                          value={draftFps}
                          onChange={(e) => setDraftFps(Number(e.target.value) === 60 ? 60 : 30)}
                          className="h-7 rounded bg-[#131720] border border-white/10 px-1 font-mono text-[10.5px] text-slate-100"
                        >
                          <option value={30}>30</option>
                          <option value={60}>60</option>
                        </select>
                        <input
                          type="number"
                          min={1}
                          max={4}
                          value={draftKeyframe}
                          onChange={(e) => setDraftKeyframe(Math.max(1, Math.min(4, Number(e.target.value) || 2)))}
                          className="h-7 rounded bg-[#131720] border border-white/10 px-1.5 font-mono text-[10.5px] text-slate-100"
                        />
                      </div>
                    </label>
                    <div className="flex flex-col justify-end gap-1 text-[10.5px] text-slate-300">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draftReconnectEnabled}
                          onChange={(e) => setDraftReconnectEnabled(e.target.checked)}
                          className="accent-blue-500"
                        />
                        <span>Auto-reconnect ({draftMaxRetries}x)</span>
                      </label>
                    </div>
                  </div>

                  {/* Probe Result */}
                  {probeResult && (
                    <div
                      className={`px-3 py-2 rounded border text-[11px] font-mono ${
                        probeResult.ok
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                          : 'bg-red-500/10 border-red-500/35 text-red-200'
                      }`}
                    >
                      {probeResult.ok ? (
                        <span>
                          Reachable in {probeResult.latencyMs} ms
                          {probeResult.tlsProtocol ? ` · ${probeResult.tlsProtocol} (${probeResult.tlsCipher ?? 'TLS'})` : ' · Unencrypted TCP'}
                          {probeResult.tlsVerified ? ' · Certificate Verified' : ''}
                        </span>
                      ) : (
                        <span>{probeResult.error}</span>
                      )}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={probing}
                        onClick={() => void handleProbe()}
                        className="h-8 px-3 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[11px] font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {probing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
                        <span>Test Connection</span>
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSave()}
                        className="h-8 px-3 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Save Profile</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isRunning ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleAction(selected.id, 'reconnect')}
                            className="h-8 px-3 rounded bg-amber-600/25 hover:bg-amber-600/40 border border-amber-500/40 text-amber-200 text-[11px] font-medium inline-flex items-center gap-1.5"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Reconnect</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleAction(selected.id, 'stop')}
                            className="h-8 px-3 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold inline-flex items-center gap-1.5"
                          >
                            <Square className="w-3 h-3 fill-current" />
                            <span>Stop</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleAction(selected.id, 'start')}
                          className="h-8 px-3 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1.5"
                        >
                          <Radio className="w-3.5 h-3.5" />
                          <span>Start Destination</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : tab === 'health' ? (
                <div className="space-y-3">
                  {!selectedStatus ? (
                    <div className="py-10 text-center text-[12px] text-slate-400">
                      <Activity className="w-6 h-6 mx-auto mb-2 text-slate-500" />
                      Destination is idle. Start streaming to view real-time telemetry.
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          ['State', selectedStatus.state.toUpperCase()],
                          ['Duration', formatTimecode(selectedStatus.stats.durationSeconds)],
                          ['Bitrate', `${Math.round(selectedStatus.stats.actualBitrateKbps)} / ${selectedStatus.stats.targetBitrateKbps} kbps`],
                          ['Throughput', `${formatBytes(selectedStatus.stats.networkThroughputBps)}/s`],
                          ['Encoded FPS', selectedStatus.stats.encodedFps.toFixed(1)],
                          ['Dropped Frames', String(selectedStatus.stats.droppedFrames)],
                          ['Reconnects', String(selectedStatus.reconnectionCount)],
                          ['Latency RTT', selectedStatus.stats.networkLatencyMs !== null ? `${selectedStatus.stats.networkLatencyMs} ms` : '—'],
                          ['Encoder', selectedStatus.encoderUsed ?? '—'],
                          ['Resolution', selectedStatus.resolution],
                          ['Fan-Out Mode', selectedStatus.packetFanOutMode],
                          ['TLS Verified', selectedStatus.tlsVerified === null ? 'TCP' : selectedStatus.tlsVerified ? 'YES' : 'NO'],
                        ].map(([k, v]) => (
                          <div key={k} className="bg-[#0B0E14] border border-white/[0.08] rounded p-2">
                            <div className="text-[9.5px] uppercase text-slate-500">{k}</div>
                            <div className="font-mono text-[12px] font-semibold text-slate-100 mt-0.5 truncate">{v}</div>
                          </div>
                        ))}
                      </div>
                      <div className="text-[10.5px] text-slate-400 bg-[#0B0E14] border border-white/[0.08] rounded px-3 py-2">
                        {selectedStatus.platformConfirmationNote}
                      </div>
                      {selectedStatus.warnings.map((w, idx) => (
                        <div key={idx} className="flex items-start gap-2 px-3 py-2 rounded bg-amber-500/15 border border-amber-500/35 text-[11px] text-amber-200">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{w.message}</span>
                        </div>
                      ))}
                      {selectedStatus.lastError && (
                        <div className="px-3 py-2 rounded bg-red-500/15 border border-red-500/35 text-[11px] text-red-200 font-mono">
                          {selectedStatus.lastError}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {events.length === 0 ? (
                    <div className="py-8 text-center text-[11.5px] text-slate-400">No streaming events logged yet.</div>
                  ) : (
                    events.map((ev) => (
                      <div
                        key={ev.id}
                        className="px-2.5 py-1.5 rounded bg-[#0B0E14] border border-white/[0.06] text-[10.5px] font-mono flex items-start gap-2"
                      >
                        <span className="text-slate-500 shrink-0">{new Date(ev.timestamp).toLocaleTimeString()}</span>
                        <span
                          className={`uppercase shrink-0 ${
                            ev.level === 'error' ? 'text-red-400' : ev.level === 'warn' ? 'text-amber-400' : 'text-emerald-400'
                          }`}
                        >
                          {ev.event}
                        </span>
                        <span className="text-slate-200 break-words">{ev.message}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2 bg-[#131720] border-t border-white/[0.08]">
          <span className="text-[10px] font-mono text-slate-500">
            Phase 5 Streaming Engine · Independent of Local Recording · Keys Redacted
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
