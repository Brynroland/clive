import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Download,
  FolderOpen,
  HardDrive,
  Loader2,
  Pause,
  Play,
  Square,
  Video,
} from 'lucide-react';
import {
  RecordingDestination,
  RecordingErrorInfo,
  RecordingFormat,
  RecordingLiveMetrics,
  RecordingMode,
  RecordingResolution,
  RecordingConfiguration,
  RecordingPresetMode,
} from '../../types/broadcast';
import { RecorderStatus } from '../../hooks/useSermonRecorder';
import { formatBytes, formatTimecode } from '../../utils/formatters';
import { RECORDING_RESOLUTION_OPTIONS } from '../../utils/recordingQuality';
import {
  OBS_REFERENCE_RECORDING_CONFIG,
  createIntelligentQualityConfig,
  createAutomaticPerformanceConfig,
} from '../../utils/recordingPreset';

interface RecordingDockProps {
  recordingMode: RecordingMode;
  onChangeRecordingMode: (mode: RecordingMode) => void;
  recordingFormat: RecordingFormat;
  onChangeRecordingFormat: (format: RecordingFormat) => void;
  recordingResolution: RecordingResolution;
  onChangeRecordingResolution: (resolution: RecordingResolution) => void;
  recordingConfig: RecordingConfiguration;
  onChangeRecordingConfig: (config: RecordingConfiguration) => void;
  encoderStatus: {
    ffmpegAvailable: boolean;
    encoders: { software: boolean; nvenc: boolean; qsv: boolean; amf: boolean };
  } | null;
  onRestoreOBSReference: () => void;
  recordingDestination: RecordingDestination;
  onChangeRecordingDestination: (dest: RecordingDestination) => void;
  recordingFilePrefix: string;
  onChangeRecordingFilePrefix: (prefix: string) => void;
  folderName: string | null;
  folderError: string | null;
  onPickFolder: () => void;
  serverSubfolder: string;
  onChangeServerSubfolder: (sub: string) => void;
  recordingStatus: RecorderStatus;
  recordingSeconds: number;
  recordedBytes: number;
  landscapeBytes: number;
  portraitBytes: number;
  recordingError: string | null;
  lastErrorInfo?: RecordingErrorInfo | null;
  encoderNotice?: string | null;
  liveMetrics?: RecordingLiveMetrics | null;
  lastSavedMessage: string | null;
  onStartRecording: () => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onStopRecording: () => void;
  recordingsCount: number;
  onViewRecordings: () => void;
}

const DEST_OPTIONS: Array<{
  id: RecordingDestination;
  label: string;
  icon: typeof Download;
}> = [
  { id: 'download', label: 'Downloads', icon: Download },
  { id: 'folder', label: 'Local Folder', icon: FolderOpen },
  { id: 'server', label: 'Server Folder', icon: HardDrive },
  { id: 'archive', label: 'Archive Only', icon: Archive },
];

export function RecordingDock({
  recordingMode,
  onChangeRecordingMode,
  recordingFormat,
  onChangeRecordingFormat,
  recordingResolution,
  onChangeRecordingResolution,
  recordingConfig,
  onChangeRecordingConfig,
  encoderStatus,
  onRestoreOBSReference,
  recordingDestination,
  onChangeRecordingDestination,
  recordingFilePrefix,
  onChangeRecordingFilePrefix,
  folderName,
  folderError,
  onPickFolder,
  serverSubfolder,
  onChangeServerSubfolder,
  recordingStatus,
  recordingSeconds,
  recordedBytes,
  landscapeBytes,
  portraitBytes,
  recordingError,
  lastErrorInfo,
  encoderNotice,
  liveMetrics,
  lastSavedMessage,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onStopRecording,
  recordingsCount,
  onViewRecordings,
}: RecordingDockProps) {
  const isBusy = recordingStatus !== 'idle';
  const isSaving = recordingStatus === 'saving';

  const [serverInfo, setServerInfo] = useState<{ rootDir: string; subfolders: string[] }>({
    rootDir: 'recordings/',
    subfolders: [],
  });
  const [sysDiag, setSysDiag] = useState<{
    cpuCores: number;
    memory: { totalBytes: number; freeBytes: number; processRssBytes: number };
    storage: { availableBytes: number; totalBytes: number; lowSpaceWarning: boolean };
    recommendedProfile: 'low-performance' | 'balanced' | 'high-quality';
    recommendedReason: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/recordings/server-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.rootDir) {
          setServerInfo({
            rootDir: data.rootDir,
            subfolders: Array.isArray(data.subfolders) ? data.subfolders : [],
          });
        }
      })
      .catch(() => {});
    fetch('/api/media/diagnostics', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data && typeof data.cpuCores === 'number') {
          setSysDiag(data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [lastSavedMessage]);

  const cleanPrefix = (recordingFilePrefix || 'sanctuary-service')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'sanctuary-service';

  const previewFilename =
    recordingMode === 'dual'
      ? `${cleanPrefix}_16x9.${recordingFormat} + _9x16.${recordingFormat}`
      : recordingMode === 'single-portrait'
      ? `${cleanPrefix}_9x16.${recordingFormat}`
      : `${cleanPrefix}_16x9.${recordingFormat}`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_290px] gap-3 items-stretch">
      {/* Column 1: Mode, Format & Filename */}
      <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-2.5 flex flex-col justify-between gap-2 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-slate-100">Format &amp; Layout</span>
          <span className="font-mono text-[10px] text-slate-400">
            {RECORDING_RESOLUTION_OPTIONS.find((option) => option.value === recordingResolution)?.label} output
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div className="flex items-center gap-0.5 bg-[#131720] border border-white/[0.06] rounded p-0.5">
            {(
              [
                { id: 'single-landscape', label: '16:9' },
                { id: 'single-portrait', label: '9:16' },
                { id: 'dual', label: 'Dual' },
              ] as Array<{ id: RecordingMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isBusy}
                onClick={() => onChangeRecordingMode(opt.id)}
                className={`flex-1 h-6 rounded text-[11px] font-medium transition-colors disabled:opacity-50 whitespace-nowrap ${
                  recordingMode === opt.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 bg-[#131720] border border-white/[0.06] rounded p-0.5">
            {(
              [
                { id: 'webm', label: 'WebM' },
                { id: 'mp4', label: 'MP4' },
                { id: 'mkv', label: 'MKV' },
              ] as Array<{ id: RecordingFormat; label: string }>
            ).map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                disabled={isBusy || recordingConfig.presetMode === 'obs-reference'}
                onClick={() => onChangeRecordingFormat(fmt.id)}
                className={`flex-1 h-6 rounded text-[11px] font-mono font-semibold transition-colors disabled:opacity-50 whitespace-nowrap ${
                  recordingFormat === fmt.id
                    ? 'bg-slate-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {fmt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="recording-preset-mode" className="text-[10.5px] text-slate-400">
            Recording configuration
          </label>
          <select
            id="recording-preset-mode"
            value={recordingConfig.presetMode}
            disabled={isBusy}
            onChange={(event) => {
              const presetMode = event.target.value as RecordingPresetMode;
              if (presetMode === 'obs-reference') {
                onChangeRecordingConfig({ ...OBS_REFERENCE_RECORDING_CONFIG });
                onChangeRecordingFormat(OBS_REFERENCE_RECORDING_CONFIG.format);
              } else if (presetMode === 'intelligent-quality') {
                const encoder = encoderStatus?.encoders.qsv
                  ? 'qsv'
                  : encoderStatus?.encoders.nvenc
                  ? 'nvenc'
                  : encoderStatus?.encoders.amf
                  ? 'amf'
                  : encoderStatus?.encoders.software
                  ? 'x264'
                  : 'auto';
                onChangeRecordingConfig(createIntelligentQualityConfig(encoder, recordingConfig.resolution));
              } else {
                onChangeRecordingConfig(createAutomaticPerformanceConfig(
                  { recordResolution: recordingConfig.resolution, recordBitrateKbps: recordingConfig.bitrateKbps },
                  encoderStatus?.encoders.qsv
                    ? 'qsv'
                    : encoderStatus?.encoders.nvenc
                    ? 'nvenc'
                    : encoderStatus?.encoders.amf
                    ? 'amf'
                    : encoderStatus?.encoders.software
                    ? 'x264'
                    : 'auto'
                ));
              }
            }}
            className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100 disabled:opacity-50"
          >
            <option value="obs-reference">OBS Reference · CBR 5000</option>
            <option value="intelligent-quality">Intelligent Quality</option>
            <option value="automatic-performance">Automatic Performance</option>
          </select>
          <div className="grid grid-cols-2 gap-1.5 text-[9.5px] text-slate-400">
            <span>{recordingConfig.encoder === 'qsv' ? 'Intel Quick Sync' : recordingConfig.encoder === 'nvenc' ? 'NVIDIA NVENC' : recordingConfig.encoder === 'amf' ? 'AMD AMF' : recordingConfig.encoder === 'x264' ? 'x264' : 'Auto encoder'}</span>
            <span className="text-right font-mono uppercase">{recordingConfig.rateControl}</span>
            {recordingConfig.presetMode === 'obs-reference' && (
              <>
                <span>5000 Kbps · TU4</span>
                <span className="text-right">High · 2 s · 3 B</span>
              </>
            )}
            {recordingConfig.presetMode === 'intelligent-quality' && (
              <>
                <span>Quality {recordingConfig.qualityLevel}</span>
                <span className="text-right">{recordingConfig.format.toUpperCase()}</span>
              </>
            )}
            {recordingConfig.presetMode === 'automatic-performance' && (
              <>
                <span>{recordingConfig.encodingWorkload} workload</span>
                <span className="text-right">{recordingConfig.previewQuality} preview</span>
              </>
            )}
          </div>
          {recordingConfig.presetMode === 'obs-reference' && recordingConfig.encoder === 'qsv' && !encoderStatus?.encoders.qsv && (
            <p className="text-[9.5px] leading-snug text-amber-400">
              Intel Quick Sync was not detected. The exact OBS preset cannot be reproduced on this computer.
            </p>
          )}
          <details className="rounded border border-white/[0.06] px-2 py-1">
            <summary className="cursor-pointer text-[9.5px] text-slate-300">Encoder parameters</summary>
            <div className="mt-1 grid grid-cols-2 gap-1.5">
              {([
                ['Encoder', 'encoder', ['auto', 'qsv', 'nvenc', 'amf', 'x264']],
                ['Rate control', 'rateControl', ['cbr', 'icq', 'cqp', 'crf']],
                ['Profile', 'profile', ['baseline', 'main', 'high']],
                ['Target usage', 'targetUsage', ['tu1', 'tu2', 'tu3', 'tu4', 'tu5', 'tu6', 'tu7']],
                ['Latency', 'latency', ['normal', 'low']],
              ] as Array<[string, keyof RecordingConfiguration, string[]]>).map(([label, key, options]) => (
                <label key={key} className="text-[9px] text-slate-500">
                  {label}
                  <select
                    aria-label={label}
                    value={String(recordingConfig[key])}
                    disabled={isBusy || recordingConfig.presetMode === 'obs-reference'}
                    onChange={(event) => onChangeRecordingConfig({
                      ...recordingConfig,
                      [key]: event.target.value,
                    })}
                    className="mt-0.5 h-6 w-full rounded bg-[#131720] border border-white/10 px-1 font-mono text-[9.5px] text-slate-200 disabled:opacity-50"
                  >
                    {options.map((option) => <option key={option} value={option}>{option.toUpperCase()}</option>)}
                  </select>
                </label>
              ))}
              <label className="text-[9px] text-slate-500">
                Bitrate Kbps
                <input
                  type="number"
                  aria-label="Recording bitrate"
                  min={250}
                  max={100000}
                  value={recordingConfig.bitrateKbps}
                  disabled={isBusy || recordingConfig.presetMode === 'obs-reference'}
                  onChange={(event) => onChangeRecordingConfig({
                    ...recordingConfig,
                    bitrateKbps: Math.max(250, Math.min(100000, Number(event.target.value) || 250)),
                  })}
                  className="mt-0.5 h-6 w-full rounded bg-[#131720] border border-white/10 px-1 font-mono text-[9.5px] text-slate-200 disabled:opacity-50"
                />
              </label>
              <label className="text-[9px] text-slate-500">
                Frame rate
                <select
                  aria-label="Recording frame rate"
                  value={recordingConfig.fps}
                  disabled={isBusy}
                  onChange={(event) => onChangeRecordingConfig({
                    ...recordingConfig,
                    fps: Number(event.target.value) === 60 ? 60 : 30,
                  })}
                  className="mt-0.5 h-6 w-full rounded bg-[#131720] border border-white/10 px-1 font-mono text-[9.5px] text-slate-200 disabled:opacity-50"
                >
                  <option value={30}>30 FPS</option>
                  <option value={60}>60 FPS</option>
                </select>
              </label>
            </div>
          </details>
          <button
            type="button"
            disabled={isBusy}
            onClick={onRestoreOBSReference}
            className="h-6 w-full rounded border border-white/[0.08] text-[9.5px] text-slate-300 hover:bg-white/[0.07] disabled:opacity-50"
          >
            Restore OBS Reference Defaults
          </button>
        </div>

        <div className="space-y-1">
          <label htmlFor="recording-resolution" className="text-[10.5px] text-slate-400">
            Recording quality
          </label>
          <select
            id="recording-resolution"
            aria-label="Recording resolution"
            value={recordingResolution}
            disabled={isBusy}
            onChange={(event) =>
              onChangeRecordingResolution(event.target.value as RecordingResolution)
            }
            className="h-7 w-full rounded bg-[#131720] border border-white/10 px-2 font-mono text-[11px] text-slate-100 disabled:opacity-50"
          >
            {RECORDING_RESOLUTION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label} · {option.width}×{option.height}
              </option>
            ))}
          </select>
          <p className="text-[9.5px] leading-snug text-slate-500">
            1080p renders natively at 1920×1080. Use 720p on low-spec PCs to save CPU/GPU.
          </p>
        </div>

        <div className="space-y-1">
          <input
            type="text"
            disabled={isBusy}
            value={recordingFilePrefix}
            onChange={(e) => onChangeRecordingFilePrefix(e.target.value)}
            aria-label="Recording filename prefix"
            placeholder="Filename prefix (e.g. sunday-service)"
            className="w-full h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11.5px] text-slate-100 placeholder:text-slate-500 disabled:opacity-50"
          />
          <div className="font-mono text-[10px] text-slate-500 truncate" title={previewFilename}>
            File: {previewFilename}
          </div>
        </div>
      </div>

      {/* Column 2: Where to Record & Save To */}
      <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-2.5 flex flex-col justify-between gap-2 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-slate-100">
            Save Destination
          </span>
          <span className="text-[10px] text-slate-400 truncate">
            Choose where recordings are saved
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-[#131720] border border-white/[0.06] rounded p-0.5">
          {DEST_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = recordingDestination === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isBusy}
                onClick={() => onChangeRecordingDestination(opt.id)}
                className={`h-7 px-1.5 rounded text-[10.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap disabled:opacity-50 ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {recordingDestination === 'folder' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={onPickFolder}
              className="h-7 px-3 rounded bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/45 text-[11px] font-semibold text-blue-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Browse Folder</span>
            </button>
            <span className="text-[11px] text-slate-300 truncate font-mono">
              {folderName ? `/${folderName}` : 'Choose a folder before recording'}
            </span>
          </div>
        )}

        {recordingDestination === 'server' && (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                disabled={isBusy}
                value={serverSubfolder}
                onChange={(e) => onChangeServerSubfolder(e.target.value)}
                list="server-rec-subfolders"
                aria-label="Server recording subfolder"
                placeholder="Optional subfolder (e.g. 2026-sermons)"
                className="flex-1 h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11px] font-mono text-slate-100 placeholder:text-slate-500 min-w-0 disabled:opacity-50"
              />
              <datalist id="server-rec-subfolders">
                {serverInfo.subfolders.map((sub) => (
                  <option key={sub} value={sub} />
                ))}
              </datalist>
              {typeof window !== 'undefined' && window.bryneticDesktop?.isDesktop && (
                <button
                  type="button"
                  onClick={() => void window.bryneticDesktop?.openRecordingsFolder()}
                  className="h-7 px-2.5 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-200 text-[10.5px] font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <FolderOpen className="w-3 h-3" />
                  <span>Open</span>
                </button>
              )}
            </div>
            <div className="text-[10px] font-mono text-slate-500 truncate" title={`${serverInfo.rootDir}/${serverSubfolder}`}>
              Path: recordings/{serverSubfolder ? `${serverSubfolder}/` : ''}
            </div>
            <p className="text-[9.5px] leading-snug text-emerald-400/90">
              Direct-to-disk streaming active — constant low RAM with OBS-grade FFmpeg encoding.
            </p>
          </div>
        )}

        {recordingDestination === 'download' && (
          <div className="text-[11px] text-slate-400 leading-snug">
            Saves automatically to your browser <strong className="text-slate-200">Downloads</strong> folder when stopped (staggered in Dual mode so both files download).
          </div>
        )}

        {recordingDestination === 'archive' && (
          <div className="text-[11px] text-slate-400 leading-snug">
            Keeps recordings inside the in-app <strong className="text-slate-200">Recordings</strong> archive for preview and manual download.
          </div>
        )}

        {sysDiag && (
          <div className="rounded border border-white/[0.06] bg-[#131720] px-2 py-1.5 text-[9.5px] font-mono text-slate-300 space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-slate-400">
                <Activity className="w-3 h-3 text-emerald-400 shrink-0" />
                <span>
                  {sysDiag.cpuCores}c · {formatBytes(sysDiag.memory.freeBytes)} free RAM
                </span>
              </span>
              <span className={sysDiag.storage.lowSpaceWarning ? 'text-amber-400' : 'text-slate-400'}>
                {sysDiag.storage.availableBytes > 0
                  ? `${formatBytes(sysDiag.storage.availableBytes)} free`
                  : 'Disk N/A'}
              </span>
            </div>
            <div className="text-[9px] text-slate-400 truncate" title={sysDiag.recommendedReason}>
              Profile: <span className="uppercase text-slate-200">{sysDiag.recommendedProfile}</span> — {sysDiag.recommendedReason}
            </div>
          </div>
        )}

        {encoderNotice && (
          <p
            className="text-[10px] text-amber-300 flex items-start gap-1 leading-snug"
            title={encoderNotice}
          >
            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
            <span>{encoderNotice}</span>
          </p>
        )}

        {(folderError || recordingError || lastErrorInfo) && (
          <div
            className="text-[10px] text-amber-400 leading-snug space-y-0.5"
            title={lastErrorInfo?.technicalDetail || recordingError || folderError || ''}
          >
            <p className="truncate font-medium">
              {lastErrorInfo ? `${lastErrorInfo.code}: ${lastErrorInfo.message}` : (recordingError || folderError)}
            </p>
            {lastErrorInfo?.recommendedAction && (
              <p className="text-[9.5px] text-slate-400 truncate">
                {lastErrorInfo.recommendedAction}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Column 3: Live Counters & Transport */}
      <div className="flex flex-col justify-between gap-2 lg:border-l lg:border-white/[0.08] lg:pl-3 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-[22px] leading-none font-semibold text-slate-100">
              {formatTimecode(recordingSeconds)}
            </span>
            <span
              className={`font-mono text-[10px] font-semibold ${
                recordingStatus === 'recording'
                  ? 'text-red-400'
                  : recordingStatus === 'paused'
                  ? 'text-amber-400'
                  : recordingStatus === 'saving'
                  ? 'text-blue-400'
                  : 'text-slate-500'
              }`}
            >
              {recordingStatus === 'recording'
                ? 'REC'
                : recordingStatus === 'paused'
                ? 'PAUSED'
                : recordingStatus === 'saving'
                ? 'SAVING'
                : 'READY'}
            </span>
          </div>
          <button
            type="button"
            onClick={onViewRecordings}
            className="text-[11px] text-blue-400 hover:text-blue-300 font-medium whitespace-nowrap"
          >
            Archive ({recordingsCount})
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-300 bg-[#0B0E14] border border-white/[0.06] rounded px-2.5 py-1.5">
          {recordingMode === 'dual' ? (
            <>
              <span className="text-slate-400">
                16:9 <strong className="text-slate-100">{formatBytes(landscapeBytes)}</strong>
              </span>
              <span className="text-slate-400">
                9:16 <strong className="text-blue-300">{formatBytes(portraitBytes)}</strong>
              </span>
            </>
          ) : (
            <>
              <span className="text-slate-400">Captured Size</span>
              <strong className="text-slate-100">{formatBytes(recordedBytes)}</strong>
            </>
          )}
        </div>

        {recordingStatus === 'recording' && liveMetrics && (
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-mono tabular-nums bg-[#0B0E14] border border-white/[0.06] rounded px-2 py-1">
            <span className={liveMetrics.encodingLag ? 'text-amber-400' : 'text-slate-300'}>
              {liveMetrics.fps.toFixed(1)} FPS{liveMetrics.encodingLag ? ' · LAG' : ''}
            </span>
            <span className="text-right text-slate-300">
              {Math.round(liveMetrics.bitrateKbps)} kbps
            </span>
            <span className="text-slate-400">
              Drop {liveMetrics.droppedFrames} · Dup {liveMetrics.dupFrames}
            </span>
            <span className="text-right text-slate-400">
              {liveMetrics.writeSpeedBps > 0 ? `${formatBytes(liveMetrics.writeSpeedBps)}/s` : 'Disk I/O'}
            </span>
          </div>
        )}

        {isSaving ? (
          <div className="text-[10.5px] text-blue-300 inline-flex items-center gap-1.5 truncate">
            <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            <span>Finalizing {recordingFormat.toUpperCase()}...</span>
          </div>
        ) : lastSavedMessage ? (
          <div className="text-[10.5px] text-emerald-400 truncate" title={lastSavedMessage}>
            {lastSavedMessage}
          </div>
        ) : null}

        <div className="flex items-center gap-1.5 mt-auto">
          {recordingStatus === 'idle' ? (
            <button
              type="button"
              disabled={recordingDestination === 'folder' && !folderName}
              onClick={onStartRecording}
              title={
                recordingDestination === 'folder' && !folderName
                  ? 'Choose a Local Folder before recording.'
                  : undefined
              }
              className="w-full h-9 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Video className="w-3.5 h-3.5 shrink-0" />
              <span>
                {recordingMode === 'dual'
                  ? `Record Dual (${recordingFormat.toUpperCase()})`
                  : recordingMode === 'single-portrait'
                  ? `Record 9:16 (${recordingFormat.toUpperCase()})`
                  : `Record 16:9 (${recordingFormat.toUpperCase()})`}
              </span>
            </button>
          ) : isSaving ? (
            <button
              type="button"
              disabled
              className="w-full h-9 rounded bg-blue-600/70 text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Saving...</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={
                  recordingStatus === 'paused' ? onResumeRecording : onPauseRecording
                }
                className="flex-1 h-9 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[12px] font-medium inline-flex items-center justify-center gap-1.5"
              >
                {recordingStatus === 'paused' ? (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Resume</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onStopRecording}
                className="flex-1 h-9 rounded bg-red-600 hover:bg-red-500 text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop &amp; Save</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
