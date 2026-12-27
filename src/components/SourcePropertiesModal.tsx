import { useState } from 'react';
import {
  AlertTriangle,
  Link2,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Unplug,
  X,
} from 'lucide-react';
import {
  type EngineDeviceDescriptor,
  type EngineSourceRecord,
} from '../utils/mediaEngineClient';

type PropertiesTab =
  | 'general'
  | 'device'
  | 'video'
  | 'audio'
  | 'transform'
  | 'filters'
  | 'advanced';

interface SourcePropertiesModalProps {
  source: EngineSourceRecord;
  devices: EngineDeviceDescriptor[];
  onRefreshDevices: () => Promise<void>;
  onClose: () => void;
  onApply: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onConnect: (id: string) => Promise<void>;
  onDisconnect: (id: string) => Promise<void>;
  onReconnect: (id: string) => Promise<void>;
}

const ALL_TABS: Array<{ id: PropertiesTab; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'device', label: 'Device' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'transform', label: 'Transform' },
  { id: 'filters', label: 'Filters' },
  { id: 'advanced', label: 'Advanced' },
];

const RESOLUTION_PRESETS = [
  { label: '1920×1080 (Full HD)', width: 1920, height: 1080 },
  { label: '1280×720 (HD)', width: 1280, height: 720 },
  { label: '854×480 (SD)', width: 854, height: 480 },
  { label: '640×360 (Low)', width: 640, height: 360 },
];

export function SourcePropertiesModal({
  source,
  devices,
  onRefreshDevices,
  onClose,
  onApply,
  onConnect,
  onDisconnect,
  onReconnect,
}: SourcePropertiesModalProps) {
  const [tab, setTab] = useState<PropertiesTab>('general');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draft, setDraft] = useState<EngineSourceRecord>(() => ({
    ...source,
    resolution: { ...source.resolution },
    audio: { ...source.audio },
    videoProperties: { ...source.videoProperties },
    transform: { ...source.transform, crop: { ...source.transform.crop } },
    filters: source.filters.map((f) => ({ ...f, params: { ...f.params } })),
    media: { ...source.media },
  }));

  const isCameraLike =
    source.sourceType === 'camera' || source.sourceType === 'capture-card';
  const isAudioLike = source.category === 'audio';
  const isMediaLike =
    source.sourceType === 'video-file' || source.sourceType === 'transparent-video';

  const visibleTabs = ALL_TABS.filter((item) => {
    if (item.id === 'device') {
      return isCameraLike || isAudioLike;
    }
    if (item.id === 'video' || item.id === 'transform') {
      return source.category !== 'audio';
    }
    return true;
  });

  const matchingDevices = devices.filter((d) =>
    isAudioLike ? d.kind === 'audio-input' : d.kind === 'video'
  );

  const handleRestoreDefaults = () => {
    setDraft((prev) => ({
      ...prev,
      resolution: { width: 1920, height: 1080 },
      fps: 30,
      pixelFormat: 'yuv420p',
      aspectRatio: '16:9',
      orientation: '0',
      audio: {
        ...prev.audio,
        enabled: true,
        useEmbeddedAudio: true,
        sampleRate: 48000,
        channels: 2,
        gain: 1,
        muted: false,
        monitoring: 'off',
      },
      transform: {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        rotation: 0,
        opacity: 1,
        fitMode: 'cover',
        crop: { top: 0, right: 0, bottom: 0, left: 0 },
      },
      videoProperties: {
        exposure: null,
        focus: null,
        whiteBalance: null,
        brightness: null,
        contrast: null,
        autoReconnect: true,
        connectTimeoutMs: 15000,
      },
    }));
    setError(null);
  };

  const handleSave = async () => {
    if (!draft.name.trim()) {
      setError('Source name is required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onApply(source.id, {
        name: draft.name.trim(),
        group: draft.group,
        enabled: draft.enabled,
        locked: draft.locked,
        deviceId: draft.deviceId,
        deviceName: draft.deviceName,
        backend: draft.backend,
        resolution: draft.resolution,
        fps: draft.fps,
        pixelFormat: draft.pixelFormat,
        aspectRatio: draft.aspectRatio,
        orientation: draft.orientation,
        audio: draft.audio,
        videoProperties: draft.videoProperties,
        transform: draft.transform,
        filters: draft.filters,
        media: draft.media,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply source settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setScanning(true);
    try {
      await onRefreshDevices();
    } finally {
      setScanning(false);
    }
  };

  const statusColor =
    source.connectionStatus === 'live'
      ? 'text-emerald-400'
      : source.connectionStatus === 'busy' || source.connectionStatus === 'signal-loss'
      ? 'text-amber-400'
      : source.connectionStatus === 'error'
      ? 'text-red-400'
      : 'text-slate-400';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Properties for ${source.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-2xl rounded-lg border border-white/10 bg-[#0F131A] text-slate-100 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#131720] px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold truncate">{source.name} — Properties</h2>
            <p className="text-[11px] text-slate-400 flex items-center gap-2">
              <span className="uppercase font-mono">{source.sourceType}</span>
              <span>·</span>
              <span className={`font-medium capitalize ${statusColor}`}>
                {source.connectionStatus.replace('-', ' ')}
              </span>
              {source.sceneIds.length > 1 && (
                <>
                  <span>·</span>
                  <span className="text-blue-400 inline-flex items-center gap-1">
                    <Link2 className="w-3 h-3" />
                    Shared in {source.sceneIds.length} scenes
                  </span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close properties"
            className="p-1.5 rounded hover:bg-white/10 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active-source safety warning */}
        {source.connectionStatus === 'live' && (
          <div className="flex items-center gap-2 border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-[11px] text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              This source is currently live. Device mode changes take effect on reconnect so active production is not silently disrupted.
            </span>
          </div>
        )}

        {/* Tab Bar */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-white/[0.08] bg-[#0B0E14] px-3 py-1.5">
          {visibleTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                tab === item.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-[12px]">
          {tab === 'general' && (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Source Name</span>
                <input
                  type="text"
                  value={draft.name}
                  maxLength={80}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2.5 text-slate-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Group</span>
                <input
                  type="text"
                  value={draft.group}
                  maxLength={40}
                  placeholder="Optional group (e.g. Sanctuary Cameras)"
                  onChange={(e) => setDraft({ ...draft, group: e.target.value })}
                  className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2.5 text-slate-100"
                />
              </label>
              <div className="flex items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                  />
                  <span>Enabled</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.locked}
                    onChange={(e) => setDraft({ ...draft, locked: e.target.checked })}
                  />
                  <span>Locked</span>
                </label>
              </div>
              {isMediaLike && (
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/[0.06]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.media.loop)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          media: { ...draft.media, loop: e.target.checked },
                        })
                      }
                    />
                    <span>Loop Playback</span>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Playback Speed</span>
                    <select
                      value={draft.media.playbackRate ?? 1}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          media: { ...draft.media, playbackRate: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                    >
                      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                        <option key={rate} value={rate}>
                          {rate}×
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {source.lastError && (
                <div className="rounded border border-red-500/30 bg-red-500/10 p-2.5 text-[11px] text-red-200">
                  <strong>Last Error ({source.errorCode ?? 'ERROR'}):</strong> {source.lastError}
                </div>
              )}
            </div>
          )}

          {tab === 'device' && (
            <div className="space-y-3">
              <div className="flex items-end gap-2">
                <label className="flex-1 block space-y-1">
                  <span className="text-[11px] text-slate-400">Hardware Device</span>
                  <select
                    value={draft.deviceId ?? ''}
                    onChange={(e) => {
                      const dev = matchingDevices.find((d) => d.id === e.target.value);
                      setDraft({
                        ...draft,
                        deviceId: e.target.value || null,
                        deviceName: dev?.name ?? (e.target.value || null),
                        backend: dev?.backend ?? draft.backend,
                      });
                    }}
                    className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                  >
                    <option value="">Select a detected device...</option>
                    {matchingDevices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.backend})
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={scanning}
                  className="h-8 px-3 rounded border border-white/10 bg-white/[0.06] hover:bg-white/[0.12] inline-flex items-center gap-1.5 text-[11px]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
              {matchingDevices.length === 0 && (
                <p className="text-[11px] text-slate-400">
                  No native OS {isAudioLike ? 'audio input' : 'video capture'} devices were detected on this host.
                </p>
              )}
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Capture Backend</span>
                <select
                  value={draft.backend ?? ''}
                  onChange={(e) => setDraft({ ...draft, backend: e.target.value || null })}
                  className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                >
                  <option value="">Auto / Default</option>
                  {isAudioLike ? (
                    <>
                      <option value="dshow">DirectShow (Windows)</option>
                      <option value="wasapi">WASAPI (requires Windows native addon)</option>
                      <option value="pulse">PulseAudio (Linux)</option>
                      <option value="alsa">ALSA (Linux)</option>
                      <option value="avfoundation">AVFoundation (macOS)</option>
                    </>
                  ) : (
                    <>
                      <option value="dshow">DirectShow (Windows)</option>
                      <option value="mediafoundation">Media Foundation (requires Windows native addon)</option>
                      <option value="v4l2">Video4Linux2 (Linux)</option>
                      <option value="avfoundation">AVFoundation (macOS)</option>
                    </>
                  )}
                </select>
              </label>

              {source.sourceType === 'capture-card' && (
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Capture Card Input</span>
                  <select
                    value={draft.media.hdmiOrSdiInput ?? 'auto'}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        media: {
                          ...draft.media,
                          hdmiOrSdiInput: e.target.value as 'auto' | 'hdmi' | 'sdi',
                        },
                      })
                    }
                    className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                  >
                    <option value="auto">Auto Detect</option>
                    <option value="hdmi">HDMI</option>
                    <option value="sdi">SDI</option>
                  </select>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onConnect(source.id);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="h-8 px-3 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium inline-flex items-center gap-1.5"
                >
                  <PlugZap className="w-3.5 h-3.5" />
                  <span>Connect</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onReconnect(source.id);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="h-8 px-3 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[11px] font-medium inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reconnect</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onDisconnect(source.id);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="h-8 px-3 rounded bg-white/[0.06] hover:bg-red-500/20 text-red-300 text-[11px] font-medium inline-flex items-center gap-1.5"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'video' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Resolution</span>
                <select
                  value={`${draft.resolution.width}x${draft.resolution.height}`}
                  onChange={(e) => {
                    const [w, h] = e.target.value.split('x').map(Number);
                    if (w && h) setDraft({ ...draft, resolution: { width: w, height: h } });
                  }}
                  className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                >
                  {RESOLUTION_PRESETS.map((r) => (
                    <option key={r.label} value={`${r.width}x${r.height}`}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Frame Rate</span>
                <select
                  value={draft.fps}
                  onChange={(e) => setDraft({ ...draft, fps: Number(e.target.value) })}
                  className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                >
                  {[24, 25, 30, 50, 60].map((fps) => (
                    <option key={fps} value={fps}>
                      {fps} FPS
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Pixel Format</span>
                <select
                  value={draft.pixelFormat}
                  onChange={(e) => setDraft({ ...draft, pixelFormat: e.target.value })}
                  className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                >
                  {['yuv420p', 'nv12', 'yuyv422', 'mjpeg', 'rgba'].map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt.toUpperCase()}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Aspect Ratio</span>
                <select
                  value={draft.aspectRatio}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      aspectRatio: e.target.value as EngineSourceRecord['aspectRatio'],
                    })
                  }
                  className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                >
                  {['auto', '16:9', '9:16', '4:3', '1:1'].map((ar) => (
                    <option key={ar} value={ar}>
                      {ar.toUpperCase()}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Orientation</span>
                <select
                  value={draft.orientation}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      orientation: e.target.value as EngineSourceRecord['orientation'],
                    })
                  }
                  className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                >
                  <option value="0">0° (Normal)</option>
                  <option value="90">90° CW</option>
                  <option value="180">180°</option>
                  <option value="270">270° CCW</option>
                </select>
              </label>
            </div>
          )}

          {tab === 'audio' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-5">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.audio.enabled}
                    onChange={(e) =>
                      setDraft({ ...draft, audio: { ...draft.audio, enabled: e.target.checked } })
                    }
                  />
                  <span>Audio Enabled</span>
                </label>
                {isCameraLike && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.audio.useEmbeddedAudio}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          audio: { ...draft.audio, useEmbeddedAudio: e.target.checked },
                        })
                      }
                    />
                    <span>Use Embedded Audio</span>
                  </label>
                )}
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.audio.muted}
                    onChange={(e) =>
                      setDraft({ ...draft, audio: { ...draft.audio, muted: e.target.checked } })
                    }
                  />
                  <span>Muted</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Sample Rate</span>
                  <select
                    value={draft.audio.sampleRate}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        audio: {
                          ...draft.audio,
                          sampleRate: Number(e.target.value) === 44100 ? 44100 : 48000,
                        },
                      })
                    }
                    className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                  >
                    <option value={48000}>48 kHz (Broadcast Default)</option>
                    <option value={44100}>44.1 kHz</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Channels</span>
                  <select
                    value={draft.audio.channels}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        audio: { ...draft.audio, channels: Number(e.target.value) === 1 ? 1 : 2 },
                      })
                    }
                    className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                  >
                    <option value={2}>Stereo (2 ch)</option>
                    <option value={1}>Mono (1 ch)</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">
                    Input Gain ({Math.round(draft.audio.gain * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={draft.audio.gain}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        audio: { ...draft.audio, gain: Number(e.target.value) },
                      })
                    }
                    className="w-full"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Audio Monitoring</span>
                  <select
                    value={draft.audio.monitoring}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        audio: {
                          ...draft.audio,
                          monitoring: e.target.value as EngineSourceRecord['audio']['monitoring'],
                        },
                      })
                    }
                    className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                  >
                    <option value="off">Monitor Off</option>
                    <option value="monitor-only">Monitor Only</option>
                    <option value="monitor-and-output">Monitor and Output</option>
                  </select>
                </label>
              </div>
            </div>
          )}

          {tab === 'transform' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Fit Mode</span>
                  <select
                    value={draft.transform.fitMode}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        transform: {
                          ...draft.transform,
                          fitMode: e.target.value as EngineSourceRecord['transform']['fitMode'],
                        },
                      })
                    }
                    className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                  >
                    <option value="cover">Cover (Fill)</option>
                    <option value="contain">Contain (Fit)</option>
                    <option value="stretch">Stretch</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">
                    Opacity ({Math.round(draft.transform.opacity * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={draft.transform.opacity}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        transform: { ...draft.transform, opacity: Number(e.target.value) },
                      })
                    }
                    className="w-full mt-2"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Rotation (°)</span>
                  <input
                    type="number"
                    min={-360}
                    max={360}
                    value={draft.transform.rotation}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        transform: { ...draft.transform, rotation: Number(e.target.value) || 0 },
                      })
                    }
                    className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                  />
                </label>
              </div>
              <div className="grid grid-cols-4 gap-2 pt-2 border-t border-white/[0.06]">
                {(['top', 'right', 'bottom', 'left'] as const).map((edge) => (
                  <label key={edge} className="block space-y-1">
                    <span className="text-[11px] text-slate-400 capitalize">
                      Crop {edge} (%)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={Math.round(draft.transform.crop[edge] * 100)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          transform: {
                            ...draft.transform,
                            crop: {
                              ...draft.transform.crop,
                              [edge]: Math.max(0, Math.min(0.9, (Number(e.target.value) || 0) / 100)),
                            },
                          },
                        })
                      }
                      className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {tab === 'filters' && (
            <div className="space-y-2">
              {draft.filters.length === 0 ? (
                <p className="text-[11px] text-slate-400">
                  No source filters configured yet. Add a per-source color grade or audio filter when needed.
                </p>
              ) : (
                draft.filters.map((filter, idx) => (
                  <div
                    key={filter.id}
                    className="flex items-center justify-between rounded border border-white/[0.08] bg-[#0B0E14] px-3 py-2"
                  >
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={filter.enabled}
                        onChange={(e) => {
                          const next = [...draft.filters];
                          next[idx] = { ...filter, enabled: e.target.checked };
                          setDraft({ ...draft, filters: next });
                        }}
                      />
                      <span className="font-medium">{filter.label}</span>
                    </label>
                    <span className="font-mono text-[10px] uppercase text-slate-500">
                      {filter.type}
                    </span>
                  </div>
                ))
              )}
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    filters: [
                      ...draft.filters,
                      {
                        id: `flt-${Date.now()}`,
                        type: isAudioLike ? 'gain' : 'color-grade',
                        label: isAudioLike ? 'Gain Boost' : 'Color Correction',
                        enabled: true,
                        params: {},
                      },
                    ],
                  })
                }
                className="h-7 px-3 rounded border border-white/10 bg-white/[0.06] hover:bg-white/[0.12] text-[11px]"
              >
                + Add {isAudioLike ? 'Audio Filter' : 'Video Filter'}
              </button>
            </div>
          )}

          {tab === 'advanced' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-5">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.videoProperties.autoReconnect}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        videoProperties: {
                          ...draft.videoProperties,
                          autoReconnect: e.target.checked,
                        },
                      })
                    }
                  />
                  <span>Auto-reconnect on disconnect</span>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Connect Timeout (ms)</span>
                  <input
                    type="number"
                    min={2000}
                    max={60000}
                    step={1000}
                    value={draft.videoProperties.connectTimeoutMs}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        videoProperties: {
                          ...draft.videoProperties,
                          connectTimeoutMs: Number(e.target.value) || 15000,
                        },
                      })
                    }
                    className="h-8 w-32 rounded bg-[#0B0E14] border border-white/10 px-2"
                  />
                </label>
              </div>
              {isCameraLike && (
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/[0.06]">
                  {(
                    [
                      ['exposure', 'Exposure'],
                      ['focus', 'Focus'],
                      ['whiteBalance', 'White Balance (K)'],
                      ['brightness', 'Brightness'],
                      ['contrast', 'Contrast'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="block space-y-1">
                      <span className="text-[11px] text-slate-400">
                        {label} <span className="text-slate-600">(auto if blank)</span>
                      </span>
                      <input
                        type="number"
                        value={draft.videoProperties[key] ?? ''}
                        placeholder="Auto"
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            videoProperties: {
                              ...draft.videoProperties,
                              [key]: e.target.value === '' ? null : Number(e.target.value),
                            },
                          })
                        }
                        className="w-full h-8 rounded bg-[#0B0E14] border border-white/10 px-2"
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/[0.08] bg-[#131720] px-4 py-2.5">
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="h-8 px-3 rounded border border-white/10 bg-white/[0.04] hover:bg-white/[0.1] text-[11px] text-slate-300 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restore Defaults</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-4 rounded border border-white/10 bg-white/[0.04] hover:bg-white/[0.1] text-[11px] text-slate-200"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSave}
              className="h-8 px-4 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-[11px] font-semibold text-white"
            >
              {busy ? 'Applying...' : 'Apply'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
