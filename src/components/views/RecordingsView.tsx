import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Film,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Video,
  Wrench,
} from 'lucide-react';
import { MediaVerificationInfo, RecordingItem } from '../../types/broadcast';
import { RecorderStatus } from '../../hooks/useSermonRecorder';
import { formatBytes, formatDateShort, formatTimecode } from '../../utils/formatters';

interface RecordingsViewProps {
  recordings: RecordingItem[];
  onRenameRecording: (id: string, title: string, speaker: string) => void;
  onDeleteRecording: (id: string) => void;
  onStartRecordingFromArchive: () => void;
  recordingStatus: RecorderStatus;
  compact?: boolean;
}

interface ServerRecordingFile {
  fileName: string;
  relativePath: string;
  subfolder: string;
  sizeBytes: number;
  modifiedAt: string;
}

interface IncompleteRecordingFile {
  fileName: string;
  relativePath: string;
  sizeBytes: number;
  modifiedAt: string;
  reason: string;
}

function getRecordingExtension(rec: RecordingItem): string {
  if (rec.format) return rec.format;
  const mt = (rec.mimeType || '').toLowerCase();
  if (mt.includes('mp4')) return 'mp4';
  if (mt.includes('quicktime') || mt.includes('mov')) return 'mov';
  if (mt.includes('matroska') || mt.includes('mkv')) return 'mkv';
  return 'webm';
}

export function RecordingsView({
  recordings,
  onRenameRecording,
  onDeleteRecording,
  onStartRecordingFromArchive,
  recordingStatus,
  compact = false,
}: RecordingsViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    recordings[0]?.id ?? null
  );
  const [serverFiles, setServerFiles] = useState<ServerRecordingFile[]>([]);
  const [incompleteFiles, setIncompleteFiles] = useState<IncompleteRecordingFile[]>([]);
  const [selectedServerPath, setSelectedServerPath] = useState<string | null>(null);
  const [verifications, setVerifications] = useState<Record<string, MediaVerificationInfo>>({});
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);

  const selected = recordings.find((r) => r.id === selectedId) ?? recordings[0];
  const selectedServerFile =
    serverFiles.find((f) => f.relativePath === selectedServerPath) ?? serverFiles[0] ?? null;

  const refreshServerLibrary = useCallback(async () => {
    try {
      const [filesRes, incRes] = await Promise.all([
        fetch('/api/recordings/files', { cache: 'no-store' }),
        fetch('/api/recordings/incomplete', { cache: 'no-store' }),
      ]);
      if (filesRes.ok) {
        const data = (await filesRes.json()) as { files?: ServerRecordingFile[] };
        setServerFiles(Array.isArray(data.files) ? data.files : []);
      }
      if (incRes.ok) {
        const incData = (await incRes.json()) as { incomplete?: IncompleteRecordingFile[] };
        setIncompleteFiles(Array.isArray(incData.incomplete) ? incData.incomplete : []);
      }
    } catch {
      // ignore transient network errors when refreshing server list
    }
  }, []);

  useEffect(() => {
    if (compact) return;
    void refreshServerLibrary();
  }, [compact, recordingStatus, refreshServerLibrary]);

  useEffect(() => {
    setConfirmDeletePath(null);
    if (selectedServerFile) {
      setRenameDraft(selectedServerFile.fileName.replace(/\.[^.]+$/, ''));
    }
  }, [selectedServerFile?.relativePath]);

  const handleDownload = (rec: RecordingItem) => {
    if (!rec.blobUrl) return;
    const a = document.createElement('a');
    a.href = rec.blobUrl;
    const ext = getRecordingExtension(rec);
    const safeName = rec.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    a.download = rec.fileName || `${safeName || 'sermon-recording'}.${ext}`;
    a.click();
  };

  const handleVerifyServerFile = async (relativePath: string) => {
    setBusyPath(relativePath);
    setActionNotice(null);
    try {
      const resp = await fetch('/api/media/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relativePath }),
      });
      const data = (await resp.json()) as MediaVerificationInfo & { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || `Verification failed (${resp.status}).`);
      }
      setVerifications((prev) => ({ ...prev, [relativePath]: data }));
      setActionNotice({
        kind: data.ok ? 'ok' : 'error',
        text: data.ok
          ? `Verified ${data.fileName}: ${data.video.codec.toUpperCase()} ${data.video.width}×${data.video.height} @ ${data.video.fps} FPS (${data.durationSeconds}s).`
          : `Inspection found issues in ${data.fileName}: ${data.issues.join(' ')}`,
      });
    } catch (err) {
      setActionNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'FFprobe inspection failed.',
      });
    } finally {
      setBusyPath(null);
    }
  };

  const handleRemuxServerFile = async (relativePath: string, targetFormat: 'mp4' | 'mov' | 'mkv') => {
    setBusyPath(relativePath);
    setActionNotice(null);
    try {
      const resp = await fetch('/api/media/remux', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relativePath, targetFormat }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        fileName?: string;
        relativePath?: string;
        verification?: MediaVerificationInfo;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Lossless remux failed.');
      }
      if (data.relativePath && data.verification) {
        setVerifications((prev) => ({ ...prev, [data.relativePath!]: data.verification! }));
        setSelectedServerPath(data.relativePath);
      }
      setActionNotice({
        kind: 'ok',
        text: `Losslessly remuxed (no re-encode) → ${data.fileName}. Original master preserved.`,
      });
      await refreshServerLibrary();
    } catch (err) {
      setActionNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Remux failed.',
      });
    } finally {
      setBusyPath(null);
    }
  };

  const handleRecoverServerFile = async (relativePath: string) => {
    setBusyPath(relativePath);
    setActionNotice(null);
    try {
      const resp = await fetch('/api/media/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relativePath }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        fileName?: string;
        relativePath?: string;
        verification?: MediaVerificationInfo;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Recovery could not salvage playable frames.');
      }
      if (data.relativePath && data.verification) {
        setVerifications((prev) => ({ ...prev, [data.relativePath!]: data.verification! }));
        setSelectedServerPath(data.relativePath);
      }
      setActionNotice({
        kind: 'ok',
        text: `Recovered playable file → ${data.fileName}. Original file preserved.`,
      });
      await refreshServerLibrary();
    } catch (err) {
      setActionNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Recovery failed.',
      });
    } finally {
      setBusyPath(null);
    }
  };

  const handleRenameServerFile = async (relativePath: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    setBusyPath(relativePath);
    setActionNotice(null);
    try {
      const resp = await fetch('/api/recordings/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relativePath, newFileName: trimmed }),
      });
      const data = (await resp.json()) as { ok?: boolean; relativePath?: string; fileName?: string; error?: string };
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Rename failed.');
      setSelectedServerPath(data.relativePath ?? null);
      setActionNotice({ kind: 'ok', text: `Renamed to ${data.fileName}.` });
      await refreshServerLibrary();
    } catch (err) {
      setActionNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Rename failed.' });
    } finally {
      setBusyPath(null);
    }
  };

  const handleDeleteServerFile = async (file: ServerRecordingFile) => {
    setConfirmDeletePath(null);
    setBusyPath(file.relativePath);
    setActionNotice(null);
    try {
      const resp = await fetch(`/api/recordings/file?path=${encodeURIComponent(file.relativePath)}`, {
        method: 'DELETE',
      });
      if (!resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Delete failed.');
      }
      setActionNotice({ kind: 'ok', text: `Deleted ${file.fileName}.` });
      if (selectedServerPath === file.relativePath) setSelectedServerPath(null);
      await refreshServerLibrary();
    } catch (err) {
      setActionNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusyPath(null);
    }
  };

  if (compact) {
    if (recordings.length === 0) {
      return (
        <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md px-4 py-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-white/[0.05] flex items-center justify-center text-slate-400 shrink-0">
              <Film className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-slate-100">
                No sermon recordings yet
              </div>
              <p className="text-[11.5px] text-slate-400 truncate">
                Start recording from Audio &amp; Rec or the monitor bar to save broadcast recordings with overlays.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onStartRecordingFromArchive}
            className="h-8 px-3.5 rounded bg-red-600 hover:bg-red-500 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Video className="w-3.5 h-3.5" />
            <span>{recordingStatus !== 'idle' ? 'Open Recorder' : 'New Recording'}</span>
          </button>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 lg:grid-cols-[220px_320px_minmax(0,1fr)] gap-3 items-stretch">
        <div className="bg-black rounded-md overflow-hidden border border-white/[0.08] h-[124px] flex items-center justify-center">
          {selected?.hasLiveBlob && selected.blobUrl ? (
            <video
              key={selected.blobUrl}
              src={selected.blobUrl}
              controls
              className="w-full h-full object-contain"
            />
          ) : (
            <div className="text-center px-3 text-[11px] text-slate-400 flex flex-col items-center gap-1">
              <Film className="w-4 h-4 text-slate-500" />
              <span>Open Archive to play server files</span>
            </div>
          )}
        </div>

        {selected && (
          <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-2.5 flex flex-col justify-between gap-2">
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={selected.title}
                onChange={(e) => onRenameRecording(selected.id, e.target.value, selected.speaker)}
                aria-label="Sermon title"
                placeholder="Sermon Title"
                className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11.5px] text-slate-100 min-w-0"
              />
              <input
                type="text"
                value={selected.speaker}
                onChange={(e) => onRenameRecording(selected.id, selected.title, e.target.value)}
                aria-label="Speaker"
                placeholder="Speaker"
                className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11.5px] text-slate-100 min-w-0"
              />
            </div>

            <div className="text-[10.5px] font-mono tabular-nums text-slate-400 truncate">
              {selected.aspectRatio ?? '16:9'}
              {selected.resolution ? ` · ${selected.resolution.replace('x', '×')}` : ''}
              {' · '}{getRecordingExtension(selected).toUpperCase()} · {formatTimecode(selected.durationSeconds)} · {formatBytes(selected.sizeBytes)}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!selected.hasLiveBlob || !selected.blobUrl}
                onClick={() => handleDownload(selected)}
                className="flex-1 h-7 px-2.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Download className="w-3 h-3" />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteRecording(selected.id)}
                className="h-7 px-2 rounded bg-white/[0.06] hover:bg-red-600/20 text-slate-300 hover:text-red-400 inline-flex items-center gap-1 text-[11px]"
              >
                <Trash2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onStartRecordingFromArchive}
                className="h-7 px-2.5 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Video className="w-3 h-3" />
                <span>New</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex items-stretch gap-2 overflow-x-auto studio-scroll pb-1 min-w-0">
          {recordings.map((rec) => {
            const active = selected?.id === rec.id;
            return (
              <button
                key={rec.id}
                type="button"
                onClick={() => setSelectedId(rec.id)}
                className={`w-[180px] shrink-0 text-left p-2.5 rounded-md border flex flex-col justify-between transition-colors ${
                  active
                    ? 'bg-blue-500/15 border-blue-500/60'
                    : 'bg-[#0B0E14] border-white/[0.08] hover:border-white/25'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-slate-100 truncate">{rec.title}</div>
                  <div className="text-[10.5px] text-slate-400 truncate mt-0.5">{rec.speaker}</div>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 pt-2 border-t border-white/[0.06]">
                  <span>{rec.aspectRatio ?? '16:9'} · {formatTimecode(rec.durationSeconds)}</span>
                  <span>{formatBytes(rec.sizeBytes)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const activeVerification = selectedServerFile
    ? verifications[selectedServerFile.relativePath]
    : undefined;

  return (
    <div className="max-w-[1280px] mx-auto w-full p-4 lg:p-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div>
          <h1 className="font-display text-[22px] font-semibold tracking-tight text-slate-100">
            Recording Library &amp; File Tools
          </h1>
          <p className="text-[13px] text-slate-400 mt-0.5">
            Verify with FFprobe, losslessly remux MKV → MP4/MOV without re-encoding, and recover incomplete files
          </p>
        </div>

        <div className="flex items-center gap-2">
          {typeof window !== 'undefined' && window.bryneticDesktop?.isDesktop && (
            <button
              type="button"
              onClick={() => void window.bryneticDesktop?.openRecordingsFolder()}
              className="h-9 px-3 rounded-md bg-white/[0.07] hover:bg-white/[0.12] text-slate-200 text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Open Folder</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void refreshServerLibrary()}
            className="h-9 px-3 rounded-md bg-white/[0.07] hover:bg-white/[0.12] text-slate-200 text-[12px] font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Disk</span>
          </button>
          <button
            type="button"
            onClick={onStartRecordingFromArchive}
            className="px-4 py-2 rounded-md bg-red-600 hover:bg-red-500 text-white text-[13px] font-semibold inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Video className="w-4 h-4" />
            <span>{recordingStatus !== 'idle' ? 'Return to Live Recording' : 'New Recording'}</span>
          </button>
        </div>
      </div>

      {actionNotice && (
        <div
          className={`rounded-md border px-3.5 py-2.5 text-[12px] flex items-center gap-2 ${
            actionNotice.kind === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
              : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
          }`}
        >
          {actionNotice.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{actionNotice.text}</span>
        </div>
      )}

      {incompleteFiles.length > 0 && (
        <section className="rounded-md border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-amber-300">
            <AlertTriangle className="w-4 h-4" />
            <span>Incomplete files detected ({incompleteFiles.length})</span>
          </div>
          <div className="space-y-1.5">
            {incompleteFiles.map((file) => (
              <div
                key={file.relativePath}
                className="flex flex-wrap items-center justify-between gap-2 text-[12px] bg-[#0B0E14] rounded px-3 py-2 border border-white/[0.06]"
              >
                <span className="font-mono text-slate-200">
                  {file.fileName} · {formatBytes(file.sizeBytes)} · {file.reason}
                </span>
                <button
                  type="button"
                  disabled={busyPath === file.relativePath}
                  onClick={() => void handleRecoverServerFile(file.relativePath)}
                  className="h-7 px-2.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <Wrench className="w-3 h-3" />
                  <span>Attempt Recovery</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Server Direct-to-Disk Master Recordings */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-slate-100">
          <HardDrive className="w-4 h-4 text-emerald-400" />
          <span>Server Disk Masters ({serverFiles.length})</span>
        </div>

        {serverFiles.length === 0 ? (
          <div className="bg-[#131720] border border-white/[0.08] rounded-md px-5 py-8 text-center text-[12.5px] text-slate-400">
            No server-stored recordings found yet. Select <strong className="text-slate-200">Server Folder</strong> as your recording destination to stream directly to disk with automatic FFprobe verification.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
            {selectedServerFile && (
              <div className="space-y-4">
                <div className="w-full bg-black rounded-md overflow-hidden border border-white/[0.08] aspect-video flex items-center justify-center">
                  <video
                    key={selectedServerFile.relativePath}
                    src={`/api/recordings/stream?path=${encodeURIComponent(selectedServerFile.relativePath)}`}
                    controls
                    className="w-full h-full object-contain"
                  />
                </div>

                <div className="bg-[#131720] border border-white/[0.08] rounded-md p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      className="flex-1 min-w-[180px] h-8 px-2.5 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={busyPath === selectedServerFile.relativePath}
                      onClick={() => void handleRenameServerFile(selectedServerFile.relativePath)}
                      className="h-8 px-3 rounded bg-white/[0.08] hover:bg-white/[0.14] text-[11.5px] font-medium text-slate-100"
                    >
                      Rename
                    </button>
                  </div>

                  <div className="text-[11px] font-mono text-slate-400">
                    {selectedServerFile.relativePath} · {formatBytes(selectedServerFile.sizeBytes)} · {formatDateShort(selectedServerFile.modifiedAt)}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                    <button
                      type="button"
                      disabled={busyPath === selectedServerFile.relativePath}
                      onClick={() => void handleVerifyServerFile(selectedServerFile.relativePath)}
                      className="h-8 px-3 rounded bg-emerald-600/90 hover:bg-emerald-500 text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5"
                    >
                      {busyPath === selectedServerFile.relativePath ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      <span>Inspect (FFprobe)</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyPath === selectedServerFile.relativePath}
                      onClick={() => void handleRemuxServerFile(selectedServerFile.relativePath, 'mp4')}
                      className="h-8 px-3 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <span>Remux → MP4</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyPath === selectedServerFile.relativePath}
                      onClick={() => void handleRemuxServerFile(selectedServerFile.relativePath, 'mov')}
                      className="h-8 px-3 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[11.5px] font-medium"
                    >
                      Remux → MOV
                    </button>
                    <button
                      type="button"
                      disabled={busyPath === selectedServerFile.relativePath}
                      onClick={() => void handleRecoverServerFile(selectedServerFile.relativePath)}
                      className="h-8 px-3 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[11.5px] font-medium inline-flex items-center gap-1"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>Recover</span>
                    </button>
                    <a
                      href={`/api/recordings/stream?path=${encodeURIComponent(selectedServerFile.relativePath)}`}
                      download={selectedServerFile.fileName}
                      className="h-8 px-3 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[11.5px] font-medium inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </a>
                    {confirmDeletePath === selectedServerFile.relativePath ? (
                      <div className="inline-flex items-center gap-1.5 ml-auto">
                        <button
                          type="button"
                          disabled={busyPath === selectedServerFile.relativePath}
                          onClick={() => void handleDeleteServerFile(selectedServerFile)}
                          className="h-8 px-2.5 rounded bg-red-600 hover:bg-red-500 text-white text-[11.5px] font-semibold inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Confirm Delete</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePath(null)}
                          className="h-8 px-2.5 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-200 text-[11.5px]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busyPath === selectedServerFile.relativePath}
                        onClick={() => setConfirmDeletePath(selectedServerFile.relativePath)}
                        className="h-8 px-2.5 rounded bg-white/[0.06] hover:bg-red-600/20 text-slate-300 hover:text-red-400 inline-flex items-center gap-1 text-[11.5px] ml-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>

                  {activeVerification && (
                    <div className="rounded border border-white/[0.08] bg-[#0B0E14] p-3 text-[11px] font-mono space-y-1">
                      <div className={`font-semibold ${activeVerification.ok ? 'text-emerald-400' : 'text-amber-300'}`}>
                        {activeVerification.ok ? 'PASS · Integrity verified' : 'WARN · Issues detected'}
                      </div>
                      <div className="text-slate-300">
                        Video: {activeVerification.video.present ? `${activeVerification.video.codec.toUpperCase()} (${activeVerification.video.profile}) · ${activeVerification.video.width}×${activeVerification.video.height} · ${activeVerification.video.fps} FPS · ${activeVerification.video.pixFmt} · ${activeVerification.video.colorSpace || 'untagged'}` : 'None'}
                      </div>
                      <div className="text-slate-300">
                        Audio: {activeVerification.audio.present ? `${activeVerification.audio.codec.toUpperCase()} · ${activeVerification.audio.sampleRate} Hz · ${activeVerification.audio.channels}ch · ${activeVerification.audio.bitrateKbps} kbps` : 'None'}
                      </div>
                      <div className="text-slate-400">
                        Duration: {activeVerification.durationSeconds}s · Avg Bitrate: {activeVerification.bitrateKbps} kbps · Container: {activeVerification.formatName}
                      </div>
                      {activeVerification.issues.length > 0 && (
                        <div className="text-amber-300 pt-1">
                          {activeVerification.issues.join(' ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="bg-[#131720] border border-white/[0.08] rounded-md divide-y divide-white/[0.06] overflow-hidden">
              {serverFiles.map((file) => {
                const active = selectedServerFile?.relativePath === file.relativePath;
                return (
                  <button
                    key={file.relativePath}
                    type="button"
                    onClick={() => setSelectedServerPath(file.relativePath)}
                    className={`w-full text-left p-3 transition-colors ${
                      active ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="text-[12.5px] font-mono font-medium text-slate-100 truncate">
                      {file.fileName}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10.5px] font-mono text-slate-500">
                      <span>{file.subfolder || 'root'}</span>
                      <span>{formatBytes(file.sizeBytes)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Session Browser Archive */}
      {recordings.length > 0 && (
        <section className="space-y-3 pt-2 border-t border-white/[0.08]">
          <h2 className="text-[14px] font-semibold text-slate-100">
            Current Session Clips ({recordings.length})
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
            {selected && (
              <div className="space-y-4">
                <div
                  className={`w-full bg-black rounded-md overflow-hidden border border-white/[0.08] flex items-center justify-center ${
                    selected.aspectRatio === '9:16' ? 'h-[420px]' : 'aspect-video'
                  }`}
                >
                  {selected.hasLiveBlob && selected.blobUrl ? (
                    <video
                      key={selected.blobUrl}
                      src={selected.blobUrl}
                      controls
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-400 px-6 text-center">
                      <Film className="w-6 h-6 text-slate-500" />
                      <p className="text-[13px]">
                        In-memory preview cleared after reload. Check Server Disk Masters above if saved to Server Folder.
                      </p>
                    </div>
                  )}
                </div>

                <div className="bg-[#131720] border border-white/[0.08] rounded-md p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400">Sermon Title</label>
                      <input
                        type="text"
                        value={selected.title}
                        onChange={(e) => onRenameRecording(selected.id, e.target.value, selected.speaker)}
                        className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 text-[13px] text-slate-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400">Speaker</label>
                      <input
                        type="text"
                        value={selected.speaker}
                        onChange={(e) => onRenameRecording(selected.id, selected.title, e.target.value)}
                        className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 text-[13px] text-slate-100"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.06] text-[12px] text-slate-400">
                    <div className="font-mono tabular-nums">
                      {selected.aspectRatio ?? '16:9'} · {getRecordingExtension(selected).toUpperCase()} · {formatTimecode(selected.durationSeconds)} · {formatBytes(selected.sizeBytes)}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!selected.hasLiveBlob || !selected.blobUrl}
                        onClick={() => handleDownload(selected)}
                        className="h-8 px-3 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[12px] font-semibold inline-flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRecording(selected.id)}
                        className="h-8 px-2.5 rounded bg-white/[0.06] hover:bg-red-600/20 text-slate-300 hover:text-red-400 inline-flex items-center gap-1 text-[12px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="bg-[#131720] border border-white/[0.08] rounded-md divide-y divide-white/[0.06] overflow-hidden">
              {recordings.map((rec) => {
                const active = selected?.id === rec.id;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => setSelectedId(rec.id)}
                    className={`w-full text-left p-3.5 transition-colors ${
                      active ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="text-[13px] font-medium text-slate-100 truncate">{rec.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">{rec.speaker}</div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                      <span>{rec.aspectRatio ?? '16:9'} · {formatTimecode(rec.durationSeconds)}</span>
                      <span>{formatBytes(rec.sizeBytes)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
