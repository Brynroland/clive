import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MediaVerificationInfo,
  RecordingDestination,
  RecordingErrorInfo,
  RecordingFormat,
  RecordingItem,
  RecordingLiveMetrics,
  RecordingMode,
  RecordingResolution,
  RecordingConfiguration,
} from '../types/broadcast';
import { generateId } from '../utils/formatters';
import { saveInputAsset } from '../utils/playlistStorage';
import {
  getRecordingDimensions,
  getRecordingFormatFromMimeType,
} from '../utils/recordingQuality';

export type RecorderStatus = 'idle' | 'recording' | 'paused' | 'saving';

interface UseSermonRecorderOptions {
  getLandscapeCanvas: () => HTMLCanvasElement | null;
  getPortraitCanvas: () => HTMLCanvasElement | null;
  getAudioTrack: () => MediaStreamTrack | null;
  createAudioTrack?: () => { track: MediaStreamTrack; cleanup: () => void } | null;
  onRecordingComplete: (item: RecordingItem) => void;
  defaultTitle: string;
  defaultSpeaker: string;
  videoBitrateKbps?: number;
  audioBitrateKbps?: number;
  recordingMode: RecordingMode;
  recordingResolution: RecordingResolution;
  recordingFormat: RecordingFormat;
  recordingConfig: RecordingConfiguration;
  recordingDestination: RecordingDestination;
  recordingFilePrefix: string;
  folderHandle: FileSystemDirectoryHandle | null;
  folderName: string | null;
  serverSubfolder?: string;
}

interface ActiveTrackRecorder {
  recorder: MediaRecorder;
  stopCapture: () => void;
  chunks: Blob[];
  mimeType: string;
  aspectRatio: '16:9' | '9:16';
  bytes: number;
  audioCleanup: (() => void) | null;
  finalized: boolean;
  directWs?: WebSocket | null;
  directReady?: boolean;
  directSendChain?: Promise<void>;
  directResultPromise?: Promise<{
    ok: boolean;
    fileName?: string;
    relativePath?: string;
    sizeBytes?: number;
    format?: RecordingFormat;
    encoder?: string;
    error?: string;
    verification?: MediaVerificationInfo;
    remuxedRelativePath?: string;
    remuxWarning?: string;
    structuredError?: RecordingErrorInfo;
  }> | null;
}

interface RecordedSessionMeta {
  mode: RecordingMode;
  format: RecordingFormat;
  destination: RecordingDestination;
  filePrefix: string;
  title: string;
  speaker: string;
  folderHandle: FileSystemDirectoryHandle | null;
  folderName: string | null;
  serverSubfolder: string;
  durationSeconds: number;
  downloadIndex: number;
  resolution: RecordingResolution;
}

function getPreferredMimeTypes(format: RecordingFormat): string[] {
  // Prefer H.264 High Profile (640028/64001F, CABAC + B-frames) over Baseline (42E01E),
  // which delivers ~25-40% better visual quality per bit on the same CPU/GPU budget.
  const h264HighToBaseline = [
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1.64001F,mp4a.40.2',
    'video/mp4;codecs=avc1.4D4028,mp4a.40.2',
    'video/mp4;codecs=avc1.4D401F,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4;codecs=h264,aac',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1',
    'video/mp4',
  ];

  if (format === 'mp4') {
    return [
      ...h264HighToBaseline,
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
  }
  if (format === 'mkv') {
    return [
      ...h264HighToBaseline,
      'video/x-matroska;codecs=vp8,opus',
      'video/x-matroska;codecs=vp9,opus',
      'video/x-matroska',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm',
    ];
  }
  return [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
}

function pickSupportedMimeType(format: RecordingFormat): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const list = getPreferredMimeTypes(format);
  return list.find((type) => {
    try {
      return MediaRecorder.isTypeSupported(type);
    } catch {
      return false;
    }
  }) ?? '';
}

function sanitizeFileBase(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'sanctuary-recording';
}

function buildTimestampStamp(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(
    d.getHours()
  )}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function triggerBrowserDownload(blobUrl: string, fileName: string, delayMs = 0) {
  window.setTimeout(() => {
    try {
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      window.setTimeout(() => {
        a.remove();
      }, 250);
    } catch {
      // ignore download cancellation
    }
  }, delayMs);
}

async function writeBlobToFolder(
  handle: FileSystemDirectoryHandle,
  fileName: string,
  blob: Blob
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const permHandle = handle as unknown as {
      queryPermission?: (opts: { mode: string }) => Promise<string>;
    };
    if (typeof permHandle.queryPermission === 'function') {
      const state = await permHandle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted') {
        return {
          ok: false,
          error: 'Folder write permission is unavailable. Re-select the folder before recording.',
        };
      }
    }
    const fileHandle = await handle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to write file to selected folder.',
    };
  }
}

function createMediaRecorderWithFallback(
  stream: MediaStream,
  chosenMime: string,
  videoBitrate: number,
  audioBitrate: number
): MediaRecorder {
  const attempts: MediaRecorderOptions[] = [];
  if (chosenMime) {
    attempts.push({
      mimeType: chosenMime,
      videoBitsPerSecond: videoBitrate,
      audioBitsPerSecond: audioBitrate,
    });
    attempts.push({ mimeType: chosenMime });
  }
  attempts.push({ videoBitsPerSecond: videoBitrate, audioBitsPerSecond: audioBitrate });
  attempts.push({});

  let lastErr: unknown;
  for (const opts of attempts) {
    try {
      return new MediaRecorder(stream, opts);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('MediaRecorder could not be created.');
}

function createRecordingCapture(
  sourceCanvas: HTMLCanvasElement,
  aspectRatio: '16:9' | '9:16',
  resolution: RecordingResolution,
  fps: number
): { stream: MediaStream; stop: () => void } {
  const { width, height } = getRecordingDimensions(resolution, aspectRatio);

  // Zero-copy fast path: when the requested recording resolution matches the
  // program canvas (e.g. 1280×720 or 720×1280), capture directly from it instead
  // of allocating a second canvas and resampling every frame via rAF.
  if (sourceCanvas.width === width && sourceCanvas.height === height) {
    const stream = sourceCanvas.captureStream(fps);
    return {
      stream,
      stop: () => {
        stream.getVideoTracks().forEach((track) => track.stop());
      },
    };
  }

  const captureCanvas = document.createElement('canvas');
  captureCanvas.width = width;
  captureCanvas.height = height;
  const context = captureCanvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Could not create the recording video canvas.');

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'medium';
  const copyFrame = () => context.drawImage(sourceCanvas, 0, 0, width, height);
  copyFrame();

  const stream = captureCanvas.captureStream(fps);
  const intervalMs = 1000 / Math.max(1, fps);
  let lastCopy = performance.now();
  let stopped = false;
  let rafId = 0;
  const tick = (now: number) => {
    if (stopped) return;
    if (now - lastCopy >= intervalMs - 1) {
      lastCopy = now;
      copyFrame();
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);

  return {
    stream,
    stop: () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      stream.getVideoTracks().forEach((track) => track.stop());
    },
  };
}

async function convertBlobFormat(
  blob: Blob,
  targetFormat: RecordingFormat,
  recordingConfig: RecordingConfiguration
): Promise<{ blob: Blob; format: RecordingFormat; mimeType: string; warning?: string }> {
  const actualFormat = getRecordingFormatFromMimeType(blob.type) ?? 'webm';
  if (targetFormat === actualFormat) {
    return { blob, format: actualFormat, mimeType: blob.type || `video/${actualFormat}` };
  }

  try {
    const params = new URLSearchParams({
      format: targetFormat,
      preset: recordingConfig.presetMode,
      encoder: recordingConfig.encoder,
      rateControl: recordingConfig.rateControl,
      bitrate: String(recordingConfig.bitrateKbps),
      quality: String(recordingConfig.qualityLevel),
      targetUsage: recordingConfig.targetUsage,
      profile: recordingConfig.profile,
      keyframeSeconds: String(recordingConfig.keyframeIntervalSeconds),
      latency: recordingConfig.latency,
      bFrames: String(recordingConfig.bFrames),
      audioTrack: String(recordingConfig.audioTrack),
      audioBitrate: String(recordingConfig.audioBitrateKbps),
      resolution: recordingConfig.resolution,
      fps: String(recordingConfig.fps),
    });
    const resp = await fetch(`/api/recordings/convert?${params.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'application/octet-stream' },
      body: blob,
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      const msg =
        typeof data?.error === 'string'
          ? data.error
          : resp.status === 413
          ? 'Recording exceeded the server conversion size limit.'
          : `Server conversion returned ${resp.status}.`;
      return {
        blob,
        format: actualFormat,
        mimeType: blob.type || `video/${actualFormat}`,
        warning: `Saved as ${actualFormat.toUpperCase()} (conversion skipped: ${msg})`,
      };
    }
    if (resp.headers.get('X-Converted-Format') !== targetFormat) {
      throw new Error(`The server did not return the requested ${targetFormat.toUpperCase()} format.`);
    }
    const converted = await resp.blob();
    const mimeType =
      targetFormat === 'mp4'
        ? 'video/mp4'
        : targetFormat === 'mkv'
        ? 'video/x-matroska'
        : 'video/webm';
    const recordingWarning = resp.headers.get('X-Recording-Warning');
    return {
      blob: converted.type ? converted : new Blob([converted], { type: mimeType }),
      format: targetFormat,
      mimeType,
      warning: recordingWarning || undefined,
    };
  } catch (err) {
    return {
      blob,
      format: actualFormat,
      mimeType: blob.type || `video/${actualFormat}`,
      warning: `Saved as ${actualFormat.toUpperCase()} (${err instanceof Error ? err.message : 'conversion failed'}).`,
    };
  }
}

export function useSermonRecorder({
  getLandscapeCanvas,
  getPortraitCanvas,
  getAudioTrack,
  createAudioTrack,
  onRecordingComplete,
  defaultTitle,
  defaultSpeaker,
  videoBitrateKbps = 6000,
  audioBitrateKbps = 192,
  recordingMode,
  recordingFormat,
  recordingConfig,
  recordingDestination,
  recordingFilePrefix,
  folderHandle,
  folderName,
  serverSubfolder = '',
  recordingResolution,
}: UseSermonRecorderOptions) {
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [recordedBytes, setRecordedBytes] = useState(0);
  const [landscapeBytes, setLandscapeBytes] = useState(0);
  const [portraitBytes, setPortraitBytes] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lastErrorInfo, setLastErrorInfo] = useState<RecordingErrorInfo | null>(null);
  const [lastSavedMessage, setLastSavedMessage] = useState<string | null>(null);
  const [liveMetrics, setLiveMetrics] = useState<RecordingLiveMetrics | null>(null);
  const [lastVerification, setLastVerification] = useState<MediaVerificationInfo | null>(null);
  const [encoderNotice, setEncoderNotice] = useState<string | null>(null);

  const activeRecordersRef = useRef<ActiveTrackRecorder[]>([]);
  const timerRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);
  const timerEpochRef = useRef(0);
  const elapsedBaseRef = useRef(0);
  const stopSafetyTimerRef = useRef<number | null>(null);
  const sessionMetaRef = useRef<RecordedSessionMeta | null>(null);
  const pendingStopsRef = useRef(0);
  const savedFilesRef = useRef<string[]>([]);
  const startingRecordingRef = useRef(false);
  const stopRequestedDuringStartRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const clearSafetyTimer = useCallback(() => {
    if (stopSafetyTimerRef.current !== null) {
      window.clearTimeout(stopSafetyTimerRef.current);
      stopSafetyTimerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    clearTimer();
    timerEpochRef.current = performance.now();
    elapsedBaseRef.current = elapsedRef.current;
    timerRef.current = window.setInterval(() => {
      const nextElapsed = elapsedBaseRef.current +
        Math.floor((performance.now() - timerEpochRef.current) / 1000);
      if (nextElapsed === elapsedRef.current) return;
      elapsedRef.current = nextElapsed;
      setElapsedSeconds(elapsedRef.current);
    }, 200);
  }, [clearTimer]);

  const recalcBytes = useCallback(() => {
    let hBytes = 0;
    let vBytes = 0;
    for (const r of activeRecordersRef.current) {
      if (r.aspectRatio === '9:16') vBytes += r.bytes;
      else hBytes += r.bytes;
    }
    setLandscapeBytes(hBytes);
    setPortraitBytes(vBytes);
    setRecordedBytes(hBytes + vBytes);
  }, []);

  const finishTrackEntry = useCallback(
    async (entry: ActiveTrackRecorder, meta: RecordedSessionMeta) => {
      if (entry.finalized) return;
      entry.finalized = true;

      if (entry.audioCleanup) {
        entry.audioCleanup();
        entry.audioCleanup = null;
      }
      entry.stopCapture();

      // Fast path: direct-to-disk FFmpeg recording already wrote the file
      // with constant tiny RAM (zero Blob accumulation in browser memory).
      if (entry.directWs && entry.directReady) {
        if (entry.directSendChain) {
          await entry.directSendChain.catch(() => {});
        }
        try {
          if (entry.directWs.readyState === WebSocket.OPEN) {
            entry.directWs.send(JSON.stringify({ type: 'stop' }));
          }
        } catch {}
        const result = entry.directResultPromise ? await entry.directResultPromise : null;
        try {
          entry.directWs.close();
        } catch {}
        entry.directWs = null;
        entry.chunks = [];

        if (result?.ok) {
          const finalFormat = result.format ?? meta.format;
          const ratioSlug = entry.aspectRatio === '9:16' ? '9x16' : '16x9';
          const savedToLabel =
            meta.destination === 'folder'
              ? meta.folderName || 'Selected Folder'
              : result.relativePath || result.fileName || 'recordings/';
          const suffix =
            meta.mode === 'dual'
              ? entry.aspectRatio === '9:16'
                ? ' (9:16 Portrait)'
                : ' (16:9 Landscape)'
              : entry.aspectRatio === '9:16'
              ? ' (9:16)'
              : '';
          const mimeType =
            finalFormat === 'mp4'
              ? 'video/mp4'
              : finalFormat === 'mkv'
              ? 'video/x-matroska'
              : 'video/webm';
          onRecordingComplete({
            id: generateId(entry.aspectRatio === '9:16' ? 'rec-v' : 'rec-h'),
            title: `${meta.title}${suffix}`,
            speaker: meta.speaker || 'Guest Speaker',
            createdAt: new Date().toISOString(),
            durationSeconds: Math.max(1, meta.durationSeconds),
            sizeBytes: result.sizeBytes ?? entry.bytes,
            mimeType,
            hasLiveBlob: false,
            aspectRatio: entry.aspectRatio,
            resolution: meta.resolution,
            format: finalFormat,
            fileName: result.fileName,
            destination: meta.destination,
            savedToLabel,
          });
          if (result.verification) {
            setLastVerification(result.verification);
          }
          if (result.remuxWarning) {
            setError(result.remuxWarning);
          }
          const verifyLabel = result.verification?.ok
            ? ` · Verified ${result.verification.video.width}×${result.verification.video.height}`
            : '';
          const remuxLabel = result.remuxedRelativePath ? ` · Remuxed MP4 ready` : '';
          savedFilesRef.current.push(
            `${ratioSlug} ${finalFormat.toUpperCase()} → ${savedToLabel}${verifyLabel}${remuxLabel}`
          );
        } else {
          if (result?.structuredError) {
            setLastErrorInfo(result.structuredError);
            setError(
              `${result.structuredError.code}: ${result.structuredError.message} (${result.structuredError.recommendedAction})`
            );
          } else {
            setError(result?.error || `Direct-to-disk recording failed for ${entry.aspectRatio}.`);
          }
        }

        pendingStopsRef.current -= 1;
        if (pendingStopsRef.current <= 0) {
          clearTimer();
          clearSafetyTimer();
          activeRecordersRef.current = [];
          sessionMetaRef.current = null;
          setLiveMetrics(null);
          if (savedFilesRef.current.length > 0) {
            setLastSavedMessage(`Saved: ${savedFilesRef.current.join(' · ')}`);
          }
          setStatus('idle');
          setElapsedSeconds(0);
          setRecordedBytes(0);
          setLandscapeBytes(0);
          setPortraitBytes(0);
        }
        return;
      }

      if (entry.directWs) {
        try {
          entry.directWs.close();
        } catch {}
        entry.directWs = null;
      }

      const rawBlob = new Blob(entry.chunks, { type: entry.mimeType });
      // Release raw chunk array immediately to halve peak RAM during conversion/save on low-spec PCs
      entry.chunks = [];
      if (rawBlob.size > 0) {
        const keepNativeFormat =
          meta.destination === 'folder' && window.bryneticDesktop?.isDesktop;
        const nativeFormat = getRecordingFormatFromMimeType(rawBlob.type) ?? 'webm';
        const { blob: finalBlob, format: finalFormat, mimeType: finalMime, warning } = keepNativeFormat
          ? {
              blob: rawBlob,
              format: nativeFormat,
              mimeType: rawBlob.type || `video/${nativeFormat}`,
              warning:
                nativeFormat === meta.format
                  ? undefined
                  : `Saved as ${nativeFormat.toUpperCase()} to avoid slow post-recording conversion.`,
            }
          : await convertBlobFormat(rawBlob, meta.format, recordingConfig);

        if (warning) setError(warning);

        const stamp = buildTimestampStamp();
        const ratioSlug = entry.aspectRatio === '9:16' ? '9x16' : '16x9';
        const basePrefix = sanitizeFileBase(meta.filePrefix || meta.title);
        const fileName =
          meta.mode === 'dual'
            ? `${basePrefix}_${ratioSlug}_${stamp}.${finalFormat}`
            : `${basePrefix}_${ratioSlug}_${stamp}.${finalFormat}`;

        const blobUrl = URL.createObjectURL(finalBlob);
        let savedToLabel = 'Archive';
        let destinationSaveSucceeded = true;
        const recordingId = generateId(entry.aspectRatio === '9:16' ? 'rec-v' : 'rec-h');
        let archiveStorageId: string | undefined;

        if (meta.destination === 'folder') {
          if (meta.folderHandle) {
            const writeRes = await writeBlobToFolder(meta.folderHandle, fileName, finalBlob);
            if (writeRes.ok) {
              savedToLabel = meta.folderName || 'Selected Folder';
            } else {
              destinationSaveSucceeded = false;
              savedToLabel = 'Folder save failed';
              setError(`Could not save to the selected folder: ${writeRes.error}`);
            }
          } else if (window.bryneticDesktop?.isDesktop && meta.folderName) {
            try {
              const fileData = new Uint8Array(await finalBlob.arrayBuffer());
              await window.bryneticDesktop.saveRecordingFile(fileName, fileData);
              savedToLabel = meta.folderName;
            } catch (err) {
              destinationSaveSucceeded = false;
              savedToLabel = 'Folder save failed';
              setError(
                `Could not save to the selected folder: ${
                  err instanceof Error ? err.message : 'Unable to write the recording file.'
                }`
              );
            }
          } else {
            destinationSaveSucceeded = false;
            savedToLabel = 'Folder not selected';
            setError('Local Folder is selected, but no folder is available. Choose the folder before recording.');
          }
        } else if (meta.destination === 'server') {
          try {
            const params = new URLSearchParams({
              filename: fileName,
              ...(meta.serverSubfolder ? { subfolder: meta.serverSubfolder } : {}),
            });
            const resp = await fetch(`/api/recordings/save?${params.toString()}`, {
              method: 'POST',
              headers: { 'Content-Type': finalMime || 'application/octet-stream' },
              body: finalBlob,
            });
            if (!resp.ok) {
              const errData = await resp.json().catch(() => ({}));
              throw new Error(errData?.error || `Server save returned ${resp.status}`);
            }
            const data = (await resp.json()) as { relativePath?: string };
            savedToLabel = data.relativePath || `recordings/${fileName}`;
          } catch (err) {
            destinationSaveSucceeded = false;
            savedToLabel = 'Server save failed';
            setError(`Could not save to the server folder: ${err instanceof Error ? err.message : 'error'}`);
          }
        } else if (meta.destination === 'archive') {
          try {
            await saveInputAsset(recordingId, finalBlob);
            archiveStorageId = recordingId;
          } catch (error) {
            destinationSaveSucceeded = false;
            savedToLabel = 'Archive save failed';
            setError(
              `Could not persist the recording in the in-app archive: ${
                error instanceof Error ? error.message : 'storage error'
              }`
            );
          }
        } else if (meta.destination === 'download') {
          triggerBrowserDownload(blobUrl, fileName, meta.downloadIndex * 450);
          meta.downloadIndex += 1;
          savedToLabel = 'Downloads';
        }

        const suffix =
          meta.mode === 'dual'
            ? entry.aspectRatio === '9:16'
              ? ' (9:16 Portrait)'
              : ' (16:9 Landscape)'
            : entry.aspectRatio === '9:16'
            ? ' (9:16)'
            : '';

        const item: RecordingItem = {
          id: recordingId,
          title: `${meta.title}${suffix}`,
          speaker: meta.speaker || 'Guest Speaker',
          createdAt: new Date().toISOString(),
          durationSeconds: Math.max(1, meta.durationSeconds),
          sizeBytes: finalBlob.size,
          mimeType: finalMime,
          blobUrl,
          hasLiveBlob: true,
          aspectRatio: entry.aspectRatio,
          resolution: meta.resolution,
          format: finalFormat,
          fileName,
          archiveStorageId,
          destination: meta.destination,
          savedToLabel,
        };
        onRecordingComplete(item);
        if (destinationSaveSucceeded) {
          savedFilesRef.current.push(`${ratioSlug} ${finalFormat.toUpperCase()} → ${savedToLabel}`);
        }
      } else {
        setError(`No video data was captured for the ${entry.aspectRatio} track.`);
      }

      pendingStopsRef.current -= 1;
      if (pendingStopsRef.current <= 0) {
        clearTimer();
        clearSafetyTimer();
        activeRecordersRef.current = [];
        sessionMetaRef.current = null;
        if (savedFilesRef.current.length > 0) {
          setLastSavedMessage(`Saved: ${savedFilesRef.current.join(' · ')}`);
        }
        setStatus('idle');
        setElapsedSeconds(0);
        setRecordedBytes(0);
        setLandscapeBytes(0);
        setPortraitBytes(0);
      }
    },
    [clearSafetyTimer, clearTimer, onRecordingComplete, recordingConfig]
  );

  const startRecording = useCallback(async () => {
    if (startingRecordingRef.current || activeRecordersRef.current.length > 0) return;

    setError(null);
    setLastErrorInfo(null);
    setEncoderNotice(null);
    setLiveMetrics(null);
    setLastSavedMessage(null);
    savedFilesRef.current = [];

    if (
      recordingDestination === 'folder' &&
      !folderHandle &&
      !(window.bryneticDesktop?.isDesktop && folderName)
    ) {
      setError('Choose a Local Folder before starting the recording.');
      return;
    }

    const targets: Array<{ canvas: HTMLCanvasElement; aspectRatio: '16:9' | '9:16' }> = [];

    if (recordingMode === 'single-landscape' || recordingMode === 'dual') {
      const c = getLandscapeCanvas();
      if (c && typeof c.captureStream === 'function') {
        targets.push({ canvas: c, aspectRatio: '16:9' });
      }
    }

    if (recordingMode === 'single-portrait' || recordingMode === 'dual') {
      const c = getPortraitCanvas();
      if (c && typeof c.captureStream === 'function') {
        targets.push({ canvas: c, aspectRatio: '9:16' });
      }
    }

    if (targets.length === 0) {
      setError('Canvas recording is not supported in this browser.');
      return;
    }

    if (recordingMode === 'dual' && targets.length < 2) {
      setError('Dual recording needs both 16:9 and 9:16 canvases ready.');
      return;
    }

    const created: ActiveTrackRecorder[] = [];
    const meta: RecordedSessionMeta = {
      mode: recordingMode,
      format: recordingFormat,
      destination: recordingDestination,
      filePrefix: recordingFilePrefix,
      title: defaultTitle || `Sunday Service ${new Date().toLocaleDateString()}`,
      speaker: defaultSpeaker || 'Guest Speaker',
      folderHandle,
      folderName,
      serverSubfolder,
      durationSeconds: 1,
      downloadIndex: 0,
      resolution: recordingConfig.resolution,
    };

    try {
      const chosenMime = pickSupportedMimeType(recordingFormat);

      elapsedRef.current = 0;
      setElapsedSeconds(0);
      setRecordedBytes(0);
      setLandscapeBytes(0);
      setPortraitBytes(0);
      startingRecordingRef.current = true;
      stopRequestedDuringStartRef.current = false;
      sessionMetaRef.current = meta;
      pendingStopsRef.current = 0;

      const captureFps = recordingConfig.fps;
      // Mark recording active before encoder allocation. Yield once per output
      // so the browser can paint REC immediately and never block the canvas loop.
      setStatus('recording');
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      for (let targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
        const { canvas, aspectRatio } = targets[targetIndex];
        if (targetIndex > 0) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        }
        if (stopRequestedDuringStartRef.current) break;
        const capture = createRecordingCapture(canvas, aspectRatio, recordingConfig.resolution, captureFps);
        const stream = capture.stream;
        let audioCleanup: (() => void) | null = null;

        try {
          // Give each recorder its own independent Web Audio track (crucial for Dual mode)
          const dedicated = createAudioTrack?.() ?? null;
          if (dedicated && dedicated.track.readyState === 'live') {
            stream.addTrack(dedicated.track);
            audioCleanup = dedicated.cleanup;
          } else {
            const fallbackTrack = getAudioTrack();
            if (fallbackTrack && fallbackTrack.readyState === 'live') {
              if (targets.length > 1) {
                try {
                  const cloned = fallbackTrack.clone();
                  stream.addTrack(cloned);
                  audioCleanup = () => cloned.stop();
                } catch {
                  stream.addTrack(fallbackTrack);
                }
              } else {
                stream.addTrack(fallbackTrack);
              }
            }
          }

          const videoBitrate = recordingConfig.bitrateKbps * 1000;
          const audioBitrate = recordingConfig.audioBitrateKbps * 1000;

          const recorder = createMediaRecorderWithFallback(
            stream,
            chosenMime,
            videoBitrate,
            audioBitrate
          );

          const entry: ActiveTrackRecorder = {
            recorder,
            stopCapture: capture.stop,
            chunks: [],
            mimeType: recorder.mimeType || chosenMime || 'video/webm',
            aspectRatio,
            bytes: 0,
            audioCleanup,
            finalized: false,
            directWs: null,
            directReady: false,
            directSendChain: Promise.resolve(),
            directResultPromise: null,
          };

          // Stream desktop Local Folder recordings to FFmpeg while recording so Stop
          // only finalizes the output instead of converting the complete Blob.
          const useDirectDiskRecording =
            meta.destination === 'server' ||
            (meta.destination === 'folder' && window.bryneticDesktop?.isDesktop);
          if (useDirectDiskRecording && typeof WebSocket !== 'undefined') {
            try {
              const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
              const ws = new WebSocket(`${protocol}//${window.location.host}/ws/record`);
              const stamp = buildTimestampStamp();
              const ratioSlug = aspectRatio === '9:16' ? '9x16' : '16x9';
              const basePrefix = sanitizeFileBase(meta.filePrefix || meta.title);
              const fileName = `${basePrefix}_${ratioSlug}_${stamp}.${meta.format}`;
              entry.directWs = ws;
              entry.directResultPromise = new Promise((resolve) => {
                let settled = false;
                const finish = (payload: {
                  ok: boolean;
                  fileName?: string;
                  relativePath?: string;
                  sizeBytes?: number;
                  format?: RecordingFormat;
                  encoder?: string;
                  error?: string;
                  verification?: MediaVerificationInfo;
                  remuxedRelativePath?: string;
                  remuxWarning?: string;
                  structuredError?: RecordingErrorInfo;
                }) => {
                  if (settled) return;
                  settled = true;
                  resolve(payload);
                };
                ws.onopen = () => {
                  ws.send(
                    JSON.stringify({
                      type: 'start',
                      destination: meta.destination,
                      filename: fileName,
                      subfolder: meta.serverSubfolder,
                      format: meta.format,
                      aspectRatio,
                      preset: recordingConfig.presetMode,
                      encoder: recordingConfig.encoder,
                      rateControl: recordingConfig.rateControl,
                      bitrate: recordingConfig.bitrateKbps,
                      quality: recordingConfig.qualityLevel,
                      targetUsage: recordingConfig.targetUsage,
                      profile: recordingConfig.profile,
                      keyframeSeconds: recordingConfig.keyframeIntervalSeconds,
                      latency: recordingConfig.latency,
                      bFrames: recordingConfig.bFrames,
                      audioBitrate: recordingConfig.audioBitrateKbps,
                      resolution: recordingConfig.resolution,
                      fps: recordingConfig.fps,
                    })
                  );
                };
                ws.onmessage = (msgEvent) => {
                  if (typeof msgEvent.data !== 'string') return;
                  try {
                    const msg = JSON.parse(msgEvent.data) as {
                      type?: string;
                      ok?: boolean;
                      fileName?: string;
                      relativePath?: string;
                      sizeBytes?: number;
                      format?: RecordingFormat;
                      encoder?: string;
                      error?: string;
                      fallbackNotice?: string;
                      verification?: MediaVerificationInfo;
                      remuxedRelativePath?: string;
                      remuxWarning?: string;
                      structuredError?: RecordingErrorInfo;
                      encodedFrames?: number;
                      fps?: number;
                      bitrateKbps?: number;
                      droppedFrames?: number;
                      dupFrames?: number;
                      fileSizeBytes?: number;
                      writeSpeedBps?: number;
                      elapsedSeconds?: number;
                      encodingLag?: boolean;
                    };
                    if (msg.type === 'started') {
                      entry.directReady = true;
                      if (msg.fallbackNotice) setEncoderNotice(msg.fallbackNotice);
                      // Flush any early chunks queued before the socket confirmed start, strictly in order
                      if (entry.chunks.length > 0 && ws.readyState === WebSocket.OPEN) {
                        const early = entry.chunks.splice(0, entry.chunks.length);
                        for (const blob of early) {
                          entry.directSendChain = (entry.directSendChain ?? Promise.resolve()).then(
                            async () => {
                              try {
                                const buf = await blob.arrayBuffer();
                                if (entry.directWs === ws && ws.readyState === WebSocket.OPEN) {
                                  ws.send(buf);
                                }
                              } catch {}
                            }
                          );
                        }
                      }
                    } else if (msg.type === 'progress') {
                      setLiveMetrics({
                        encodedFrames: Number(msg.encodedFrames) || 0,
                        fps: Number(msg.fps) || 0,
                        bitrateKbps: Number(msg.bitrateKbps) || 0,
                        droppedFrames: Number(msg.droppedFrames) || 0,
                        dupFrames: Number(msg.dupFrames) || 0,
                        fileSizeBytes: Number(msg.fileSizeBytes) || 0,
                        writeSpeedBps: Number(msg.writeSpeedBps) || 0,
                        elapsedSeconds: Number(msg.elapsedSeconds) || 0,
                        encodingLag: Boolean(msg.encodingLag),
                        encoderName: entry.aspectRatio,
                      });
                    } else if (msg.type === 'stopped') {
                      finish({
                        ok: Boolean(msg.ok),
                        fileName: msg.fileName,
                        relativePath: msg.relativePath,
                        sizeBytes: msg.sizeBytes,
                        format: msg.format,
                        encoder: msg.encoder,
                        error: msg.error,
                        verification: msg.verification,
                        remuxedRelativePath: msg.remuxedRelativePath,
                        remuxWarning: msg.remuxWarning,
                        structuredError: msg.structuredError,
                      });
                    } else if (msg.type === 'error' && !entry.directReady) {
                      entry.directWs = null;
                      if (msg.structuredError) setLastErrorInfo(msg.structuredError);
                      finish({ ok: false, error: msg.error, structuredError: msg.structuredError });
                    }
                  } catch {}
                };
                ws.onerror = () => {
                  if (!entry.directReady) {
                    entry.directWs = null;
                    finish({ ok: false, error: 'Direct-to-disk socket unavailable.' });
                  }
                };
                ws.onclose = () => {
                  finish({ ok: false, error: 'Direct-to-disk connection closed before save completed.' });
                };
              });
            } catch {
              entry.directWs = null;
            }
          }

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              entry.bytes += ev.data.size;
              if (entry.directWs && entry.directReady && entry.directWs.readyState === WebSocket.OPEN) {
                const ws = entry.directWs;
                const chunk = ev.data;
                if (ws.bufferedAmount > 8 * 1024 * 1024) {
                  setEncoderNotice(
                    'Recording queue is backing up — try 720p or 30 FPS for smoother audio/video sync.'
                  );
                  return;
                }
                entry.directSendChain = (entry.directSendChain ?? Promise.resolve()).then(
                  async () => {
                    try {
                      if (entry.directWs !== ws || ws.readyState !== WebSocket.OPEN) return;
                      const buf = await chunk.arrayBuffer();
                      if (entry.directWs === ws && ws.readyState === WebSocket.OPEN) {
                        ws.send(buf);
                      }
                    } catch {}
                  }
                );
              } else {
                entry.chunks.push(ev.data);
              }
              recalcBytes();
            }
          };

          recorder.onstop = () => {
            void finishTrackEntry(entry, meta);
          };

          recorder.onerror = () => {
            setError(`Recording error on ${aspectRatio} track.`);
          };

          recorder.start(useDirectDiskRecording ? 250 : 1000);
          created.push(entry);
          activeRecordersRef.current = [...created];
          pendingStopsRef.current += 1;
          if (created.length === 1) startTimer();
        } catch (err) {
          capture.stop();
          audioCleanup?.();
          throw err;
        }
      }

      startingRecordingRef.current = false;
      stopRequestedDuringStartRef.current = false;
      if (created.length === 0) {
        pendingStopsRef.current = 0;
        sessionMetaRef.current = null;
        clearTimer();
        clearSafetyTimer();
        elapsedRef.current = 0;
        elapsedBaseRef.current = 0;
        setStatus('idle');
        setElapsedSeconds(0);
        setLiveMetrics(null);
      }
    } catch (err) {
      startingRecordingRef.current = false;
      // Clean up any already-started track if the second track failed
      for (const entry of created) {
        try {
          if (entry.recorder.state !== 'inactive') entry.recorder.stop();
        } catch {}
        entry.audioCleanup?.();
      }
      activeRecordersRef.current = [];
      sessionMetaRef.current = null;
      const msg = err instanceof Error ? err.message : 'Unable to start recording.';
      setError(msg);
      setStatus('idle');
    }
  }, [
    clearSafetyTimer,
    clearTimer,
    createAudioTrack,
    defaultSpeaker,
    defaultTitle,
    audioBitrateKbps,
    finishTrackEntry,
    folderHandle,
    folderName,
    getAudioTrack,
    getLandscapeCanvas,
    getPortraitCanvas,
    recalcBytes,
    recordingDestination,
    recordingFilePrefix,
    recordingFormat,
    recordingConfig,
    recordingMode,
    recordingResolution,
    serverSubfolder,
    startTimer,
    videoBitrateKbps,
  ]);

  const pauseRecording = useCallback(() => {
    activeRecordersRef.current.forEach(({ recorder }) => {
      try {
        if (recorder.state === 'recording') recorder.pause();
      } catch {}
    });
    clearTimer();
    setStatus('paused');
  }, [clearTimer]);

  const resumeRecording = useCallback(() => {
    activeRecordersRef.current.forEach(({ recorder }) => {
      try {
        if (recorder.state === 'paused') recorder.resume();
      } catch {}
    });
    startTimer();
    setStatus('recording');
  }, [startTimer]);

  const stopRecording = useCallback(() => {
    const entries = activeRecordersRef.current;
    if (entries.length === 0) {
      if (startingRecordingRef.current) {
        stopRequestedDuringStartRef.current = true;
        setStatus('saving');
      }
      return;
    }
    if (startingRecordingRef.current) {
      stopRequestedDuringStartRef.current = true;
    }

    clearTimer();
    if (sessionMetaRef.current) {
      sessionMetaRef.current.durationSeconds = Math.max(1, elapsedRef.current);
    }
    setStatus('saving');

    const meta = sessionMetaRef.current;
    entries.forEach((entry) => {
      try {
        if (entry.recorder.state !== 'inactive') {
          entry.recorder.stop();
        } else if (meta) {
          void finishTrackEntry(entry, meta);
        }
      } catch {
        if (meta) void finishTrackEntry(entry, meta);
      }
    });

    // Safety fallback so UI never hangs in 'saving' if a browser stalls an onstop event
    clearSafetyTimer();
    stopSafetyTimerRef.current = window.setTimeout(() => {
      const m = sessionMetaRef.current;
      if (!m) return;
      activeRecordersRef.current.forEach((entry) => {
        if (!entry.finalized) {
          void finishTrackEntry(entry, m);
        }
      });
    }, 8000);
  }, [clearSafetyTimer, clearTimer, finishTrackEntry]);

  useEffect(() => {
    return () => {
      clearTimer();
      clearSafetyTimer();
      activeRecordersRef.current.forEach((entry) => {
        try {
          if (entry.recorder.state !== 'inactive') entry.recorder.stop();
        } catch {}
        try {
          entry.directWs?.close();
        } catch {}
        entry.chunks = [];
        entry.stopCapture();
        entry.audioCleanup?.();
      });
    };
  }, [clearSafetyTimer, clearTimer]);

  return {
    status,
    elapsedSeconds,
    recordedBytes,
    landscapeBytes,
    portraitBytes,
    error,
    lastErrorInfo,
    lastSavedMessage,
    liveMetrics,
    lastVerification,
    encoderNotice,
    clearError: () => {
      setError(null);
      setLastErrorInfo(null);
    },
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
  };
}
