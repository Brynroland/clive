import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  ActiveBibleOverlay,
  ActiveLowerThirdOverlay,
  ActiveLyricsOverlay,
  BibleBookmark,
  BibleVerse,
  CameraColorGrade,
  CameraSource,
  CountdownState,
  DockTab,
  FitMode,
  HardwareScanResult,
  LowerThirdPreset,
  OverlayButtonAssignment,
  PgmOutputSettings,
  PortraitFitMode,
  RecordingDestination,
  RecordingFormat,
  RecordingItem,
  RecordingMode,
  RecordingConfiguration,
  RecordingResolution,
  Song,
  SlideshowSlide,
  SplitScreenState,
  StreamSettings,
  TransitionType,
  VideoPlaylistConfig,
  VideoPlaylistItem,
  WorkspaceView,
} from './types/broadcast';
import {
  CURATED_VERSES,
  DEFAULT_STREAM_SETTINGS,
  DEFAULT_PGM_OUTPUT_SETTINGS,
  INITIAL_CAMERAS,
  INITIAL_LOWER_THIRDS,
  INITIAL_SONGS,
  WORSHIP_BACKDROP_SRC,
} from './data/seedData';
import {
  getGraphicOverlayRect,
  getPlaylistPlaybackErrorMessage,
  MediaAssetCache,
  pauseInactiveFileVideos,
  renderBroadcastScene,
} from './utils/canvasRenderer';
import { DEFAULT_CAMERA_COLOR_GRADE, parseCubeLut } from './utils/colorGrade';
import { renderPortraitScene } from './utils/portraitRenderer';
import { getRecordingDimensions, isRecordingResolution } from './utils/recordingQuality';
import { isAssignedImageOverlay } from './utils/overlayAssignments';
import {
  OBS_REFERENCE_RECORDING_CONFIG,
  restoreRecordingConfiguration,
} from './utils/recordingPreset';
import { getSplitLayoutDef } from './utils/splitLayouts';
import { generateId } from './utils/formatters';
import { openCameraCapture } from './utils/cameraCapture';
import { describeCameraDeviceError } from './utils/cameraDeviceErrors';
import {
  deletePlaylistVideo,
  deleteInputAsset,
  loadInputAsset,
  loadPlaylistVideo,
  saveInputAsset,
  savePlaylistVideo,
} from './utils/playlistStorage';
import { isSupportedVideoFile } from './utils/videoFiles';
import { saveSessionRecoverySnapshot } from './utils/sessionRecovery';
import {
  loadRecordingFolderHandle,
  saveRecordingFolderHandle,
} from './utils/recordingFolderStorage';
import { useAudioAnalyser } from './hooks/useAudioAnalyser';
import { useSermonRecorder } from './hooks/useSermonRecorder';
import { useYouTubeStreamer } from './hooks/useYouTubeStreamer';
import { usePgmOutputEngine } from './hooks/usePgmOutputEngine';
import { useMediaEngine } from './hooks/useMediaEngine';
import { mediaEngineClient } from './utils/mediaEngineClient';
import { TopBar } from './components/TopBar';
import { MonitorStage } from './components/MonitorStage';
import { CameraDeck } from './components/CameraDeck';
import { InputControlStrip } from './components/InputControlStrip';
import { SourceManagerPanel } from './components/SourceManagerPanel';
import { BottomDockDrawer } from './components/BottomDockDrawer';
import { CleanFeedModal } from './components/CleanFeedModal';
import { AddInputModal } from './components/AddInputModal';
import {
  OUTPUT_CHANNEL_NAME,
  OUTPUT_SNAPSHOT_KEY,
  PlayoutOutputPayload,
} from './components/PlayoutOutputView';
import { LyricsDock } from './components/docks/LyricsDock';
import { BibleDock } from './components/docks/BibleDock';
import { LowerThirdDock } from './components/docks/LowerThirdDock';
import { CountdownDock } from './components/docks/CountdownDock';
import { AudioMixerDock } from './components/docks/AudioMixerDock';
import { RecordingDock } from './components/docks/RecordingDock';
import { SplitScreenDock } from './components/docks/SplitScreenDock';
import { GraphicsMediaView } from './components/views/GraphicsMediaView';
import { RecordingsView } from './components/views/RecordingsView';
import { StreamSetupView } from './components/views/StreamSetupView';
import { PgmOutputView } from './components/views/PgmOutputView';

const STORAGE_KEYS = {
  workspace: 'sanctuary_live_workspace_v1',
  songs: 'sanctuary_live_songs_v1',
  lowerThirds: 'sanctuary_live_lower_thirds_v1',
  overlayButtons: 'sanctuary_live_overlay_buttons_v1',
  streamSettings: 'sanctuary_live_stream_settings_v1',
  pgmOutputSettings: 'sanctuary_live_pgm_output_settings_v1',
  recordings: 'sanctuary_live_recordings_v1',
  backdrop: 'sanctuary_live_backdrop_v1',
  hardwareScan: 'sanctuary_live_hw_scan_v1',
  portraitFitMode: 'sanctuary_live_portrait_fit_v1',
  recordingMode: 'sanctuary_live_recording_mode_v1',
  recordingFormat: 'sanctuary_live_recording_format_v1',
  recordingDestination: 'sanctuary_live_recording_dest_v1',
  recordingFilePrefix: 'sanctuary_live_recording_prefix_v1',
  recordingServerSubfolder: 'sanctuary_live_recording_server_sub_v1',
  recordingConfig: 'sanctuary_live_recording_config_v1',
  bibleBookmarks: 'sanctuary_live_bible_bookmarks_v1',
  splitScreen: 'sanctuary_live_split_screen_v1',
};

const DEFAULT_SPLIT_SCREEN: SplitScreenState = {
  visible: false,
  layout: 'split-2h',
  slots: ['cam-1', 'cam-2', 'cam-3', 'cam-4'],
  gap: 4,
  borderStyle: 'blue',
  showLabels: true,
  fitMode: 'cover',
};

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface RestoredWorkspace {
  cameras?: CameraSource[];
  programCameraId?: string;
  previewCameraId?: string;
  transitionType?: TransitionType;
  transitionDurationMs?: number;
  activeView?: WorkspaceView;
  activeDock?: DockTab;
  isDockOpen?: boolean;
  showSafeGuides?: boolean;
  ambientMotion?: boolean;
}

function getRestoredWorkspace(): RestoredWorkspace {
  return loadFromStorage<RestoredWorkspace>(STORAGE_KEYS.workspace, {});
}

function sourceReferencesUrl(camera: CameraSource, url: string): boolean {
  return (
    camera.src === url ||
    Boolean(camera.playlist?.items.some((item) => item.src === url)) ||
    Boolean(camera.slideshow?.slides.some((slide) => slide.src === url))
  );
}

function sourceReferencesAsset(camera: CameraSource, assetId: string): boolean {
  return (
    camera.assetStorageId === assetId ||
    camera.colorGrade?.lutStorageId === assetId ||
    Boolean(camera.playlist?.items.some((item) => item.storageId === assetId)) ||
    Boolean(camera.slideshow?.slides.some((slide) => slide.assetStorageId === assetId))
  );
}

const BACKDROP_OPTIONS = [
  { label: 'Warm Amber Bokeh', src: WORSHIP_BACKDROP_SRC },
  { label: 'Sanctuary Wide', src: '/src/assets/images/cam_wide_sanctuary_1798143875220.jpg' },
  { label: 'Altar & Keys', src: '/src/assets/images/cam_altar_keys_1798143878189.jpg' },
];

export default function App() {
  const restoredWorkspace = getRestoredWorkspace();
  const [activeView, setActiveView] = useState<WorkspaceView>(restoredWorkspace.activeView ?? 'switcher');
  const [activeDock, setActiveDock] = useState<DockTab>(restoredWorkspace.activeDock ?? 'lyrics');
  const [isDockOpen, setIsDockOpen] = useState<boolean>(restoredWorkspace.isDockOpen ?? false);

  // Cameras & switching
  const [cameras, setCameras] = useState<CameraSource[]>(() => {
    const restored = Array.isArray(restoredWorkspace.cameras) ? restoredWorkspace.cameras : INITIAL_CAMERAS;
    return restored.map((camera) => ({
      ...camera,
      stream: undefined,
      src:
        camera.assetStorageId || camera.slideshow?.slides[0]?.assetStorageId
          ? ''
          : camera.src,
      isLiveDevice: camera.isLiveDevice && camera.kind !== 'webcam' ? true : camera.isLiveDevice,
      playlist: camera.playlist
        ? {
            ...camera.playlist,
            items: camera.playlist.items.map((item) =>
              item.storageId ? { ...item, src: '' } : item
            ),
          }
        : undefined,
      slideshow: camera.slideshow
        ? {
            ...camera.slideshow,
            slides: camera.slideshow.slides.map((slide) =>
              slide.assetStorageId ? { ...slide, src: '' } : slide
            ),
            playing: false,
            startedAtMs: 0,
          }
        : undefined,
    }));
  });
  const camerasRef = useRef(cameras);
  const videoCameraIdsRef = useRef(
    new Map<string, string>(
      cameras.flatMap((camera): [string, string][] =>
        camera.kind === 'webcam' && camera.deviceId
          ? [[camera.deviceId, camera.id]]
          : []
      )
    )
  );
  const scannedVideoDeviceIdsRef = useRef(new Set<string>());
  const [programCameraId, setProgramCameraId] = useState<string>(
    () => restoredWorkspace.programCameraId ?? 'cam-2'
  );
  const [previewCameraId, setPreviewCameraId] = useState<string>(
    () => restoredWorkspace.previewCameraId ?? 'cam-1'
  );
  const [previewOverlaySelectionId, setPreviewOverlaySelectionId] = useState<string | null>(null);
  const previousPreviewCameraIdRef = useRef<string | null>(null);
  const [transitionType, setTransitionType] = useState<TransitionType>(
    restoredWorkspace.transitionType ?? 'dissolve'
  );
  const [transitionDurationMs, setTransitionDurationMs] = useState<number>(
    restoredWorkspace.transitionDurationMs ?? 600
  );
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isFtbActive, setIsFtbActive] = useState(false);
  const [showSafeGuides, setShowSafeGuides] = useState(
    restoredWorkspace.showSafeGuides ?? false
  );
  const [ambientMotion, setAmbientMotion] = useState(
    restoredWorkspace.ambientMotion ?? false
  );
  const [portraitFitMode, setPortraitFitMode] = useState<PortraitFitMode>(() =>
    loadFromStorage<PortraitFitMode>(STORAGE_KEYS.portraitFitMode, 'cover')
  );
  const [recordingMode, setRecordingMode] = useState<RecordingMode>(() =>
    loadFromStorage<RecordingMode>(STORAGE_KEYS.recordingMode, 'single-landscape')
  );
  const [recordingFormat, setRecordingFormat] = useState<RecordingFormat>(() =>
    (() => {
      const config = restoreRecordingConfiguration(
        loadFromStorage<RecordingConfiguration | null>(STORAGE_KEYS.recordingConfig, null)
      );
      return config.presetMode === 'obs-reference'
        ? 'mkv'
        : loadFromStorage<RecordingFormat>(STORAGE_KEYS.recordingFormat, config.format);
    })()
  );
  const [recordingConfig, setRecordingConfig] = useState<RecordingConfiguration>(() =>
    restoreRecordingConfiguration(
      loadFromStorage<RecordingConfiguration | null>(STORAGE_KEYS.recordingConfig, null)
    )
  );
  const mediaEngine = useMediaEngine();
  const [encoderStatus, setEncoderStatus] = useState<{
    ffmpegAvailable: boolean;
    encoders: { software: boolean; nvenc: boolean; qsv: boolean; amf: boolean };
  } | null>(null);
  const [recordingDestination, setRecordingDestination] = useState<RecordingDestination>(() =>
    loadFromStorage<RecordingDestination>(STORAGE_KEYS.recordingDestination, 'download')
  );
  const [recordingFilePrefix, setRecordingFilePrefix] = useState<string>(() =>
    loadFromStorage<string>(STORAGE_KEYS.recordingFilePrefix, 'sanctuary-service')
  );
  const [recordingServerSubfolder, setRecordingServerSubfolder] = useState<string>(() =>
    loadFromStorage<string>(STORAGE_KEYS.recordingServerSubfolder, '')
  );
  const [recordingFolderHandle, setRecordingFolderHandle] =
    useState<FileSystemDirectoryHandle | null>(null);
  const [recordingFolderName, setRecordingFolderName] = useState<string | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [showCleanFeed, setShowCleanFeed] = useState(false);
  const [showAddInputModal, setShowAddInputModal] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [lastHardwareScan, setLastHardwareScan] = useState<HardwareScanResult | null>(() =>
    loadFromStorage<HardwareScanResult | null>(STORAGE_KEYS.hardwareScan, null)
  );

  useEffect(() => {
    camerasRef.current = cameras;
  }, [cameras]);

  useEffect(() => {
    const desktop = window.bryneticDesktop;
    if (desktop?.isDesktop) {
      let active = true;
      void desktop
        .getRecordingFolderName()
        .then((name) => {
          if (active && name) setRecordingFolderName(name);
        })
        .catch((error: unknown) => {
          console.error('Could not restore the selected recording folder.', error);
        });
      return () => {
        active = false;
      };
    }
    let active = true;
    void loadRecordingFolderHandle()
      .then(async (handle) => {
        if (!active || !handle) return;
        const permissionHandle = handle as unknown as {
          queryPermission?: (opts: { mode: string }) => Promise<string>;
        };
        if (
          typeof permissionHandle.queryPermission === 'function' &&
          (await permissionHandle.queryPermission({ mode: 'readwrite' })) !== 'granted'
        ) {
          if (active) {
            setFolderError('Re-select the Local Folder to grant write access before recording.');
          }
          return;
        }
        if (!active) return;
        setRecordingFolderHandle(handle);
        setRecordingFolderName(handle.name || 'Selected Folder');
      })
      .catch((error: unknown) => {
        console.error('Could not restore the selected recording folder.', error);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cache = assetCacheRef.current;
    cache.onColorGradeError = (message) => {
      setDeviceError((current) =>
        current?.startsWith('Color grading:') ? current : `Color grading: ${message}`
      );
    };

    const restoreColorLuts = async () => {
      const colorLuts = cache.colorLuts ?? new Map();
      cache.colorLuts = colorLuts;
      for (const camera of camerasRef.current) {
        const storageId = camera.colorGrade?.lutStorageId;
        if (!storageId || colorLuts.has(storageId)) continue;
        try {
          const blob = await loadInputAsset(storageId);
          if (!blob) throw new Error('The saved LUT file could not be found.');
          const lut = parseCubeLut(await blob.text());
          if (cancelled) return;
          colorLuts.set(storageId, lut);
        } catch (error) {
          const detail = error instanceof Error ? error.message : 'The saved LUT could not be loaded.';
          setDeviceError(`${camera.label}: ${detail}`);
        }
      }
    };

    void restoreColorLuts();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const createdUrls: string[] = [];
    const restoreIssues: string[] = [];
    const restoreMediaUrl = async (
      storageId: string,
      load: (id: string) => Promise<Blob | undefined>,
      failureMessage: string
    ): Promise<string> => {
      try {
        const blob = await load(storageId);
        if (!blob) throw new Error(failureMessage);
        const src = URL.createObjectURL(blob);
        createdUrls.push(src);
        return src;
      } catch (error) {
        restoreIssues.push(error instanceof Error ? error.message : failureMessage);
        return '';
      }
    };
    const restorePlaylistVideos = async () => {
      try {
        const restoredPlaylists = await Promise.all(
          camerasRef.current
            .filter((camera) => camera.kind === 'playlist' && camera.playlist)
            .map(async (camera) => {
              const playlist = camera.playlist;
              if (!playlist) return { id: camera.id, items: [] as VideoPlaylistItem[] };
              const items = await Promise.all(
                playlist.items.map(async (item) => {
                  if (!item.storageId) {
                    restoreIssues.push(
                      `Stored video “${item.name}” has no media identifier.`
                    );
                    return { ...item, src: '' };
                  }
                  const src = await restoreMediaUrl(
                    item.storageId,
                    loadPlaylistVideo,
                    `Could not restore “${item.name}” from playlist storage.`
                  );
                  return { ...item, src };
                })
              );
              return { id: camera.id, items };
            })
        );
        const restoredImages = await Promise.all(
          camerasRef.current
            .filter(
              (camera) =>
                (camera.kind === 'image' || camera.kind === 'video') &&
                camera.assetStorageId
            )
            .map(async (camera) => {
              const assetId = camera.assetStorageId;
              if (!assetId) return { id: camera.id, src: '' };
              const src = await restoreMediaUrl(
                assetId,
                loadInputAsset,
                `Could not restore "${camera.label}" from project storage.`
              );
              return { id: camera.id, src };
            })
        );
        const restoredSlideshows = await Promise.all(
          camerasRef.current
            .filter((camera) => camera.kind === 'slideshow' && camera.slideshow)
            .map(async (camera) => {
              const slideshow = camera.slideshow;
              if (!slideshow) return { id: camera.id, slides: [] };
              const slides = await Promise.all(
                slideshow.slides.map(async (slide) => {
                  if (!slide.assetStorageId) return slide;
                  const src = await restoreMediaUrl(
                    slide.assetStorageId,
                    loadInputAsset,
                    `Could not restore slideshow image "${slide.name}".`
                  );
                  return { ...slide, src };
                })
              );
              return { id: camera.id, slides };
            })
        );
        if (disposed) {
          createdUrls.forEach((src) => URL.revokeObjectURL(src));
          return;
        }
        setCameras((previous) =>
          previous.map((camera) => {
            const restoredPlaylist = restoredPlaylists.find((item) => item.id === camera.id);
            if (camera.playlist && restoredPlaylist) {
              return { ...camera, playlist: { ...camera.playlist, items: restoredPlaylist.items } };
            }
            const restoredAsset = restoredImages.find((item) => item.id === camera.id);
            if (restoredAsset) return { ...camera, src: restoredAsset.src };
            const restoredSlideshow = restoredSlideshows.find((item) => item.id === camera.id);
            return camera.slideshow && restoredSlideshow
              ? {
                  ...camera,
                  src: restoredSlideshow.slides[0]?.src ?? camera.src,
                  slideshow: { ...camera.slideshow, slides: restoredSlideshow.slides },
                }
              : camera;
          })
        );
        if (restoreIssues.length > 0) {
          const visibleIssues = restoreIssues.slice(0, 3).join(' ');
          const remainingCount = restoreIssues.length - 3;
          setDeviceError(
            remainingCount > 0
              ? `${visibleIssues} ${remainingCount} more saved media item(s) could not be restored.`
              : visibleIssues
          );
        }
      } catch (err) {
        createdUrls.forEach((src) => URL.revokeObjectURL(src));
        setDeviceError(
          err instanceof Error ? err.message : 'Could not restore saved playlist videos.'
        );
      }
    };
    void restorePlaylistVideos();
    return () => {
      disposed = true;
      createdUrls.forEach((src) => URL.revokeObjectURL(src));
    };
  }, []);

  const watchCameraStream = useCallback((cameraId: string, stream: MediaStream) => {
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      setCameras((previous) =>
        previous.map((camera) =>
          camera.id === cameraId && camera.stream === stream
            ? { ...camera, stream: undefined }
            : camera
        )
      );
    });
  }, []);

  useEffect(() => {
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.enumerateDevices || !mediaDevices.getUserMedia) return;

    let disposed = false;
    let scanTimer: number | undefined;
    let scanningVideoDevices = false;
    let rescanVideoDevices = false;

    const scanVideoDevices = async () => {
      if (scanningVideoDevices) {
        rescanVideoDevices = true;
        return;
      }

      scanningVideoDevices = true;
      const scanErrors: string[] = [];
      try {
        do {
          rescanVideoDevices = false;
          let videoInputs: MediaDeviceInfo[];
          try {
            const configuredDeviceIds = new Set(
              camerasRef.current
                .filter((camera) => camera.kind === 'webcam' && camera.deviceId)
                .map((camera) => camera.deviceId)
            );
            videoInputs = (await mediaDevices.enumerateDevices()).filter(
              (device) =>
                device.kind === 'videoinput' &&
                Boolean(device.deviceId) &&
                configuredDeviceIds.has(device.deviceId)
            );
          } catch (err) {
            scanErrors.push(
              err instanceof Error ? err.message : 'Could not scan connected video devices.'
            );
            break;
          }

          const connectedIds = new Set(
            videoInputs.map((device) => device.deviceId).filter(Boolean)
          );
          scannedVideoDeviceIdsRef.current.forEach((id) => {
            if (!connectedIds.has(id)) scannedVideoDeviceIdsRef.current.delete(id);
          });

          for (const [index, device] of videoInputs.entries()) {
            const deviceId = device.deviceId;
            if (disposed || !deviceId || scannedVideoDeviceIdsRef.current.has(deviceId)) continue;

            try {
              const stream = await openCameraCapture(deviceId, {
                width: { ideal: 1920 },
                height: { ideal: 1080 },
                frameRate: { ideal: 60 },
              });
              if (disposed) {
                stream.getTracks().forEach((streamTrack) => streamTrack.stop());
                break;
              }
              const track = stream.getVideoTracks()[0];
              if (!track) {
                stream.getTracks().forEach((streamTrack) => streamTrack.stop());
                throw new Error(`No video track was returned for ${device.label || 'capture device'}.`);
              }

              const existingCamera = camerasRef.current.find(
                (camera) => camera.kind === 'webcam' && camera.deviceId === deviceId
              );
              const cameraId =
                existingCamera?.id ?? videoCameraIdsRef.current.get(deviceId) ?? generateId('usb');
              const cameraLabel =
                existingCamera?.label || track.label || device.label || `USB Capture ${index + 1}`;
              const cameraNumber =
                camerasRef.current.filter((item) => item.kind === 'webcam').length + 1;
              const camera: CameraSource = {
                id: cameraId,
                label: cameraLabel.slice(0, 26),
                shortLabel: existingCamera?.shortLabel ?? `CAM ${cameraNumber}`,
                kind: 'webcam',
                stream,
                deviceId,
                fitMode: existingCamera?.fitMode ?? 'cover',
                isLiveDevice: true,
              };

              videoCameraIdsRef.current.set(deviceId, cameraId);
              watchCameraStream(cameraId, stream);
              setCameras((previous) => {
                const matchingCamera = previous.find(
                  (item) => item.kind === 'webcam' && item.deviceId === deviceId
                );
                if (matchingCamera) {
                  return previous.map((item) =>
                    item.id === matchingCamera.id ? { ...item, ...camera, id: item.id } : item
                  );
                }
                return [...previous, camera];
              });
              scannedVideoDeviceIdsRef.current.add(deviceId);
            } catch (err) {
              scanErrors.push(
                `${device.label || 'Connected video device'}: ${describeCameraDeviceError(err)}`
              );
            }
          }
        } while (!disposed && rescanVideoDevices);
      } finally {
        scanningVideoDevices = false;
        if (!disposed) {
          setDeviceError(scanErrors[0] ?? null);
        }
      }
    };

    const onDeviceChange = () => {
      if (scanTimer !== undefined) window.clearTimeout(scanTimer);
      scanTimer = window.setTimeout(() => {
        scanTimer = undefined;
        void scanVideoDevices();
      }, 300);
    };

    void scanVideoDevices();
    mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => {
      disposed = true;
      if (scanTimer !== undefined) window.clearTimeout(scanTimer);
      mediaDevices.removeEventListener('devicechange', onDeviceChange);
    };
  }, [watchCameraStream]);

  // Persisted libraries
  const [songs, setSongs] = useState<Song[]>(() =>
    loadFromStorage(STORAGE_KEYS.songs, INITIAL_SONGS)
  );
  const [verses, setVerses] = useState<BibleVerse[]>(CURATED_VERSES);
  const [bibleBookmarks, setBibleBookmarks] = useState<BibleBookmark[]>(() =>
    loadFromStorage<BibleBookmark[]>(STORAGE_KEYS.bibleBookmarks, [])
  );
  const [lowerThirdPresets, setLowerThirdPresets] = useState<LowerThirdPreset[]>(() =>
    loadFromStorage(STORAGE_KEYS.lowerThirds, INITIAL_LOWER_THIRDS)
  );
  const [overlayButtonAssignments, setOverlayButtonAssignments] = useState<
    Array<OverlayButtonAssignment | null>
  >(() => {
    const saved = loadFromStorage<unknown[]>(STORAGE_KEYS.overlayButtons, []);
    return Array.from({ length: 6 }, (_, slot) => {
      const assignment = saved[slot];
      if (
        typeof assignment === 'object' &&
        assignment !== null &&
        'id' in assignment &&
        typeof assignment.id === 'string' &&
        'kind' in assignment &&
        (assignment.kind === 'image' || assignment.kind === 'lower-third')
      ) {
        return { kind: assignment.kind, id: assignment.id };
      }
      return null;
    });
  });
  const restoredOverlayPreviewRef = useRef(false);
  useEffect(() => {
    if (restoredOverlayPreviewRef.current) return;
    restoredOverlayPreviewRef.current = true;

    const previewCamera = cameras.find((camera) => camera.id === previewCameraId);
    const isAssignedGraphic = isAssignedImageOverlay(
      previewCameraId,
      cameras,
      overlayButtonAssignments
    );
    if (!isAssignedGraphic || !previewCamera) return;

    setPreviewOverlaySelectionId(previewCamera.id);
    const nextPreviewId =
      (programCameraId !== previewCamera.id ? programCameraId : undefined) ??
      cameras.find((camera) => camera.id !== previewCamera.id)?.id;
    if (nextPreviewId) {
      previousPreviewCameraIdRef.current = nextPreviewId;
      setPreviewCameraId(nextPreviewId);
    }
  }, [cameras, overlayButtonAssignments, previewCameraId, programCameraId]);
  const [streamSettings, setStreamSettings] = useState<StreamSettings>(() => {
    const saved = loadFromStorage(STORAGE_KEYS.streamSettings, DEFAULT_STREAM_SETTINGS);
    const upgradedUrl = saved.rtmpUrl
      ? saved.rtmpUrl
          .replace(/^rtmp:\/\//i, 'rtmps://')
          .replace(/\.rtmp\.youtube\.com/i, '.rtmps.youtube.com')
      : DEFAULT_STREAM_SETTINGS.rtmpUrl;
    return {
      ...DEFAULT_STREAM_SETTINGS,
      ...saved,
      recordResolution: isRecordingResolution(saved.recordResolution)
        ? saved.recordResolution
        : DEFAULT_STREAM_SETTINGS.recordResolution,
      rtmpUrl: upgradedUrl,
      streamKey: '',
      tiktokStreamKey: '',
    };
  });
  const [pgmOutputSettings, setPgmOutputSettings] = useState<PgmOutputSettings>(() => {
    const saved = loadFromStorage(
      STORAGE_KEYS.pgmOutputSettings,
      DEFAULT_PGM_OUTPUT_SETTINGS
    );
    return {
      ...DEFAULT_PGM_OUTPUT_SETTINGS,
      ...saved,
      rtmpUrl:
        !saved.rtmpUrl || saved.rtmpUrl === 'rtmp://127.0.0.1/live'
          ? DEFAULT_PGM_OUTPUT_SETTINGS.rtmpUrl
          : saved.rtmpUrl,
      srtAddress:
        !saved.srtAddress || saved.srtAddress === '127.0.0.1'
          ? DEFAULT_PGM_OUTPUT_SETTINGS.srtAddress
          : saved.srtAddress,
      rtmpStreamKey: '',
      srtPassphrase: '',
    };
  });
  const [backdropSrc, setBackdropSrc] = useState<string>(() =>
    loadFromStorage(STORAGE_KEYS.backdrop, WORSHIP_BACKDROP_SRC)
  );
  const [recordings, setRecordings] = useState<RecordingItem[]>(() =>
    loadFromStorage<RecordingItem[]>(STORAGE_KEYS.recordings, []).map((r) => ({
      ...r,
      hasLiveBlob: false,
      blobUrl: undefined,
    }))
  );
  useEffect(() => {
    let active = true;
    const archived = recordings.filter((recording) => recording.archiveStorageId);
    for (const recording of archived) {
      const storageId = recording.archiveStorageId;
      if (!storageId) continue;
      void loadInputAsset(storageId)
        .then((blob) => {
          if (!active) return;
          if (!blob) {
            console.error(`Archived recording data is missing for ${recording.fileName || recording.id}.`);
            return;
          }
          const blobUrl = URL.createObjectURL(blob);
          setRecordings((previous) =>
            previous.map((item) =>
              item.id === recording.id && !item.hasLiveBlob
                ? { ...item, blobUrl, hasLiveBlob: true }
                : item
            )
          );
        })
        .catch((error: unknown) => {
          console.error(`Could not restore archived recording ${recording.id}.`, error);
        });
    }
    return () => {
      active = false;
    };
  }, []);

  // Active ON-AIR overlay states
  const [selectedSongId, setSelectedSongId] = useState<string>(
    () => songs[0]?.id ?? ''
  );
  const [activeSlideIndex, setActiveSlideIndex] = useState<number>(0);
  const [previewSlideIndex, setPreviewSlideIndex] = useState<number | null>(null);

  const [lyricsOverlay, setLyricsOverlay] = useState<ActiveLyricsOverlay>({
    visible: false,
    songTitle: '',
    section: '',
    text: '',
    layout: 'lower-third',
    fontSize: 100,
  });

  const [previewLyricsOverlay, setPreviewLyricsOverlay] = useState<ActiveLyricsOverlay>({
    visible: false,
    songTitle: '',
    section: '',
    text: '',
    layout: 'lower-third',
    fontSize: 100,
  });

  const [bibleOverlay, setBibleOverlay] = useState<ActiveBibleOverlay>({
    visible: false,
    reference: '',
    text: '',
    translation: 'KJV',
    layout: 'lower-third',
  });

  const [previewBibleOverlay, setPreviewBibleOverlay] = useState<ActiveBibleOverlay>({
    visible: false,
    reference: '',
    text: '',
    translation: 'KJV',
    layout: 'lower-third',
  });

  const [lowerThirdOverlay, setLowerThirdOverlay] = useState<ActiveLowerThirdOverlay>({
    visible: false,
    title: 'Pastor David Holloway',
    subtitle: 'Senior Pastor · Grace Fellowship',
    style: 'blue',
    position: 'bottom-left',
  });
  const [activeGraphicOverlaySlots, setActiveGraphicOverlaySlots] = useState<Array<string | null>>(
  () => Array(6).fill(null)
  );
  const activeGraphicOverlayIds = useMemo(
  () => Array.from(new Set(activeGraphicOverlaySlots.filter((id): id is string => Boolean(id)))),
  [activeGraphicOverlaySlots]
  );
  const previewGraphicCameraIds = useMemo(() => {
    const imageIds = overlayButtonAssignments.flatMap((assignment) =>
      assignment?.kind === 'image' ? [assignment.id] : []
    );
    return Array.from(new Set(imageIds));
  }, [overlayButtonAssignments]);

  const [previewLowerThirdOverlay, setPreviewLowerThirdOverlay] =
    useState<ActiveLowerThirdOverlay>({
      visible: false,
      title: 'Pastor David Holloway',
      subtitle: 'Senior Pastor · Grace Fellowship',
      style: 'blue',
      position: 'bottom-left',
    });

  const [countdown, setCountdown] = useState<CountdownState>({
    visible: false,
    running: false,
    remainingSeconds: 300,
    initialSeconds: 300,
    title: 'Sunday Worship Begins In',
    subtitle: 'Welcome! Share your prayer requests in the live chat.',
    layout: 'fullscreen',
    autoSwitchCameraId: 'cam-1',
  });

  const [previewCountdownVisible, setPreviewCountdownVisible] = useState(false);

  const [splitScreen, setSplitScreen] = useState<SplitScreenState>(() => {
    const saved = loadFromStorage<Partial<SplitScreenState>>(
      STORAGE_KEYS.splitScreen,
      DEFAULT_SPLIT_SCREEN
    );
    return {
      ...DEFAULT_SPLIT_SCREEN,
      ...saved,
      slots:
        Array.isArray(saved.slots) && saved.slots.length > 0
          ? saved.slots
          : DEFAULT_SPLIT_SCREEN.slots,
      visible: false,
    };
  });
  const [previewSplitVisible, setPreviewSplitVisible] = useState(false);

  const monitorStageRef = useRef<HTMLElement | null>(null);
  const [dockMaxHeight, setDockMaxHeight] = useState<number | null>(null);

  // Hooks for real Web Audio & MediaRecorder
  const audio = useAudioAnalyser();

  // Persist user data
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.songs, JSON.stringify(songs));
    } catch {}
  }, [songs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.lowerThirds, JSON.stringify(lowerThirdPresets));
    } catch {}
  }, [lowerThirdPresets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.overlayButtons, JSON.stringify(overlayButtonAssignments));
    } catch {}
  }, [overlayButtonAssignments]);

  useEffect(() => {
    try {
      const { streamKey: _yt, tiktokStreamKey: _tt, ...safeSettings } = streamSettings;
      localStorage.setItem(STORAGE_KEYS.streamSettings, JSON.stringify(safeSettings));
    } catch {}
  }, [streamSettings]);

  useEffect(() => {
    try {
      const { rtmpStreamKey: _key, srtPassphrase: _passphrase, ...safeSettings } =
        pgmOutputSettings;
      localStorage.setItem(STORAGE_KEYS.pgmOutputSettings, JSON.stringify(safeSettings));
    } catch {}
  }, [pgmOutputSettings]);

  useEffect(() => {
    if (!lastHardwareScan) return;
    try {
      localStorage.setItem(STORAGE_KEYS.hardwareScan, JSON.stringify(lastHardwareScan));
    } catch {}
  }, [lastHardwareScan]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.backdrop, JSON.stringify(backdropSrc));
    } catch {}
  }, [backdropSrc]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.portraitFitMode, JSON.stringify(portraitFitMode));
    } catch {}
  }, [portraitFitMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.recordingMode, JSON.stringify(recordingMode));
    } catch {}
  }, [recordingMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.recordingFormat, JSON.stringify(recordingFormat));
    } catch {}
  }, [recordingFormat]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.recordingConfig, JSON.stringify(recordingConfig));
    } catch {}
  }, [recordingConfig]);

  useEffect(() => {
    if (!mediaEngine.status?.encoders?.checkedAt) return;
    const enc = mediaEngine.status.encoders;
    setEncoderStatus({
      ffmpegAvailable: enc.ffmpegAvailable,
      encoders: {
        software: enc.software,
        nvenc: enc.nvenc,
        qsv: enc.qsv,
        amf: enc.amf,
      },
    });
  }, [mediaEngine.status]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.recordingDestination, JSON.stringify(recordingDestination));
    } catch {}
  }, [recordingDestination]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.recordingFilePrefix, JSON.stringify(recordingFilePrefix));
    } catch {}
  }, [recordingFilePrefix]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.recordingServerSubfolder,
        JSON.stringify(recordingServerSubfolder)
      );
    } catch {}
  }, [recordingServerSubfolder]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.bibleBookmarks, JSON.stringify(bibleBookmarks));
    } catch {}
  }, [bibleBookmarks]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.splitScreen,
        JSON.stringify({ ...splitScreen, visible: false })
      );
    } catch {}
  }, [splitScreen]);

  useEffect(() => {
    const cameraIds = new Set(cameras.map((camera) => camera.id));
    if (programCameraId && !cameraIds.has(programCameraId)) {
      setProgramCameraId(cameras[1]?.id ?? cameras[0]?.id ?? '');
    }
    if (previewCameraId && !cameraIds.has(previewCameraId)) {
      setPreviewCameraId(cameras[0]?.id ?? '');
    }

    const payload: RestoredWorkspace = {
      cameras: cameras.map(({ stream: _stream, ...camera }) => ({
        ...camera,
        isLiveDevice: camera.kind === 'webcam' ? false : camera.isLiveDevice,
        slideshow: camera.slideshow
          ? { ...camera.slideshow, playing: false, startedAtMs: 0 }
          : undefined,
        playlist: camera.playlist
          ? {
              ...camera.playlist,
              playing: false,
              items: camera.playlist.items.map(({ src: _src, ...item }) => item),
            }
          : undefined,
      })),
      programCameraId,
      previewCameraId,
      transitionType,
      transitionDurationMs,
      activeView,
      activeDock,
      isDockOpen,
      showSafeGuides,
      ambientMotion,
    };
    try {
      localStorage.setItem(STORAGE_KEYS.workspace, JSON.stringify(payload));
    } catch {}
  }, [
    activeDock,
    activeView,
    ambientMotion,
    cameras,
    isDockOpen,
    previewCameraId,
    programCameraId,
    showSafeGuides,
    transitionDurationMs,
    transitionType,
  ]);

  // Keep footer drawer reveal cleanly below the MonitorStage transitions bar
  useEffect(() => {
    if (activeView !== 'switcher') {
      setDockMaxHeight(null);
      return;
    }
    const measure = () => {
      const el = monitorStageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // Footer bar is 46px tall; leave an 8px gap below the Transitions bar
      const available = Math.max(140, Math.floor(window.innerHeight - rect.bottom - 46 - 8));
      setDockMaxHeight(available);
    };
    measure();
    const ro =
      typeof ResizeObserver !== 'undefined' && monitorStageRef.current
        ? new ResizeObserver(measure)
        : null;
    if (ro && monitorStageRef.current) {
      ro.observe(monitorStageRef.current);
    }
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
    };
  }, [activeView, isDockOpen, activeDock]);

  useEffect(() => {
    try {
      const serializable = recordings.map(({ blobUrl: _b, hasLiveBlob: _h, ...rest }) => ({
        ...rest,
        hasLiveBlob: false,
      }));
      localStorage.setItem(STORAGE_KEYS.recordings, JSON.stringify(serializable));
    } catch {}
  }, [recordings]);

  useEffect(() => {
    let saving = false;
    let idleCallbackId: number | null = null;
    let fallbackTimerId: number | null = null;

    const save = () => {
      if (saving) return;
      saving = true;
      void saveSessionRecoverySnapshot()
        .catch((error: unknown) => {
          console.error('Could not autosave the session recovery snapshot.', error);
        })
        .finally(() => {
          saving = false;
        });
    };

    const scheduleSave = () => {
      if (typeof window.requestIdleCallback === 'function') {
        idleCallbackId = window.requestIdleCallback(
          () => {
            idleCallbackId = null;
            save();
          },
          { timeout: 10000 }
        );
      } else {
        fallbackTimerId = window.setTimeout(() => {
          fallbackTimerId = null;
          save();
        }, 1000);
      }
    };

    scheduleSave();
    const intervalId = window.setInterval(scheduleSave, 30 * 60 * 1000);
    return () => {
      window.clearInterval(intervalId);
      if (idleCallbackId !== null) window.cancelIdleCallback(idleCallbackId);
      if (fallbackTimerId !== null) window.clearTimeout(fallbackTimerId);
    };
  }, []);

  // Canvas & animation refs
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const programCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const portraitCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewOverlayDragRef = useRef<{
    pointerId: number;
    cameraId: string;
    clientX: number;
    clientY: number;
    overlayX: number;
    overlayY: number;
    width: number;
    height: number;
  } | null>(null);
  const rawProgramCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const outputOverlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetCacheRef = useRef<MediaAssetCache>({
    images: new Map(),
    videos: new Map(),
    colorLuts: new Map(),
  });

  useEffect(() => {
    const activeSources = new Set<string>();
    if (backdropSrc) activeSources.add(backdropSrc);
    for (const camera of cameras) {
      if (camera.src) activeSources.add(camera.src);
      if (camera.slideshow) {
        for (const slide of camera.slideshow.slides) {
          if (slide.src) activeSources.add(slide.src);
        }
      }
      if (camera.playlist) {
        for (const item of camera.playlist.items) {
          if (item.src) activeSources.add(item.src);
        }
      }
    }

    const cache = assetCacheRef.current;
    for (const [source, image] of cache.images) {
      if (!activeSources.has(source)) {
        image.src = '';
        cache.images.delete(source);
      }
    }
  }, [backdropSrc, cameras]);

  const transitionAnimRef = useRef<{
    active: boolean;
    startTime: number;
    duration: number;
    fromId: string;
    toId: string;
    type: TransitionType;
  }>({
    active: false,
    startTime: 0,
    duration: 600,
    fromId: 'cam-2',
    toId: 'cam-1',
    type: 'dissolve',
  });

  const ftbAlphaRef = useRef(0);
  const lowerThirdAnimRef = useRef(0);

  const handleRecordingComplete = useCallback((item: RecordingItem) => {
    setRecordings((prev) => [item, ...prev]);
  }, []);

  const handlePickRecordingFolder = useCallback(async () => {
    setFolderError(null);
    if (window.bryneticDesktop?.isDesktop) {
      try {
        const selected = await window.bryneticDesktop.chooseRecordingFolder();
        if (!selected) return;
        setRecordingFolderHandle(null);
        setRecordingFolderName(selected.name);
        setRecordingDestination('folder');
      } catch (error) {
        console.error('Could not choose the recording folder.', error);
        setFolderError('Could not access the selected folder. Choose another folder or use Server Folder instead.');
      }
      return;
    }
    const picker = (
      window as unknown as {
        showDirectoryPicker?: (opts?: { mode?: string }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;
    if (typeof picker !== 'function') {
      setFolderError(
        'Local Folder saving is not supported here. Choose Server Folder or Downloads instead.'
      );
      return;
    }
    try {
      const handle = await picker({ mode: 'readwrite' });
      const permissionHandle = handle as unknown as {
        queryPermission?: (opts: { mode: string }) => Promise<string>;
        requestPermission?: (opts: { mode: string }) => Promise<string>;
      };
      if (typeof permissionHandle.queryPermission === 'function') {
        let permission = await permissionHandle.queryPermission({ mode: 'readwrite' });
        if (
          permission !== 'granted' &&
          typeof permissionHandle.requestPermission === 'function'
        ) {
          permission = await permissionHandle.requestPermission({ mode: 'readwrite' });
        }
        if (permission !== 'granted') {
          setFolderError('Folder write permission was not granted. Choose another folder to record.');
          return;
        }
      }
      try {
        await saveRecordingFolderHandle(handle);
      } catch (error) {
        console.error('Could not remember the selected recording folder.', error);
        setFolderError('Folder is ready for this session, but could not be remembered for next time.');
      }
      setRecordingFolderHandle(handle);
      setRecordingFolderName(handle.name || 'Selected Folder');
      setRecordingDestination('folder');
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError') return;
      setFolderError(
        'Could not access the selected folder. Choose another folder or use Server Folder instead.'
      );
    }
  }, []);

  const recorder = useSermonRecorder({
    getLandscapeCanvas: () => programCanvasRef.current,
    getPortraitCanvas: () => portraitCanvasRef.current,
    getAudioTrack: audio.getRecordingAudioTrack,
    createAudioTrack: audio.createRecordingAudioTrack,
    onRecordingComplete: handleRecordingComplete,
    defaultTitle: streamSettings.broadcastTitle,
    defaultSpeaker: lowerThirdOverlay.title || 'Senior Pastor',
    videoBitrateKbps: streamSettings.recordBitrateKbps,
    audioBitrateKbps: streamSettings.audioBitrateKbps,
    recordingResolution: recordingConfig.resolution,
    recordingMode,
    recordingFormat,
    recordingConfig,
    recordingDestination,
    recordingFilePrefix,
    folderHandle: recordingFolderHandle,
    folderName: recordingFolderName,
    serverSubfolder: recordingServerSubfolder,
  });

  const streamer = useYouTubeStreamer({
    getCanvas: () => programCanvasRef.current,
    getPortraitCanvas: () => portraitCanvasRef.current,
    getAudioTrack: audio.getRecordingAudioTrack,
  });
  const pgmOutputEngine = usePgmOutputEngine({
    getCanvas: () => programCanvasRef.current,
    getAudioTrack: audio.getRecordingAudioTrack,
  });

  // Sync live refs for smooth 60fps canvas loop
  const sceneRef = useRef({
    cameras,
    programCameraId,
    previewCameraId,
    transitionType,
    isFtbActive,
    ambientMotion,
    showSafeGuides,
    portraitFitMode,
    lyricsOverlay,
    bibleOverlay,
    lowerThirdOverlay,
    countdown,
    previewLyricsOverlay,
    previewBibleOverlay,
    previewLowerThirdOverlay,
    previewCountdownVisible,
    splitScreen,
    graphicOverlayCameraIds: activeGraphicOverlayIds,
    previewGraphicCameraIds,
    previewSplitVisible,
    backdropSrc,
    isCaptureActive: false,
    recordingMode,
    targetFps: recordingConfig.fps,
  });

  const isCaptureActive =
    recorder.status === 'recording' ||
    recorder.status === 'paused' ||
    streamer.state === 'live' ||
    streamer.state === 'connecting' ||
    pgmOutputEngine.isActive;

  useEffect(() => {
    sceneRef.current = {
      cameras,
      programCameraId,
      previewCameraId,
      transitionType,
      isFtbActive,
      ambientMotion,
      showSafeGuides,
      portraitFitMode,
      lyricsOverlay,
      bibleOverlay,
      lowerThirdOverlay,
      countdown,
      previewLyricsOverlay,
      previewBibleOverlay,
      previewLowerThirdOverlay,
      previewCountdownVisible,
      splitScreen,
      graphicOverlayCameraIds: activeGraphicOverlayIds,
      previewGraphicCameraIds,
      previewSplitVisible,
      backdropSrc,
      isCaptureActive,
      recordingMode,
      targetFps: recordingConfig.fps,
    };
  }, [
    ambientMotion,
    backdropSrc,
    bibleOverlay,
    cameras,
    countdown,
    activeGraphicOverlayIds,
    isCaptureActive,
    isFtbActive,
    lowerThirdOverlay,
    lyricsOverlay,
    portraitFitMode,
    previewBibleOverlay,
    previewCameraId,
    previewCountdownVisible,
    previewGraphicCameraIds,
    previewLowerThirdOverlay,
    previewLyricsOverlay,
    previewSplitVisible,
    programCameraId,
    recordingConfig.fps,
    recordingMode,
    showSafeGuides,
    splitScreen,
    transitionType,
  ]);

  // Sync live Program & overlay state to external Projector / Overlays / Clean playout windows
  const outputChannelRef = useRef<BroadcastChannel | null>(null);
  const buildOutputPayload = useCallback((): PlayoutOutputPayload => {
    const s = sceneRef.current;
    return {
      cameras: s.cameras.map(({ stream: _stream, ...rest }) => rest),
      programCameraId: s.programCameraId,
      isFtbActive: s.isFtbActive,
      ambientMotion: s.ambientMotion,
      splitScreen: s.splitScreen,
      lyricsOverlay: s.lyricsOverlay,
      bibleOverlay: s.bibleOverlay,
      lowerThirdOverlay: s.lowerThirdOverlay,
      countdown: s.countdown,
      graphicOverlayCameraIds: s.graphicOverlayCameraIds,
      backdropSrc: s.backdropSrc,
      updatedAt: Date.now(),
    };
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(OUTPUT_CHANNEL_NAME);
    outputChannelRef.current = ch;
    ch.onmessage = (ev) => {
      if (ev.data?.type === 'REQUEST_STATE') {
        ch.postMessage({ type: 'OUTPUT_STATE', payload: buildOutputPayload() });
      }
    };
    return () => {
      ch.close();
      outputChannelRef.current = null;
    };
  }, [buildOutputPayload]);

  useEffect(() => {
    const payload = buildOutputPayload();
    try {
      outputChannelRef.current?.postMessage({ type: 'OUTPUT_STATE', payload });
    } catch {}
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(OUTPUT_SNAPSHOT_KEY, JSON.stringify(payload));
      } catch {}
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    ambientMotion,
    backdropSrc,
    bibleOverlay,
    buildOutputPayload,
    cameras,
    countdown,
    activeGraphicOverlayIds,
    isFtbActive,
    lowerThirdOverlay,
    lyricsOverlay,
    programCameraId,
    splitScreen,
  ]);

  // Main Broadcast Canvas Compositor Loop (adaptive FPS + context caching for smooth low-spec performance)
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastFrameRender = 0;
    let lastPreviewRender = 0;
    let lastPreviewSig = '';
    let lastOutputClientCheck = 0;
    let lastPortraitRender = 0;
    let lastPgmOutputFrameAt = 0;
    let lastOutputErrorAt = 0;
    let lastPgmSig = '';
    let lastPgmCameras: CameraSource[] | null = null;
    let outputClientRequestInFlight = false;
    const outputFrameEncoding = new Set<string>();
    let pgmFrameEncoding = false;
    let pgmViewerCount = 0;
    let pgmOutputSocket: WebSocket | null = null;
    let pgmOutputReconnectTimer = 0;
    let pgmOutputActive = true;
    let activeOutputModes: string[] = [];
    const outputSockets = new Map<string, WebSocket>();
    const outputReconnectTimers = new Map<string, number>();

    const targetFrameMs = 1000 / 30;
    const idleFrameMs = 1000 / 10;
    const previewFrameMs = 1000 / 30;

    const connectPgmOutput = () => {
      if (!pgmOutputActive) return;
      if (pgmOutputSocket?.readyState === WebSocket.OPEN ||
          pgmOutputSocket?.readyState === WebSocket.CONNECTING) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      pgmOutputSocket = new WebSocket(
        `${protocol}//${window.location.host}/ws/playout?role=publisher&mode=pgm`
      );
      pgmOutputSocket.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        try {
          const message = JSON.parse(event.data) as { type?: string; count?: number };
          if (message.type === 'viewer-count') {
            pgmViewerCount = Math.max(0, Number(message.count) || 0);
          }
        } catch (error) {
          console.error('Could not read the PGM browser-source status.', error);
        }
      };
      pgmOutputSocket.onclose = () => {
        pgmViewerCount = 0;
        if (pgmOutputActive) {
          pgmOutputReconnectTimer = window.setTimeout(connectPgmOutput, 1000);
        }
      };
      pgmOutputSocket.onerror = () => {
        pgmOutputSocket?.close();
      };
    };
    connectPgmOutput();

    const connectOutput = (mode: string) => {
      if (!pgmOutputActive) return;
      const current = outputSockets.get(mode);
      if (current?.readyState === WebSocket.OPEN || current?.readyState === WebSocket.CONNECTING) {
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(
        `${protocol}//${window.location.host}/ws/playout?role=publisher&mode=${mode}`
      );
      outputSockets.set(mode, socket);
      socket.onclose = () => {
        if (outputSockets.get(mode) === socket) outputSockets.delete(mode);
        if (pgmOutputActive) {
          const timer = window.setTimeout(() => {
            outputReconnectTimers.delete(mode);
            if (activeOutputModes.includes(mode)) connectOutput(mode);
          }, 1000);
          outputReconnectTimers.set(mode, timer);
        }
      };
      socket.onerror = () => socket.close();
    };

    const ctxCache = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
    const getCtx = (canvas: HTMLCanvasElement | null): CanvasRenderingContext2D | null => {
      if (!canvas) return null;
      let cached = ctxCache.get(canvas);
      if (!cached) {
        cached = canvas.getContext('2d', { alpha: false }) ?? canvas.getContext('2d') ?? undefined;
        if (cached) ctxCache.set(canvas, cached);
      }
      return cached ?? null;
    };

    const refreshOutputClients = async () => {
      if (outputClientRequestInFlight) return;
      outputClientRequestInFlight = true;
      try {
        const response = await fetch('/api/output/clients', { cache: 'no-store' });
        if (!response.ok) throw new Error(`Output client check failed (${response.status}).`);
        const result = (await response.json()) as { activeModes?: unknown };
        activeOutputModes = Array.isArray(result.activeModes)
          ? result.activeModes.filter(
              (mode): mode is string =>
                mode === 'projector' || mode === 'clean' || mode === 'overlays'
            )
          : [];
        for (const mode of activeOutputModes) connectOutput(mode);
      } catch (error) {
        if (performance.now() - lastOutputErrorAt > 5000) {
          console.error('Could not check for OBS output viewers.', error);
          lastOutputErrorAt = performance.now();
        }
      } finally {
        outputClientRequestInFlight = false;
      }
    };

    const frame = (now: number) => {
      const s = sceneRef.current;
      const tr = transitionAnimRef.current;

      // Throttle static scenes; keep steady cadence for capture, live sources, or transitions.
      const staticPrimaryId = tr.active ? tr.fromId : s.programCameraId;
      const staticSecondaryId = tr.active ? tr.toId : undefined;
      const hasLiveProgramSource = s.cameras.some((camera) =>
        (camera.id === staticPrimaryId ||
          camera.id === staticSecondaryId ||
          (s.splitScreen.visible && s.splitScreen.slots.includes(camera.id))) &&
        (camera.kind === 'webcam' ||
          camera.kind === 'screen' ||
          camera.kind === 'video' ||
          camera.kind === 'playlist' ||
          camera.kind === 'slideshow')
      );
      const activeTargetFrameMs = s.isCaptureActive
        ? 1000 / Math.max(24, s.targetFps || 30)
        : targetFrameMs;
      const liveFrameMs =
        s.isCaptureActive ||
        pgmViewerCount > 0 ||
        activeOutputModes.length > 0 ||
        tr.active ||
        hasLiveProgramSource
          ? activeTargetFrameMs
          : idleFrameMs;
      const minInterval =
        document.hidden &&
        !s.isCaptureActive &&
        pgmViewerCount === 0 &&
        activeOutputModes.length === 0 &&
        !tr.active
          ? 200
          : tr.active
          ? Math.min(activeTargetFrameMs, 1000 / 30)
          : liveFrameMs;

      if (now - lastFrameRender < minInterval - 1) {
        rafId = requestAnimationFrame(frame);
        return;
      }

      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      lastFrameRender = now;

      // Animate Fade-to-Black
      const targetFtb = s.isFtbActive ? 1 : 0;
      ftbAlphaRef.current += (targetFtb - ftbAlphaRef.current) * Math.min(1, dt * 6);
      if (Math.abs(targetFtb - ftbAlphaRef.current) < 0.002) {
        ftbAlphaRef.current = targetFtb;
      }

      // Animate Lower Third entrance/exit
      const targetLt = s.lowerThirdOverlay.visible ? 1 : 0;
      lowerThirdAnimRef.current +=
        (targetLt - lowerThirdAnimRef.current) * Math.min(1, dt * 7.5);
      if (Math.abs(targetLt - lowerThirdAnimRef.current) < 0.005) {
        lowerThirdAnimRef.current = targetLt;
      }

      // Compute camera transition progress
      let transProgress = 0;
      let primaryId = s.programCameraId;
      let secondaryId: string | undefined = undefined;
      let activeTransType: TransitionType = s.transitionType;

      if (tr.active) {
        const elapsed = now - tr.startTime;
        const t = Math.min(1, elapsed / Math.max(1, tr.duration));
        primaryId = tr.fromId;
        secondaryId = tr.toId;
        activeTransType = tr.type;
        transProgress = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

        if (t >= 1) {
          tr.active = false;
          setProgramCameraId(tr.toId);
          setPreviewCameraId(tr.fromId);
          setIsTransitioning(false);
        }
      }

      const findCam = (id: string | undefined) =>
        id ? s.cameras.find((c) => c.id === id) : undefined;

      const activeFileVideoIds = new Set<string>();
      const collectActiveFileVideo = (camera: CameraSource | undefined) => {
        if (camera?.kind === 'video' || camera?.kind === 'playlist') {
          activeFileVideoIds.add(camera.id);
        }
      };
      collectActiveFileVideo(findCam(primaryId));
      collectActiveFileVideo(findCam(secondaryId));
      collectActiveFileVideo(findCam(s.previewCameraId));
      if (s.splitScreen.visible || s.previewSplitVisible) {
        s.splitScreen.slots.forEach((slotId) => collectActiveFileVideo(findCam(slotId)));
      }
      pauseInactiveFileVideos(s.cameras, activeFileVideoIds, assetCacheRef.current.videos);

      const hasProgramOverlay =
        s.lyricsOverlay.visible ||
        s.bibleOverlay.visible ||
        s.lowerThirdOverlay.visible ||
        s.graphicOverlayCameraIds.length > 0 ||
        lowerThirdAnimRef.current > 0.01 ||
        s.countdown.visible;

      const dynamicCameraIds = new Set<string>();
      const collectDynamicCamera = (camera: CameraSource | undefined) => {
        if (
          camera &&
          (camera.kind === 'webcam' ||
            camera.kind === 'screen' ||
            camera.kind === 'video' ||
            camera.kind === 'playlist' ||
            camera.kind === 'slideshow')
        ) {
          dynamicCameraIds.add(camera.id);
        }
      };
      collectDynamicCamera(findCam(primaryId));
      collectDynamicCamera(findCam(secondaryId));
      if (s.splitScreen.visible) {
        s.splitScreen.slots.forEach((slotId) => collectDynamicCamera(findCam(slotId)));
      }

      const graphicImageLoading = s.graphicOverlayCameraIds.some((cameraId) => {
        const camera = s.cameras.find((item) => item.id === cameraId && item.kind === 'image');
        const image = camera?.src ? assetCacheRef.current.images.get(camera.src) : undefined;
        return Boolean(camera?.src && (!image || !image.complete));
      });

      const pgmSig = [
        primaryId,
        secondaryId,
        activeTransType,
        transProgress,
        ftbAlphaRef.current,
        s.portraitFitMode,
        s.splitScreen.visible,
        s.splitScreen.layout,
        s.splitScreen.gap,
        s.splitScreen.slots.join(','),
        s.lyricsOverlay.visible,
        s.lyricsOverlay.text,
        s.bibleOverlay.visible,
        s.bibleOverlay.reference,
        s.lowerThirdOverlay.visible,
        s.lowerThirdOverlay.title,
        s.lowerThirdOverlay.subtitle,
        lowerThirdAnimRef.current,
        s.countdown.visible,
        s.countdown.remainingSeconds,
        s.graphicOverlayCameraIds.join(','),
        s.backdropSrc,
      ].join('|');
      const camerasChanged = s.cameras !== lastPgmCameras;
      const pgmChanged = pgmSig !== lastPgmSig || camerasChanged;
      if (camerasChanged) lastPgmCameras = s.cameras;
      const hasDynamicProgram = dynamicCameraIds.size > 0 || graphicImageLoading;
      const hasOverlayAnimation =
        (s.lowerThirdOverlay.visible && lowerThirdAnimRef.current < 0.995) ||
        (!s.lowerThirdOverlay.visible && lowerThirdAnimRef.current > 0.005);
      const shouldRenderProgram =
        pgmChanged ||
        hasDynamicProgram ||
        s.ambientMotion ||
        tr.active ||
        hasOverlayAnimation ||
        s.isCaptureActive ||
        pgmViewerCount > 0 ||
        (s.isFtbActive && ftbAlphaRef.current < 0.995);
      if (shouldRenderProgram) lastPgmSig = pgmSig;

      // Render Program Canvas (1280×720) & skip redundant clean-feed pass when no overlays are on air
      const pgmCanvas = programCanvasRef.current;
      let cleanFeedCanvas: HTMLCanvasElement | null = pgmCanvas;
      if (pgmCanvas && shouldRenderProgram) {
        let portraitBaseCanvas: HTMLCanvasElement = pgmCanvas;

        const needsFullPortrait = s.recordingMode !== 'single-landscape';
        const shouldRenderPortrait =
          needsFullPortrait ||
          (!s.isCaptureActive && now - lastPortraitRender >= 125);
        const needsCleanFeed =
          activeOutputModes.includes('clean') ||
          (hasProgramOverlay && shouldRenderPortrait);

        if (hasProgramOverlay && needsCleanFeed) {
          if (!rawProgramCanvasRef.current) {
            const off = document.createElement('canvas');
            off.width = pgmCanvas.width;
            off.height = pgmCanvas.height;
            rawProgramCanvasRef.current = off;
          }
          const rawCanvas = rawProgramCanvasRef.current;
          if (rawCanvas.width !== pgmCanvas.width || rawCanvas.height !== pgmCanvas.height) {
            rawCanvas.width = pgmCanvas.width;
            rawCanvas.height = pgmCanvas.height;
          }
          const rawCtx = getCtx(rawCanvas);
          if (rawCtx) {
            renderBroadcastScene({
              ctx: rawCtx,
              width: rawCanvas.width,
              height: rawCanvas.height,
              nowMs: now,
              primaryCamera: findCam(primaryId),
              secondaryCamera: findCam(secondaryId),
              allCameras: s.cameras,
              splitScreen: s.splitScreen,
              transitionType: activeTransType,
              transitionProgress: transProgress,
              ftbAlpha: ftbAlphaRef.current,
              ambientMotion: s.ambientMotion,
              lyrics: { ...s.lyricsOverlay, visible: false },
              bible: { ...s.bibleOverlay, visible: false },
              lowerThird: { ...s.lowerThirdOverlay, visible: false },
              lowerThirdAnim: 0,
              countdown: { ...s.countdown, visible: false },
              backdropSrc: s.backdropSrc,
              cache: assetCacheRef.current,
            });
            portraitBaseCanvas = rawCanvas;
          }
        }
        cleanFeedCanvas = portraitBaseCanvas;

        const ctx = getCtx(pgmCanvas);
        if (ctx) {
          renderBroadcastScene({
            ctx,
            width: pgmCanvas.width,
            height: pgmCanvas.height,
            nowMs: now,
            primaryCamera: findCam(primaryId),
            secondaryCamera: findCam(secondaryId),
            allCameras: s.cameras,
            splitScreen: s.splitScreen,
            transitionType: activeTransType,
            transitionProgress: transProgress,
            ftbAlpha: ftbAlphaRef.current,
            ambientMotion: s.ambientMotion,
            lyrics: s.lyricsOverlay,
            bible: s.bibleOverlay,
            lowerThird: s.lowerThirdOverlay,
            lowerThirdAnim: lowerThirdAnimRef.current,
            countdown: s.countdown,
            graphicOverlayCameraIds: s.graphicOverlayCameraIds,
            backdropSrc: s.backdropSrc,
            cache: assetCacheRef.current,
          });
        }

        // Render Portrait 9:16 Canvas only when needed (full rate in portrait/dual, throttled idle preview in 16:9 mode)
        if (shouldRenderPortrait) {
          lastPortraitRender = now;
          const portraitCanvas = portraitCanvasRef.current;
          const pCtx = getCtx(portraitCanvas);
          if (portraitCanvas && pCtx) {
            renderPortraitScene({
              ctx: pCtx,
              sourceCanvas: pgmCanvas,
              rawCameraCanvas: portraitBaseCanvas,
              width: portraitCanvas.width,
              height: portraitCanvas.height,
              fitMode: s.portraitFitMode,
              lyrics: s.lyricsOverlay,
              bible: s.bibleOverlay,
              lowerThird: s.lowerThirdOverlay,
              countdown: s.countdown,
              allCameras: s.cameras,
              graphicOverlayCameraIds: s.graphicOverlayCameraIds,
              cache: assetCacheRef.current,
            });
          }
        }
      }

      if (!document.hidden && now - lastOutputClientCheck >= 3000) {
        lastOutputClientCheck = now;
        void refreshOutputClients();
      }

      if (
        pgmCanvas &&
        pgmViewerCount > 0 &&
        pgmOutputSocket?.readyState === WebSocket.OPEN &&
        pgmOutputSocket.bufferedAmount < 512 * 1024 &&
        !pgmFrameEncoding &&
        now - lastPgmOutputFrameAt >= 33
      ) {
        lastPgmOutputFrameAt = now;
        pgmFrameEncoding = true;
        try {
          pgmCanvas.toBlob((blob) => {
            pgmFrameEncoding = false;
            if (!blob) {
              if (performance.now() - lastOutputErrorAt > 5000) {
                console.error('Could not encode the Full HD PGM frame for OBS.');
                lastOutputErrorAt = performance.now();
              }
              return;
            }
            if (
              pgmViewerCount > 0 &&
              pgmOutputSocket?.readyState === WebSocket.OPEN &&
              pgmOutputSocket.bufferedAmount < 512 * 1024
            ) {
              pgmOutputSocket.send(blob);
            }
          }, 'image/webp', 0.82);
        } catch (error) {
          pgmFrameEncoding = false;
          if (performance.now() - lastOutputErrorAt > 5000) {
            console.error('Could not encode the Full HD PGM frame for OBS.', error);
            lastOutputErrorAt = performance.now();
          }
        }
      }

      const outputCanvases = new Map<string, HTMLCanvasElement>();
      if (pgmCanvas && activeOutputModes.includes('projector')) {
        outputCanvases.set('projector', pgmCanvas);
      }
      if (pgmCanvas && activeOutputModes.includes('clean') && cleanFeedCanvas) {
        outputCanvases.set('clean', cleanFeedCanvas);
      }
      if (pgmCanvas && activeOutputModes.includes('overlays')) {
        const overlayCanvas =
          outputOverlayCanvasRef.current ??
          (outputOverlayCanvasRef.current = document.createElement('canvas'));
        if (overlayCanvas.width !== pgmCanvas.width || overlayCanvas.height !== pgmCanvas.height) {
          overlayCanvas.width = pgmCanvas.width;
          overlayCanvas.height = pgmCanvas.height;
        }
        const overlayCtx = overlayCanvas.getContext('2d', { alpha: true });
        if (overlayCtx) {
          renderBroadcastScene({
            ctx: overlayCtx,
            width: overlayCanvas.width,
            height: overlayCanvas.height,
            nowMs: now,
            primaryCamera: undefined,
            secondaryCamera: undefined,
            transitionType: 'cut',
            transitionProgress: 0,
            ftbAlpha: 0,
            ambientMotion: s.ambientMotion,
            lyrics: s.lyricsOverlay,
            bible: s.bibleOverlay,
            lowerThird: s.lowerThirdOverlay,
            lowerThirdAnim: lowerThirdAnimRef.current,
            countdown: s.countdown,
            allCameras: s.cameras,
            graphicOverlayCameraIds: s.graphicOverlayCameraIds,
            backdropSrc: s.backdropSrc,
            cache: assetCacheRef.current,
            overlaysOnly: true,
          });
          outputCanvases.set('overlays', overlayCanvas);
        }
      }

      for (const [mode, canvas] of outputCanvases) {
        const socket = outputSockets.get(mode);
        if (
          !socket ||
          socket.readyState !== WebSocket.OPEN ||
          socket.bufferedAmount >= 512 * 1024 ||
          outputFrameEncoding.has(mode)
        ) {
          continue;
        }
        outputFrameEncoding.add(mode);
        try {
          canvas.toBlob(
            (blob) => {
              outputFrameEncoding.delete(mode);
              if (!blob) {
                if (performance.now() - lastOutputErrorAt > 5000) {
                  console.error(`Could not encode the ${mode} playout frame.`);
                  lastOutputErrorAt = performance.now();
                }
                return;
              }
              if (
                outputSockets.get(mode) === socket &&
                socket.readyState === WebSocket.OPEN &&
                socket.bufferedAmount < 512 * 1024
              ) {
                socket.send(blob);
              }
            },
            'image/webp',
            mode === 'overlays' ? 0.9 : 0.82
          );
        } catch (error) {
          outputFrameEncoding.delete(mode);
          if (performance.now() - lastOutputErrorAt > 5000) {
            console.error(`Could not send the ${mode} playout frame.`, error);
            lastOutputErrorAt = performance.now();
          }
        }
      }

      // Render Preview Canvas at a lighter cadence (~10–12fps) unless preview state changed
      const pvwCanvas = previewCanvasRef.current;
      if (pvwCanvas) {
        const previewGraphicSig = s.previewGraphicCameraIds
          .map((cameraId) => {
            const camera = findCam(cameraId);
            return `${cameraId}:${camera?.src ?? ''}:${camera?.overlayScale ?? 1}:${camera?.overlayX ?? 0}:${camera?.overlayY ?? 0}`;
          })
          .join(',');
        const previewSig = `${s.previewCameraId}|${s.previewSplitVisible ? s.splitScreen.layout : ''}|${s.previewLyricsOverlay.visible ? s.previewLyricsOverlay.text : ''}|${s.previewBibleOverlay.visible ? s.previewBibleOverlay.reference : ''}|${s.previewLowerThirdOverlay.visible ? s.previewLowerThirdOverlay.title : ''}|${s.previewCountdownVisible}|${previewGraphicSig}`;
        const sigChanged = previewSig !== lastPreviewSig;
        const previewCamera = findCam(s.previewCameraId);
        const programBaseCamera = findCam(s.programCameraId);
        const previewBaseCamera =
          previewCamera?.kind === 'image' &&
          s.previewGraphicCameraIds.includes(previewCamera.id)
            ? programBaseCamera?.id === previewCamera.id
              ? s.cameras.find((camera) => camera.id !== previewCamera.id)
              : programBaseCamera
            : previewCamera;
        const previewGraphicImageLoading = s.previewGraphicCameraIds.some((cameraId) => {
          const camera = findCam(cameraId);
          const image = camera?.src ? assetCacheRef.current.images.get(camera.src) : undefined;
          return Boolean(camera?.src && (!image || !image.complete));
        });
        const previewIsDynamic =
          previewCamera &&
          (previewCamera.kind === 'webcam' ||
            previewCamera.kind === 'screen' ||
            previewCamera.kind === 'video' ||
            previewCamera.kind === 'playlist' ||
            previewCamera.kind === 'slideshow');
        if (
          sigChanged ||
          previewGraphicImageLoading ||
          (previewIsDynamic && now - lastPreviewRender >= previewFrameMs)
        ) {
          lastPreviewSig = previewSig;
          lastPreviewRender = now;
          const ctx = getCtx(pvwCanvas);
          if (ctx) {
            renderBroadcastScene({
              ctx,
              width: pvwCanvas.width,
              height: pvwCanvas.height,
              nowMs: now,
              primaryCamera: previewBaseCamera,
              secondaryCamera: undefined,
              allCameras: s.cameras,
              graphicOverlayCameraIds: s.previewGraphicCameraIds,
              splitScreen: { ...s.splitScreen, visible: s.previewSplitVisible },
              transitionType: 'cut',
              transitionProgress: 0,
              ftbAlpha: 0,
              ambientMotion: s.ambientMotion,
              lyrics: s.previewLyricsOverlay,
              bible: s.previewBibleOverlay,
              lowerThird: s.previewLowerThirdOverlay,
              lowerThirdAnim: s.previewLowerThirdOverlay.visible ? 1 : 0,
              countdown: { ...s.countdown, visible: s.previewCountdownVisible },
              backdropSrc: s.backdropSrc,
              cache: assetCacheRef.current,
            });
          }
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      pgmOutputActive = false;
      window.clearTimeout(pgmOutputReconnectTimer);
      pgmOutputSocket?.close();
      for (const timer of outputReconnectTimers.values()) window.clearTimeout(timer);
      for (const socket of outputSockets.values()) socket.close();
      outputSockets.clear();
    };
  }, []);

  // Countdown tick timer
  useEffect(() => {
    if (!countdown.running) return;
    const id = window.setInterval(() => {
      setCountdown((prev) => {
        if (!prev.running) return prev;
        if (prev.remainingSeconds <= 1) {
          if (prev.autoSwitchCameraId) {
            setProgramCameraId(prev.autoSwitchCameraId);
          }
          return {
            ...prev,
            remainingSeconds: 0,
            running: false,
            visible: false,
          };
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [countdown.running]);

  // Broadcast actions connected directly to YouTube RTMP relay

  // Camera switching handlers
  const handleCut = useCallback(() => {
    if (
      isAssignedImageOverlay(
        previewOverlaySelectionId ?? previewCameraId,
        camerasRef.current,
        overlayButtonAssignments
      )
    ) {
      return;
    }
    transitionAnimRef.current.active = false;
    setIsTransitioning(false);
    setProgramCameraId(previewCameraId);
    setPreviewCameraId(programCameraId);
    void mediaEngineClient.cut().catch(() => {});
  }, [overlayButtonAssignments, previewCameraId, previewOverlaySelectionId, programCameraId]);

  const handleAuto = useCallback(() => {
    if (transitionAnimRef.current.active) return;
    if (
      isAssignedImageOverlay(
        previewOverlaySelectionId ?? previewCameraId,
        camerasRef.current,
        overlayButtonAssignments
      )
    ) {
      return;
    }
    if (transitionType === 'cut') {
      handleCut();
      return;
    }
    transitionAnimRef.current = {
      active: true,
      startTime: performance.now(),
      duration: transitionDurationMs,
      fromId: programCameraId,
      toId: previewCameraId,
      type: transitionType,
    };
    setIsTransitioning(true);
    void mediaEngineClient.transition('fade', transitionDurationMs).catch(() => {});
  }, [
    handleCut,
    overlayButtonAssignments,
    previewCameraId,
    previewOverlaySelectionId,
    programCameraId,
    transitionDurationMs,
    transitionType,
  ]);

  const handleDirectCut = useCallback((camId: string) => {
    if (isAssignedImageOverlay(camId, camerasRef.current, overlayButtonAssignments)) {
      setPreviewOverlaySelectionId(camId);
      return;
    }
    const playlistCamera = camerasRef.current.find(
      (camera) => camera.id === camId && camera.kind === 'playlist'
    );
    if (playlistCamera?.playlist) {
      const video = assetCacheRef.current.videos.get(camId);
      const currentItem = playlistCamera.playlist.items[playlistCamera.playlist.currentIndex];
      const source = video?.getAttribute('data-src') ?? '';
      if (video) {
        video.play().catch((error: unknown) => {
          if (video.dataset.playlistErrorSrc === source) return;
          video.dataset.playlistErrorSrc = source;
          assetCacheRef.current.onPlaylistItemError?.(
            camId,
            currentItem?.name ?? 'Playlist video',
            getPlaylistPlaybackErrorMessage(error, video.error?.code)
          );
        });
      }
      const nextCameras = camerasRef.current.map((camera) =>
        camera.id === camId && camera.kind === 'playlist' && camera.playlist
          ? {
              ...camera,
              playlist: {
                ...camera.playlist,
                currentIndex:
                  video?.ended && !camera.playlist.loop ? 0 : camera.playlist.currentIndex,
                playing: true,
              },
            }
          : camera
      );
      camerasRef.current = nextCameras;
      setCameras(nextCameras);
    }
    transitionAnimRef.current.active = false;
    setIsTransitioning(false);
    setPreviewCameraId((prevPvw) =>
      programCameraId !== camId ? programCameraId : prevPvw
    );
    setProgramCameraId(camId);
  }, [overlayButtonAssignments, programCameraId]);

  const handleMoveCamera = useCallback((cameraId: string, direction: -1 | 1) => {
    const current = camerasRef.current;
    const index = current.findIndex((camera) => camera.id === cameraId);
    const nextIndex = index + direction;
    if (
      index < 0 ||
      nextIndex < 0 ||
      nextIndex >= current.length ||
      current[index].locked ||
      current[nextIndex].locked
    ) return;
    const reordered = [...current];
    [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
    camerasRef.current = reordered;
    setCameras(reordered);
  }, []);

  const handleRenameCamera = useCallback((cameraId: string, label: string) => {
    const nextLabel = label.trim().slice(0, 26);
    if (!nextLabel) return;
    const next = camerasRef.current.map((camera) =>
      camera.id === cameraId && !camera.locked ? { ...camera, label: nextLabel } : camera
    );
    camerasRef.current = next;
    setCameras(next);
  }, []);

  const handleUpdateCameraGroup = useCallback((cameraId: string, group: string) => {
    const normalizedGroup = group.trim().slice(0, 24);
    const next = camerasRef.current.map((camera) => {
      if (camera.id !== cameraId || camera.locked) return camera;
      const { group: _previousGroup, ...source } = camera;
      return normalizedGroup ? { ...source, group: normalizedGroup } : source;
    });
    camerasRef.current = next;
    setCameras(next);
  }, []);

  const handleToggleCameraLock = useCallback((cameraId: string) => {
    const next = camerasRef.current.map((camera) =>
      camera.id === cameraId ? { ...camera, locked: !camera.locked } : camera
    );
    camerasRef.current = next;
    setCameras(next);
  }, []);

  const handleDuplicateCamera = useCallback((cameraId: string) => {
    const current = camerasRef.current;
    const source = current.find((camera) => camera.id === cameraId);
    if (!source) return;
    const ordinal = current.filter((camera) => camera.kind === source.kind).length + 1;
    const prefix = source.shortLabel.replace(/\s*\d+\s*$/, '').trim() || 'IN';
    const duplicate: CameraSource = {
      ...source,
      id: generateId('source'),
      label: `${source.label} Copy`.slice(0, 26),
      shortLabel: `${prefix} ${ordinal}`,
      locked: false,
      audioEnabled: source.kind === 'screen' ? false : source.audioEnabled,
      stream: source.stream,
      playlist: source.playlist
        ? {
            ...source.playlist,
            playing: false,
            muted: true,
            items: source.playlist.items.map((item) => ({ ...item })),
          }
        : undefined,
      slideshow: source.slideshow
        ? {
            ...source.slideshow,
            playing: false,
            startedAtMs: 0,
            manualSlideIndex: 0,
            slides: source.slideshow.slides.map((slide) => ({ ...slide })),
          }
        : undefined,
      videoConfig: source.videoConfig
        ? { ...source.videoConfig, muted: true }
        : source.videoConfig,
    };
    const next = [...current, duplicate];
    camerasRef.current = next;
    setCameras(next);
    setPreviewCameraId(duplicate.id);
  }, []);

  const handleReconnectCamera = useCallback(async (cameraId: string) => {
    const camera = camerasRef.current.find((item) => item.id === cameraId);
    if (!camera?.deviceId || camera.kind !== 'webcam') {
      setDeviceError('This camera has no saved device identifier. Refresh devices and add it again.');
      return;
    }
    const activeTrack = camera.stream?.getVideoTracks().find(
      (track) => track.readyState === 'live'
    );
    if (activeTrack) {
      setPreviewCameraId(camera.id);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setDeviceError('Camera access is not supported in this browser.');
      return;
    }

    setDeviceError(null);
    try {
      const stream = await openCameraCapture(camera.deviceId, {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 60 },
      });
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stream.getTracks().forEach((item) => item.stop());
        throw new Error('The selected device opened without a video track.');
      }
      const reconnected = { ...camera, stream, isLiveDevice: true };
      camerasRef.current = camerasRef.current.map((item) =>
        item.id === cameraId ? reconnected : item
      );
      setCameras((previous) =>
        previous.map((item) => (item.id === cameraId ? reconnected : item))
      );
      videoCameraIdsRef.current.set(camera.deviceId, cameraId);
      scannedVideoDeviceIdsRef.current.add(camera.deviceId);
      watchCameraStream(cameraId, stream);
      setPreviewCameraId(cameraId);
    } catch (err) {
      setDeviceError(describeCameraDeviceError(err));
    }
  }, [watchCameraStream]);

  // Add real screen share via getDisplayMedia
  const handleAddScreenShare = useCallback(async () => {
    setDeviceError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setDeviceError('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 60 } },
          audio: true,
        });
      } catch (err) {
        if (err instanceof Error && err.message.toLowerCase().includes('cancel')) {
          throw err;
        }
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
      }
      const id = generateId('screen');
      const count = cameras.filter((c) => c.kind === 'screen').length + 1;
      const newCam: CameraSource = {
        id,
        label: `Screen Share ${count}`,
        shortLabel: `SCR ${count}`,
        kind: 'screen',
        stream,
        isLiveDevice: true,
      };
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setCameras((prev) => prev.filter((c) => c.id !== id));
      });
      setCameras((prev) => [...prev, newCam]);
      setPreviewCameraId(id);
    } catch (err) {
      if (err instanceof Error && !err.message.toLowerCase().includes('cancel')) {
        setDeviceError(err.message);
      }
    }
  }, [cameras]);

  const handleRemoveCamera = useCallback(
    (id: string) => {
      const target = cameras.find((camera) => camera.id === id);
      if (!target) return;

      if (target.locked) {
        setDeviceError(`${target.label} is locked. Unlock it before removing the input.`);
        return;
      }
      const remaining = cameras.filter((camera) => camera.id !== id);
      setActiveGraphicOverlaySlots((active) =>
        active.map((cameraId) => (cameraId === id ? null : cameraId))
      );
      setOverlayButtonAssignments((assignments) =>
        assignments.map((assignment) =>
          assignment?.kind === 'image' && assignment.id === id ? null : assignment
        )
      );
      if (
        target.stream &&
        !remaining.some((camera) => camera.stream === target.stream)
      ) {
        target.stream.getTracks().forEach((track) => track.stop());
      }
      if (target.kind === 'webcam' && target.deviceId) {
        const sharedDeviceSource = remaining.find(
          (camera) => camera.kind === 'webcam' && camera.deviceId === target.deviceId
        );
        if (sharedDeviceSource) {
          videoCameraIdsRef.current.set(target.deviceId, sharedDeviceSource.id);
        } else {
          videoCameraIdsRef.current.delete(target.deviceId);
        }
      }
      if (target.kind === 'video' || target.kind === 'image') {
        if (target.src?.startsWith('blob:') && !remaining.some((camera) => sourceReferencesUrl(camera, target.src!))) {
          URL.revokeObjectURL(target.src);
        }
        if (
          target.assetStorageId &&
          !remaining.some((camera) => sourceReferencesAsset(camera, target.assetStorageId!))
        ) {
          void deleteInputAsset(target.assetStorageId).catch((err: unknown) => {
            setDeviceError(
              err instanceof Error ? err.message : `Could not delete ${target.label} from project storage.`
            );
          });
        }
      }
      if (target.kind === 'playlist' && target.playlist) {
        target.playlist.items.forEach((item) => {
          if (item.src?.startsWith('blob:') && !remaining.some((camera) => sourceReferencesUrl(camera, item.src!))) {
            URL.revokeObjectURL(item.src);
          }
          if (
            item.storageId &&
            !remaining.some((camera) => sourceReferencesAsset(camera, item.storageId!))
          ) {
            void deletePlaylistVideo(item.storageId).catch((err: unknown) => {
              setDeviceError(
                err instanceof Error ? err.message : `Could not delete ${item.name} from storage.`
              );
            });
          }
        });
      }
      if (target.kind === 'slideshow' && target.slideshow) {
        target.slideshow.slides.forEach((slide) => {
          if (slide.src.startsWith('blob:') && !remaining.some((camera) => sourceReferencesUrl(camera, slide.src))) {
            URL.revokeObjectURL(slide.src);
          }
          if (
            slide.assetStorageId &&
            !remaining.some((camera) => sourceReferencesAsset(camera, slide.assetStorageId!))
          ) {
            void deleteInputAsset(slide.assetStorageId).catch((err: unknown) => {
              setDeviceError(
                err instanceof Error
                  ? err.message
                  : `Could not delete ${slide.name} from project storage.`
              );
            });
          }
        });
      }
      const lutStorageId = target.colorGrade?.lutStorageId;
      if (
        lutStorageId &&
        !remaining.some((camera) => sourceReferencesAsset(camera, lutStorageId))
      ) {
        assetCacheRef.current.colorLuts?.delete(lutStorageId);
        void deleteInputAsset(lutStorageId).catch((err: unknown) => {
          setDeviceError(
            err instanceof Error ? err.message : `Could not delete the LUT for ${target.label}.`
          );
        });
      }

      const fallbackId = remaining[0]?.id ?? '';
      camerasRef.current = remaining;
      setCameras(remaining);
      if (previewCameraId === id) {
        setPreviewCameraId(
          remaining.find((camera) => camera.id !== programCameraId)?.id ?? fallbackId
        );
      }
      if (programCameraId === id) {
        setProgramCameraId(
          remaining.find((camera) => camera.id === previewCameraId)?.id ?? fallbackId
        );
      }
      setSplitScreen((current) => ({
        ...current,
        slots: current.slots.map((cameraId) => (cameraId === id ? fallbackId : cameraId)),
      }));
      const cachedVideo = assetCacheRef.current.videos.get(id);
      if (cachedVideo) {
        cachedVideo.pause();
        cachedVideo.removeAttribute('src');
        cachedVideo.load();
        assetCacheRef.current.videos.delete(id);
      }
    },
    [cameras, previewCameraId, programCameraId]
  );

  const handleCycleFitMode = useCallback((id: string) => {
    const order: FitMode[] = ['cover', 'contain', 'fill'];
    setCameras((prev) =>
      prev.map((cam) => {
        if (cam.id !== id) return cam;
        const curIdx = order.indexOf(cam.fitMode ?? 'cover');
        return { ...cam, fitMode: order[(curIdx + 1) % order.length] };
      })
    );
  }, []);

  const handleToggleSlideshowPlay = useCallback((id: string) => {
    setCameras((prev) =>
      prev.map((cam) => {
        if (cam.id !== id || cam.kind !== 'slideshow' || !cam.slideshow) return cam;
        const nextPlaying = !cam.slideshow.playing;
        return {
          ...cam,
          slideshow: {
            ...cam.slideshow,
            playing: nextPlaying,
            manualSlideIndex: nextPlaying ? null : cam.slideshow.manualSlideIndex,
            startedAtMs: nextPlaying ? performance.now() : cam.slideshow.startedAtMs,
          },
        };
      })
    );
  }, []);

  const handleStepSlideshow = useCallback((id: string, delta: number) => {
    setCameras((prev) =>
      prev.map((cam) => {
        if (cam.id !== id || cam.kind !== 'slideshow' || !cam.slideshow) return cam;
        const count = cam.slideshow.slides.length;
        if (count === 0) return cam;
        const base =
          typeof cam.slideshow.manualSlideIndex === 'number'
            ? cam.slideshow.manualSlideIndex
            : 0;
        const nextIndex = ((base + delta) % count + count) % count;
        return {
          ...cam,
          slideshow: {
            ...cam.slideshow,
            playing: false,
            manualSlideIndex: nextIndex,
          },
        };
      })
    );
  }, []);

  const handleJumpSlideshow = useCallback((id: string, index: number) => {
    setCameras((prev) =>
      prev.map((cam) => {
        if (cam.id !== id || cam.kind !== 'slideshow' || !cam.slideshow) return cam;
        return {
          ...cam,
          slideshow: {
            ...cam.slideshow,
            playing: false,
            manualSlideIndex: index,
          },
        };
      })
    );
  }, []);

  const handleReorderSlideshow = useCallback(
    (id: string, sourceIndex: number, targetIndex: number) => {
      if (sourceIndex === targetIndex) return;
      setCameras((previous) =>
        previous.map((camera) => {
          const config = camera.id === id && camera.kind === 'slideshow'
            ? camera.slideshow
            : undefined;
          if (!config || sourceIndex < 0 || targetIndex < 0 ||
              sourceIndex >= config.slides.length || targetIndex >= config.slides.length) {
            return camera;
          }
          const now = performance.now();
          const durationMs = Math.max(1500, config.durationSeconds * 1000);
          const elapsed = config.playing ? Math.max(0, now - config.startedAtMs) : 0;
          const activeIndex = config.playing
            ? Math.floor(elapsed / durationMs) % config.slides.length
            : config.manualSlideIndex ?? 0;
          const activeSlideId = config.slides[activeIndex]?.id;
          const slides = [...config.slides];
          const [moved] = slides.splice(sourceIndex, 1);
          slides.splice(targetIndex, 0, moved);
          const nextActiveIndex = Math.max(
            0,
            slides.findIndex((slide: SlideshowSlide) => slide.id === activeSlideId)
          );
          return {
            ...camera,
            slideshow: {
              ...config,
              slides,
              manualSlideIndex: config.playing ? config.manualSlideIndex : nextActiveIndex,
              startedAtMs: config.playing
                ? now - (nextActiveIndex * durationMs + elapsed % durationMs)
                : config.startedAtMs,
            },
          };
        })
      );
    },
    []
  );

  const handleAssignOverlay = useCallback(
    (slot: number, assignment: OverlayButtonAssignment | null) => {
      setOverlayButtonAssignments((previous) =>
        previous.map((current, index) => (index === slot ? assignment : current))
      );
    },
    [overlayButtonAssignments]
  );

  const handleToggleImageOverlay = useCallback(
    (slot: number, cameraId: string) => {
      const current = overlayButtonAssignments[slot];
      const isClearing = current?.kind === 'image' && current.id === cameraId;
      handleAssignOverlay(slot, isClearing ? null : { kind: 'image', id: cameraId });

      if (isClearing) {
        const assignedElsewhere = overlayButtonAssignments.some(
          (assignment, index) =>
            index !== slot && assignment?.kind === 'image' && assignment.id === cameraId
        );
        if (!assignedElsewhere && previewOverlaySelectionId === cameraId) {
          setPreviewOverlaySelectionId(null);
        }
        return;
      }

      if (previewCameraId === cameraId) {
        setPreviewOverlaySelectionId(cameraId);
        const previousCameraId = previousPreviewCameraIdRef.current;
        const fallbackId =
          previousCameraId && previousCameraId !== cameraId
            ? camerasRef.current.find((camera) => camera.id === previousCameraId)?.id
            : undefined;
        const nextPreviewId =
          fallbackId ??
          (programCameraId !== cameraId ? programCameraId : undefined) ??
          camerasRef.current.find((camera) => camera.id !== cameraId)?.id;
        if (nextPreviewId) {
          previousPreviewCameraIdRef.current = nextPreviewId;
          setPreviewCameraId(nextPreviewId);
        }
      }
    },
    [
      handleAssignOverlay,
      overlayButtonAssignments,
      previewCameraId,
      previewOverlaySelectionId,
      programCameraId,
    ]
  );

  const handleSelectPreview = useCallback(
    (cameraId: string) => {
      const camera = camerasRef.current.find((item) => item.id === cameraId);
      const isAssignedGraphic = isAssignedImageOverlay(
        cameraId,
        camerasRef.current,
        overlayButtonAssignments
      );
      if (isAssignedGraphic) {
        setPreviewOverlaySelectionId(cameraId);
        if (previewCameraId === cameraId) {
          const previousCameraId = previousPreviewCameraIdRef.current;
          const fallbackId =
            previousCameraId && previousCameraId !== cameraId
              ? camerasRef.current.find((item) => item.id === previousCameraId)?.id
              : undefined;
          const nextPreviewId =
            fallbackId ??
            (programCameraId !== cameraId ? programCameraId : undefined) ??
            camerasRef.current.find((item) => item.id !== cameraId)?.id;
          if (nextPreviewId) {
            previousPreviewCameraIdRef.current = nextPreviewId;
            setPreviewCameraId(nextPreviewId);
          }
        }
        return;
      }

      previousPreviewCameraIdRef.current = previewCameraId;
      setPreviewOverlaySelectionId(null);
      setPreviewCameraId(cameraId);
    },
    [overlayButtonAssignments, previewCameraId, programCameraId]
  );

  const handleUpdateImageOverlayTransform = useCallback(
    (cameraId: string, patch: { overlayScale?: number; overlayX?: number; overlayY?: number }) => {
      setCameras((previous) =>
        previous.map((camera) =>
          camera.id === cameraId && camera.kind === 'image'
            ? { ...camera, ...patch }
            : camera
        )
      );
    },
    []
  );

  const handlePreviewOverlayPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = event.currentTarget;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
      const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
      const scene = sceneRef.current;

      for (let index = scene.previewGraphicCameraIds.length - 1; index >= 0; index -= 1) {
        const cameraId = scene.previewGraphicCameraIds[index];
        const camera = scene.cameras.find(
          (candidate) => candidate.id === cameraId && candidate.kind === 'image'
        );
        if (!camera?.src || camera.locked) continue;
        const image = assetCacheRef.current.images.get(camera.src);
        if (!image?.complete || !image.naturalWidth || !image.naturalHeight) continue;
        const overlayRect = getGraphicOverlayRect(camera, image, canvas.width, canvas.height);
        if (!overlayRect) continue;
        if (
          x < overlayRect.x ||
          x > overlayRect.x + overlayRect.width ||
          y < overlayRect.y ||
          y > overlayRect.y + overlayRect.height
        ) {
          continue;
        }

        event.preventDefault();
        canvas.setPointerCapture(event.pointerId);
        previewOverlayDragRef.current = {
          pointerId: event.pointerId,
          cameraId,
          clientX: event.clientX,
          clientY: event.clientY,
          overlayX: camera.overlayX ?? 0,
          overlayY: camera.overlayY ?? 0,
          width: rect.width,
          height: rect.height,
        };
        return;
      }
    },
    []
  );

  const handlePreviewOverlayPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const drag = previewOverlayDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      handleUpdateImageOverlayTransform(drag.cameraId, {
        overlayX: Math.max(
          -1,
          Math.min(1, drag.overlayX + ((event.clientX - drag.clientX) / drag.width) * 2)
        ),
        overlayY: Math.max(
          -1,
          Math.min(1, drag.overlayY + ((event.clientY - drag.clientY) / drag.height) * 2)
        ),
      });
    },
    [handleUpdateImageOverlayTransform]
  );

  const handlePreviewOverlayPointerEnd = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const drag = previewOverlayDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      previewOverlayDragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    },
    []
  );

  const handleRemoveLowerThirdPreset = useCallback((id: string) => {
    setLowerThirdPresets((previous) => previous.filter((preset) => preset.id !== id));
    setOverlayButtonAssignments((assignments) =>
      assignments.map((assignment) =>
        assignment?.kind === 'lower-third' && assignment.id === id ? null : assignment
      )
    );
  }, []);

  const handleActivateOverlay = useCallback(
    (slot: number) => {
      const assignment = overlayButtonAssignments[slot];
      if (!assignment) {
        setActiveGraphicOverlaySlots((previous) =>
          previous.map((activeId, index) => (index === slot ? null : activeId))
        );
        return;
      }
      if (assignment.kind === 'image') {
        setActiveGraphicOverlaySlots((previous) =>
          previous.map((activeId, index) =>
            index === slot ? (activeId === assignment.id ? null : assignment.id) : activeId
          )
        );
        return;
      }

      const preset = lowerThirdPresets.find((item) => item.id === assignment.id);
      if (!preset) return;
      setActiveGraphicOverlaySlots((previous) =>
        previous.map((activeId, index) => (index === slot ? null : activeId))
      );
      setLowerThirdOverlay((previous) => {
        if (
          previous.visible &&
          previous.title === preset.title &&
          previous.subtitle === preset.subtitle
        ) {
          return { ...previous, visible: false };
        }
        return {
          visible: true,
          title: preset.title,
          subtitle: preset.subtitle,
          style: preset.style,
          position: preset.position,
        };
      });
    },
    [lowerThirdPresets, overlayButtonAssignments]
  );

  const handleUpdateSlideshowConfig = useCallback(
    (id: string, patch: { durationSeconds?: number; zoomEnabled?: boolean }) => {
      setCameras((prev) =>
        prev.map((cam) => {
          if (cam.id !== id || cam.kind !== 'slideshow' || !cam.slideshow) return cam;
          return {
            ...cam,
            slideshow: {
              ...cam.slideshow,
              ...patch,
            },
          };
        })
      );
    },
    []
  );

  const handleToggleMirror = useCallback((id: string) => {
    setCameras((prev) =>
      prev.map((cam) => (cam.id === id ? { ...cam, mirrored: !cam.mirrored } : cam))
    );
  }, []);

  const handleUpdateColorGrade = useCallback(
    (cameraId: string, patch: Partial<CameraColorGrade>) => {
      const current = camerasRef.current.find((camera) => camera.id === cameraId);
      if (!current || current.locked) return;
      const grade = { ...DEFAULT_CAMERA_COLOR_GRADE, ...current.colorGrade, ...patch };
      const next = camerasRef.current.map((camera) =>
        camera.id === cameraId ? { ...camera, colorGrade: grade } : camera
      );
      camerasRef.current = next;
      setCameras(next);
    },
    []
  );

  const handleUploadColorLut = useCallback(async (cameraId: string, file: File) => {
    const camera = camerasRef.current.find((item) => item.id === cameraId);
    if (!camera || camera.locked) throw new Error('Unlock this input before changing its LUT.');
    if (!file.name.toLocaleLowerCase().endsWith('.cube')) {
      throw new Error('Choose a .cube 3D LUT file.');
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error('The .cube LUT file must be 10 MB or smaller.');
    }

    const lut = parseCubeLut(await file.text());
    const storageId = generateId('lut');
    await saveInputAsset(storageId, file);

    const current = camerasRef.current.find((item) => item.id === cameraId);
    if (!current || current.locked) {
      await deleteInputAsset(storageId);
      throw new Error('The input changed while the LUT was being loaded. Try again.');
    }

    const previousStorageId = current.colorGrade?.lutStorageId;
    const next = camerasRef.current.map((item) =>
      item.id === cameraId
        ? {
            ...item,
            colorGrade: {
              ...DEFAULT_CAMERA_COLOR_GRADE,
              ...item.colorGrade,
              lutStorageId: storageId,
              lutName: file.name,
            },
          }
        : item
    );
    camerasRef.current = next;
    const colorLuts = assetCacheRef.current.colorLuts ?? new Map();
    assetCacheRef.current.colorLuts = colorLuts;
    colorLuts.set(storageId, lut);
    setCameras(next);

    if (
      previousStorageId &&
      !next.some((item) => item.id !== cameraId && sourceReferencesAsset(item, previousStorageId))
    ) {
      colorLuts.delete(previousStorageId);
      void deleteInputAsset(previousStorageId).catch((error: unknown) => {
        setDeviceError(
          error instanceof Error ? error.message : 'Could not remove the replaced LUT file.'
        );
      });
    }
  }, []);

  const handleClearColorLut = useCallback((cameraId: string) => {
    const current = camerasRef.current.find((camera) => camera.id === cameraId);
    if (!current || current.locked || !current.colorGrade?.lutStorageId) return;
    const storageId = current.colorGrade.lutStorageId;
    const next = camerasRef.current.map((camera) =>
      camera.id === cameraId
        ? {
            ...camera,
            colorGrade: {
              ...DEFAULT_CAMERA_COLOR_GRADE,
              ...camera.colorGrade,
              lutStorageId: undefined,
              lutName: undefined,
            },
          }
        : camera
    );
    camerasRef.current = next;
    setCameras(next);
    if (!next.some((camera) => sourceReferencesAsset(camera, storageId))) {
      assetCacheRef.current.colorLuts?.delete(storageId);
      void deleteInputAsset(storageId).catch((error: unknown) => {
        setDeviceError(
          error instanceof Error ? error.message : 'Could not remove the imported LUT file.'
        );
      });
    }
  }, []);

  const handleUpdateVideoConfig = useCallback(
    (
      id: string,
      patch: { loop?: boolean; muted?: boolean; volume?: number; playbackRate?: number }
    ) => {
      const channelPatch: { muted?: boolean; gain?: number } = {};
      if (typeof patch.muted === 'boolean') channelPatch.muted = patch.muted;
      if (typeof patch.volume === 'number') channelPatch.gain = patch.volume;
      if (Object.keys(channelPatch).length > 0) {
        audio.updateChannel(`cam-audio-${id}`, channelPatch);
      }
      setCameras((prev) =>
        prev.map((cam) =>
          cam.id === id
            ? {
                ...cam,
                videoConfig: {
                  loop: cam.videoConfig?.loop ?? true,
                  muted: cam.videoConfig?.muted ?? true,
                  volume: cam.videoConfig?.volume ?? 1,
                  playbackRate: cam.videoConfig?.playbackRate ?? 1,
                  ...patch,
                },
              }
            : cam
        )
      );
    },
    [audio.updateChannel]
  );

  const handleUpdatePlaylistConfig = useCallback(
    (id: string, patch: Partial<VideoPlaylistConfig>) => {
      const existing = camerasRef.current.find(
        (camera) => camera.id === id && camera.kind === 'playlist'
      )?.playlist;
      if (!existing) return;

      const next = camerasRef.current.map((camera) => {
        if (camera.id !== id || camera.kind !== 'playlist' || !camera.playlist) return camera;
        const items = patch.items ?? camera.playlist.items;
        const maxIndex = Math.max(0, items.length - 1);
        return {
          ...camera,
          playlist: {
            ...camera.playlist,
            ...patch,
            currentIndex: Math.max(
              0,
              Math.min(maxIndex, patch.currentIndex ?? camera.playlist.currentIndex)
            ),
          },
        };
      });
      camerasRef.current = next;
      setCameras(next);

      if (patch.items) {
        const retainedIds = new Set(patch.items.map((item) => item.id));
        existing.items
          .filter((item) => !retainedIds.has(item.id))
          .forEach((item) => {
            if (
              item.src?.startsWith('blob:') &&
              !next.some((camera) => sourceReferencesUrl(camera, item.src!))
            ) {
              URL.revokeObjectURL(item.src);
            }
            if (
              item.storageId &&
              !next.some((camera) => sourceReferencesAsset(camera, item.storageId!))
            ) {
              void deletePlaylistVideo(item.storageId).catch((err: unknown) => {
                setDeviceError(
                  err instanceof Error ? err.message : `Could not delete ${item.name} from storage.`
                );
              });
            }
          });
      }

      const channelPatch: { muted?: boolean; gain?: number } = {};
      if (typeof patch.muted === 'boolean') channelPatch.muted = patch.muted;
      if (typeof patch.volume === 'number') channelPatch.gain = patch.volume;
      if (Object.keys(channelPatch).length > 0) {
        audio.updateChannel(`cam-audio-${id}`, channelPatch);
      }
    },
    [audio]
  );

  const handleAddPlaylistVideos = useCallback(async (id: string, files: File[]) => {
    const accepted = files.filter(isSupportedVideoFile);
    const rejected = files.filter((file) => !isSupportedVideoFile(file));
    if (rejected.length) {
      setDeviceError(`Unsupported playlist file: ${rejected.map((file) => file.name).join(', ')}`);
    }
    if (!accepted.length) return;

    const additions = accepted.map((file) => ({
      id: generateId('plv'),
      name: file.name,
      src: URL.createObjectURL(file),
      storageId: '',
      file,
    }));
    const savedIds: string[] = [];
    try {
      for (const item of additions) {
        await savePlaylistVideo(item.id, item.file);
        savedIds.push(item.id);
      }
    } catch (err) {
      additions.forEach((item) => URL.revokeObjectURL(item.src));
      const cleanupErrors: string[] = [];
      for (const storageId of savedIds) {
        try {
          await deletePlaylistVideo(storageId);
        } catch (cleanupError) {
          cleanupErrors.push(
            cleanupError instanceof Error
              ? cleanupError.message
              : 'Could not clean up a partially saved playlist video.'
          );
        }
      }
      setDeviceError(
        [
          err instanceof Error ? err.message : 'Could not save playlist videos.',
          ...cleanupErrors,
        ].join(' ')
      );
      return;
    }

    const playlistItems: VideoPlaylistItem[] = additions.map(({ file: _file, ...item }) => ({
      ...item,
      storageId: item.id,
    }));
    setCameras((previous) =>
      previous.map((camera) =>
        camera.id === id && camera.kind === 'playlist' && camera.playlist
          ? {
              ...camera,
              playlist: {
                ...camera.playlist,
                items: [...camera.playlist.items, ...playlistItems],
              },
            }
          : camera
      )
    );
  }, []);

  const handlePlaylistItemEnded = useCallback((id: string) => {
    setCameras((previous) =>
      previous.map((camera) => {
        const playlist = camera.playlist;
        if (camera.id !== id || camera.kind !== 'playlist' || !playlist || !playlist.playing) {
          return camera;
        }
        const nextIndex = playlist.currentIndex + 1;
        if (nextIndex < playlist.items.length) {
          return { ...camera, playlist: { ...playlist, currentIndex: nextIndex } };
        }
        if (playlist.loop && playlist.items.length > 0) {
          return { ...camera, playlist: { ...playlist, currentIndex: 0 } };
        }
        return { ...camera, playlist: { ...playlist, playing: false } };
      })
    );
  }, []);

  const handlePlaylistItemError = useCallback(
    (id: string, itemName: string, message: string) => {
      const label = camerasRef.current.find((camera) => camera.id === id)?.label ?? 'Video Playlist';
      setDeviceError(`${label}: ${itemName}: ${message}`);
      setCameras((previous) =>
        previous.map((camera) =>
          camera.id === id && camera.kind === 'playlist' && camera.playlist
            ? { ...camera, playlist: { ...camera.playlist, playing: false } }
            : camera
        )
      );
    },
    []
  );

  const handlePlayPlaylist = useCallback(
    (id: string, target: 'preview' | 'program') => {
      const video = assetCacheRef.current.videos.get(id);
      const videoEnded = video?.ended ?? false;
      const playlist = camerasRef.current.find(
        (camera) => camera.id === id && camera.kind === 'playlist'
      )?.playlist;
      const itemName = playlist?.items[playlist.currentIndex]?.name ?? 'Playlist video';
      const source = video?.getAttribute('data-src') ?? '';
      if (video) {
        video.play().catch((error: unknown) => {
          if (video.dataset.playlistErrorSrc === source) return;
          video.dataset.playlistErrorSrc = source;
          assetCacheRef.current.onPlaylistItemError?.(
            id,
            itemName,
            getPlaylistPlaybackErrorMessage(error, video.error?.code)
          );
        });
      }
      setCameras((previous) =>
        previous.map((camera) =>
          camera.id === id && camera.kind === 'playlist' && camera.playlist
            ? {
                ...camera,
                playlist: {
                  ...camera.playlist,
                  currentIndex:
                    videoEnded && !camera.playlist.loop ? 0 : camera.playlist.currentIndex,
                  playing: true,
                },
              }
            : camera
        )
      );
      if (target === 'preview') {
        setPreviewCameraId(id);
      } else {
        handleDirectCut(id);
      }
    },
    [handleDirectCut, handlePlaylistItemError]
  );

  const getVideoElement = useCallback((cameraId: string): HTMLVideoElement | null => {
    return assetCacheRef.current.videos.get(cameraId) ?? null;
  }, []);
  assetCacheRef.current.onPlaylistItemEnded = handlePlaylistItemEnded;
  assetCacheRef.current.onPlaylistItemError = handlePlaylistItemError;

  // Sync camera/video/webcam/screen audio channels into the standalone audio mixer
  const { syncCameraAudioChannels } = audio;
  useEffect(() => {
    const sync = () => {
      const programIds = new Set<string>();
      if (splitScreen.visible) {
        const def = getSplitLayoutDef(splitScreen.layout);
        splitScreen.slots.slice(0, def.feedCount).forEach((id) => {
          if (id) programIds.add(id);
        });
      } else if (programCameraId) {
        programIds.add(programCameraId);
      }
      syncCameraAudioChannels(cameras, programIds, getVideoElement);
    };
    sync();
    const timer = window.setTimeout(sync, 500);
    return () => window.clearTimeout(timer);
  }, [cameras, programCameraId, splitScreen, activeDock, getVideoElement, syncCameraAudioChannels]);

  // Stop any live MediaStreams on unmount
  useEffect(() => {
    return () => {
      sceneRef.current.cameras.forEach((cam) => {
        cam.stream?.getTracks().forEach((t) => t.stop());
      });
    };
  }, []);

  // Lyrics / Bible / Lower third triggers (Single-click = Preview, Double-click = On Air)
  const handlePreviewSlide = useCallback((song: Song, slideIndex: number) => {
    const slide = song.slides[slideIndex];
    if (!slide) return;
    setSelectedSongId(song.id);
    setPreviewSlideIndex(slideIndex);
    setPreviewBibleOverlay((prev) => ({ ...prev, visible: false }));
    setPreviewCountdownVisible(false);
    setPreviewLyricsOverlay((prev) => ({
      ...prev,
      visible: true,
      songTitle: song.title,
      section: slide.section,
      text: slide.lines,
      layout: lyricsOverlay.layout,
      fontSize: lyricsOverlay.fontSize,
    }));
  }, [lyricsOverlay.fontSize, lyricsOverlay.layout]);

  const handleSendSlide = useCallback((song: Song, slideIndex: number) => {
    const slide = song.slides[slideIndex];
    if (!slide) return;
    setSelectedSongId(song.id);
    setActiveSlideIndex(slideIndex);
    setBibleOverlay((prev) => ({ ...prev, visible: false }));
    setCountdown((prev) => (prev.layout === 'fullscreen' ? { ...prev, visible: false } : prev));
    setLyricsOverlay((prev) => ({
      ...prev,
      visible: true,
      songTitle: song.title,
      section: slide.section,
      text: slide.lines,
    }));
    setPreviewLyricsOverlay((prev) => ({ ...prev, visible: false }));
  }, []);

  const handlePreviewVerse = useCallback(
    (verse: { reference: string; text: string; translation: string }) => {
      setPreviewLyricsOverlay((prev) => ({ ...prev, visible: false }));
      setPreviewCountdownVisible(false);
      setPreviewBibleOverlay((prev) => ({
        ...prev,
        visible: true,
        reference: verse.reference,
        text: verse.text,
        translation: verse.translation,
        layout: bibleOverlay.layout,
      }));
    },
    [bibleOverlay.layout]
  );

  const handleSendVerse = useCallback(
    (verse: { reference: string; text: string; translation: string }) => {
      setLyricsOverlay((prev) => ({ ...prev, visible: false }));
      setCountdown((prev) => (prev.layout === 'fullscreen' ? { ...prev, visible: false } : prev));
      setBibleOverlay((prev) => ({
        ...prev,
        visible: true,
        reference: verse.reference,
        text: verse.text,
        translation: verse.translation,
      }));
      setPreviewBibleOverlay((prev) => ({ ...prev, visible: false }));
    },
    []
  );

  const handleFooterTabClick = useCallback((tab: DockTab) => {
    setActiveDock((prevTab) => {
      if (prevTab === tab) {
        setIsDockOpen((open) => !open);
        return prevTab;
      }
      setIsDockOpen(true);
      return tab;
    });
  }, []);

  const handleToggleLive = useCallback(async () => {
    if (streamer.state === 'live' || streamer.state === 'connecting') {
      streamer.stopStream();
      if (streamSettings.recordWhileStreaming && recorder.status !== 'idle') {
        recorder.stopRecording();
      }
      return;
    }

    const hasReadyDestination =
      (streamSettings.youtubeEnabled && streamSettings.streamKey.trim().length >= 6) ||
      (streamSettings.tiktokEnabled && streamSettings.tiktokStreamKey.trim().length >= 6);

    if (!hasReadyDestination) {
      setIsDockOpen(false);
      setActiveView('stream');
      return;
    }

    const started = await streamer.startStream(streamSettings);
    if (started && streamSettings.recordWhileStreaming && recorder.status === 'idle') {
      recorder.startRecording();
    }
  }, [recorder, streamSettings, streamer]);

  const handleQuickRecordToggle = useCallback(() => {
    if (recorder.status === 'saving') return;
    if (recorder.status === 'idle') {
      recorder.startRecording();
    } else {
      recorder.stopRecording();
    }
  }, [recorder]);

  // Keyboard shortcuts (Space=CUT, Enter=AUTO, ArrowLeft/Right=Step lyrics)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (activeView !== 'switcher') return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleCut();
      } else if (e.code === 'Enter') {
        e.preventDefault();
        handleAuto();
      } else if (activeDock === 'lyrics' && (e.code === 'ArrowRight' || e.code === 'ArrowLeft')) {
        const song = songs.find((s) => s.id === selectedSongId);
        if (!song || song.slides.length === 0) return;
        e.preventDefault();
        const delta = e.code === 'ArrowRight' ? 1 : -1;
        const nextIdx = Math.max(0, Math.min(song.slides.length - 1, activeSlideIndex + delta));
        handleSendSlide(song, nextIdx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDock, activeSlideIndex, activeView, handleAuto, handleCut, handleSendSlide, selectedSongId, songs]);

  const previewCamera = cameras.find((c) => c.id === previewCameraId);
  const programCamera = cameras.find((c) => c.id === programCameraId);
  const previewOverlayCamera =
    isAssignedImageOverlay(previewOverlaySelectionId, cameras, overlayButtonAssignments)
      ? cameras.find(
          (camera) => camera.id === previewOverlaySelectionId && camera.kind === 'image'
        )
      : undefined;
  const selectedControlCamera = previewOverlayCamera ?? previewCamera;

  const activeOverlaySummary = useMemo(() => {
    const parts: string[] = [];
    if (splitScreen.visible) parts.push('Split Screen');
    if (activeGraphicOverlayIds.length > 0) parts.push('Graphic');
    if (countdown.visible) parts.push('Countdown');
    if (lyricsOverlay.visible) parts.push(lyricsOverlay.songTitle || 'Lyrics');
    if (bibleOverlay.visible) parts.push(bibleOverlay.reference || 'Scripture');
    if (lowerThirdOverlay.visible) parts.push('Lower Third');
    return parts.join(' + ');
  }, [
    activeGraphicOverlayIds.length,
    bibleOverlay,
    countdown.visible,
    lowerThirdOverlay.visible,
    lyricsOverlay,
    splitScreen.visible,
  ]);
  const activeOverlaySlots = overlayButtonAssignments.map((assignment, slot) => {
    if (!assignment) return Boolean(activeGraphicOverlaySlots[slot]);
    if (assignment?.kind === 'image') {
      return Boolean(activeGraphicOverlaySlots[slot]);
    }
    if (assignment?.kind === 'lower-third') {
      const preset = lowerThirdPresets.find((item) => item.id === assignment.id);
      return Boolean(
        preset &&
          lowerThirdOverlay.visible &&
          lowerThirdOverlay.title === preset.title &&
          lowerThirdOverlay.subtitle === preset.subtitle
      );
    }
    return false;
  });

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0E14] text-[#F1F5F9]">
      <TopBar
        activeView={activeView}
        onChangeView={(view) => {
          setIsDockOpen(false);
          setActiveView(view);
        }}
        streamState={streamer.state}
        liveSeconds={streamer.elapsedSeconds}
        onToggleLive={handleToggleLive}
      />

      {/* Keep Switcher canvas mounted in DOM even when viewing other tabs so active recording never interrupts */}
      <main
        className={`flex-1 max-w-[1560px] w-full mx-auto px-4 lg:px-6 pt-3 pb-[66px] space-y-3 ${
          activeView === 'switcher' ? 'block' : 'hidden'
        }`}
      >
        <MonitorStage
          stageRef={monitorStageRef}
          previewCanvasRef={previewCanvasRef}
          onPreviewPointerDown={handlePreviewOverlayPointerDown}
          onPreviewPointerMove={handlePreviewOverlayPointerMove}
          onPreviewPointerUp={handlePreviewOverlayPointerEnd}
          onPreviewPointerCancel={handlePreviewOverlayPointerEnd}
          programCanvasRef={programCanvasRef}
          portraitCanvasRef={portraitCanvasRef}
          previewCamera={previewCamera}
          programCamera={programCamera}
          splitActive={splitScreen.visible}
          splitPreviewActive={previewSplitVisible}
          isFullHdCanvas={recordingConfig.resolution === '1920x1080'}
          programWidth={getRecordingDimensions(recordingConfig.resolution, '16:9').width}
          programHeight={getRecordingDimensions(recordingConfig.resolution, '16:9').height}
          onOpenSplitScreen={() => {
            setActiveDock('split-screen');
            setIsDockOpen(true);
          }}
          transitionType={transitionType}
          onChangeTransitionType={setTransitionType}
          transitionDurationMs={transitionDurationMs}
          onChangeTransitionDuration={setTransitionDurationMs}
          isTransitioning={isTransitioning}
          isFtbActive={isFtbActive}
          onCut={handleCut}
          onAuto={handleAuto}
          onToggleFtb={() => setIsFtbActive((prev) => !prev)}
          showSafeGuides={showSafeGuides}
          onToggleSafeGuides={() => setShowSafeGuides((prev) => !prev)}
          ambientMotion={ambientMotion}
          onToggleAmbientMotion={() => setAmbientMotion((prev) => !prev)}
          portraitFitMode={portraitFitMode}
          onChangePortraitFitMode={setPortraitFitMode}
          onOpenCleanFeed={() => setShowCleanFeed(true)}
          audioEnabled={audio.isEnabled}
          audioMuted={audio.isMuted}
          audioLevelLeft={audio.levelLeft}
          audioLevelRight={audio.levelRight}
          onToggleAudioEnable={audio.enableAudio}
          onToggleAudioMute={audio.toggleMute}
          recordingMode={recordingMode}
          recordingFormat={recordingFormat}
          onChangeRecordingMode={setRecordingMode}
          recordingStatus={recorder.status}
          recordingSeconds={recorder.elapsedSeconds}
          onQuickRecordToggle={handleQuickRecordToggle}
          isLive={streamer.state === 'live'}
          liveSeconds={streamer.elapsedSeconds}
          activeOverlaySummary={activeOverlaySummary}
          overlayAssignments={overlayButtonAssignments}
          activeOverlaySlots={activeOverlaySlots}
          onToggleOverlay={handleActivateOverlay}
        />

        <CameraDeck
          cameras={cameras}
          previewCameraId={previewCameraId}
          previewOverlayCameraId={previewOverlayCamera?.id}
          programCameraId={programCameraId}
          onSelectPreview={handleSelectPreview}
          onDirectCut={handleDirectCut}
          onOpenAddInput={() => setShowAddInputModal(true)}
          onQuickAddScreenShare={handleAddScreenShare}
          onMoveCamera={handleMoveCamera}
          onReconnectCamera={handleReconnectCamera}
          onToggleLock={handleToggleCameraLock}
          onRemoveCamera={handleRemoveCamera}
          onCycleFitMode={handleCycleFitMode}
          onToggleSlideshowPlay={handleToggleSlideshowPlay}
          deviceError={deviceError}
        />

        <InputControlStrip
          camera={selectedControlCamera}
          isOnAir={!previewOverlayCamera && previewCamera?.id === programCameraId}
          isOverlayPreview={Boolean(previewOverlayCamera)}
          getVideoElement={getVideoElement}
          onDirectCut={handleDirectCut}
          onCycleFitMode={handleCycleFitMode}
          onToggleMirror={handleToggleMirror}
          onUpdateVideoConfig={handleUpdateVideoConfig}
          onUpdatePlaylistConfig={handleUpdatePlaylistConfig}
          onPlayPlaylist={handlePlayPlaylist}
          onAddPlaylistVideos={handleAddPlaylistVideos}
          onToggleSlideshowPlay={handleToggleSlideshowPlay}
          onRenameCamera={handleRenameCamera}
          onUpdateCameraGroup={handleUpdateCameraGroup}
          onDuplicateCamera={handleDuplicateCamera}
          onToggleCameraLock={handleToggleCameraLock}
          onStepSlideshow={handleStepSlideshow}
          onJumpSlideshow={handleJumpSlideshow}
          onReorderSlideshow={handleReorderSlideshow}
          onUpdateSlideshowConfig={handleUpdateSlideshowConfig}
          onUpdateColorGrade={handleUpdateColorGrade}
          onUploadColorLut={handleUploadColorLut}
          onClearColorLut={handleClearColorLut}
          onRemoveCamera={handleRemoveCamera}
          overlayAssignments={overlayButtonAssignments}
          activeGraphicOverlayIds={activeGraphicOverlayIds}
          onToggleImageOverlay={handleToggleImageOverlay}
          onUpdateImageOverlayTransform={handleUpdateImageOverlayTransform}
        />

        <SourceManagerPanel
          sources={mediaEngine.sources}
          catalog={mediaEngine.catalog}
          devices={mediaEngine.devices}
          onRefreshDevices={mediaEngine.refreshDevices}
          onCreateSource={mediaEngine.createSource}
          onUpdateSource={mediaEngine.updateSource}
          onDeleteSource={mediaEngine.deleteSource}
          onDuplicateSource={mediaEngine.duplicateSource}
          onReorderSources={mediaEngine.reorderSources}
          onConnectSource={mediaEngine.connectSource}
          onDisconnectSource={mediaEngine.disconnectSource}
          onReconnectSource={mediaEngine.reconnectSource}
        />
      </main>

      {/* Stuck-to-bottom Pull-up Footer Menu Drawer */}
      <BottomDockDrawer
        activeDock={activeDock}
        isOpen={isDockOpen}
        maxPanelHeight={dockMaxHeight}
        onSelectTab={handleFooterTabClick}
        onToggleOpen={() => setIsDockOpen((open) => !open)}
        onDismiss={() => setIsDockOpen(false)}
        onExpandFullView={
          activeDock === 'graphics' || activeDock === 'stream' || activeDock === 'output'
            ? () => {
                setIsDockOpen(false);
                setActiveView(activeDock);
              }
            : undefined
        }
        activeStates={{
          lyrics: { air: lyricsOverlay.visible, pvw: previewLyricsOverlay.visible },
          bible: { air: bibleOverlay.visible, pvw: previewBibleOverlay.visible },
          lowerThirds: { air: lowerThirdOverlay.visible, pvw: previewLowerThirdOverlay.visible },
          splitScreen: { air: splitScreen.visible, pvw: previewSplitVisible },
          countdown: { air: countdown.visible, pvw: previewCountdownVisible },
          audio: {
            air: false,
            pvw:
              !audio.isMuted &&
              audio.channels.some((c) => !c.muted && c.playInProgram),
          },
          recording: { air: recorder.status !== 'idle', pvw: false },
          graphics: { air: false, pvw: false },
          stream: {
            air: streamer.state === 'live',
            pvw: streamer.state === 'connecting',
          },
          output: {
            air: pgmOutputEngine.isLive,
            pvw: pgmOutputEngine.isActive && !pgmOutputEngine.isLive,
          },
        }}
      >
        {activeDock === 'lyrics' && (
          <LyricsDock
            songs={songs}
            selectedSongId={selectedSongId}
            activeSlideIndex={activeSlideIndex}
            previewSlideIndex={previewSlideIndex}
            lyricsOverlay={lyricsOverlay}
            previewLyricsOverlay={previewLyricsOverlay}
            onSelectSong={(id) => {
              setSelectedSongId(id);
              setActiveSlideIndex(0);
              setPreviewSlideIndex(null);
            }}
            onPreviewSlide={handlePreviewSlide}
            onSendSlide={handleSendSlide}
            onTogglePreview={() => {
              if (previewLyricsOverlay.visible) {
                setPreviewLyricsOverlay((prev) => ({ ...prev, visible: false }));
                return;
              }
              if (previewLyricsOverlay.text.trim()) {
                setPreviewBibleOverlay((prev) => ({ ...prev, visible: false }));
                setPreviewCountdownVisible(false);
                setPreviewLyricsOverlay((prev) => ({ ...prev, visible: true }));
                return;
              }
              if (lyricsOverlay.text.trim()) {
                setPreviewBibleOverlay((prev) => ({ ...prev, visible: false }));
                setPreviewCountdownVisible(false);
                setPreviewLyricsOverlay({ ...lyricsOverlay, visible: true });
                return;
              }
              const song = songs.find((s) => s.id === selectedSongId) ?? songs[0];
              if (song?.slides.length) {
                const idx = Math.min(activeSlideIndex, song.slides.length - 1);
                handlePreviewSlide(song, idx);
              }
            }}
            onToggleVisible={() => {
              if (lyricsOverlay.visible) {
                setLyricsOverlay((prev) => ({ ...prev, visible: false }));
                return;
              }
              if (previewLyricsOverlay.visible && previewLyricsOverlay.text.trim()) {
                setBibleOverlay((prev) => ({ ...prev, visible: false }));
                setCountdown((prev) => (prev.layout === 'fullscreen' ? { ...prev, visible: false } : prev));
                setLyricsOverlay({ ...previewLyricsOverlay, visible: true });
                if (previewSlideIndex !== null) setActiveSlideIndex(previewSlideIndex);
                setPreviewLyricsOverlay((prev) => ({ ...prev, visible: false }));
                return;
              }
              if (lyricsOverlay.text.trim()) {
                setBibleOverlay((prev) => ({ ...prev, visible: false }));
                setCountdown((prev) => (prev.layout === 'fullscreen' ? { ...prev, visible: false } : prev));
                setLyricsOverlay((prev) => ({ ...prev, visible: true }));
                return;
              }
              const song = songs.find((s) => s.id === selectedSongId) ?? songs[0];
              if (song?.slides.length) {
                const idx = Math.min(activeSlideIndex, song.slides.length - 1);
                handleSendSlide(song, idx);
              }
            }}
            onClearLyrics={() => {
              setLyricsOverlay((prev) => ({ ...prev, visible: false }));
              setPreviewLyricsOverlay((prev) => ({ ...prev, visible: false }));
            }}
            onChangeLayout={(layout) => {
              setLyricsOverlay((prev) => ({ ...prev, layout }));
              setPreviewLyricsOverlay((prev) => ({ ...prev, layout }));
            }}
            onChangeFontSize={(fontSize) => {
              setLyricsOverlay((prev) => ({ ...prev, fontSize }));
              setPreviewLyricsOverlay((prev) => ({ ...prev, fontSize }));
            }}
            onOpenManageSongs={() => {
              setActiveDock('graphics');
              setIsDockOpen(true);
            }}
            onImportSongs={(imported) => {
              setSongs((prev) => [...imported, ...prev]);
              if (imported[0]) {
                setSelectedSongId(imported[0].id);
                setActiveSlideIndex(0);
                setPreviewSlideIndex(null);
              }
            }}
          />
        )}

          {activeDock === 'bible' && (
            <BibleDock
              verses={verses}
              bookmarks={bibleBookmarks}
              bibleOverlay={bibleOverlay}
              previewBibleOverlay={previewBibleOverlay}
              onPreviewVerse={handlePreviewVerse}
              onSendVerse={handleSendVerse}
              onClearBible={() =>
                setBibleOverlay((prev) => ({ ...prev, visible: false }))
              }
              onClearPreviewBible={() =>
                setPreviewBibleOverlay((prev) => ({ ...prev, visible: false }))
              }
              onToggleBookmark={(item) => {
                setBibleBookmarks((prev) => {
                  const keyRef = item.reference.trim().toLowerCase();
                  const keyTr = item.translation.trim().toLowerCase();
                  const exists = prev.some(
                    (b) =>
                      b.reference.trim().toLowerCase() === keyRef &&
                      b.translation.trim().toLowerCase() === keyTr
                  );
                  if (exists) {
                    return prev.filter(
                      (b) =>
                        !(
                          b.reference.trim().toLowerCase() === keyRef &&
                          b.translation.trim().toLowerCase() === keyTr
                        )
                    );
                  }
                  return [
                    {
                      ...item,
                      id: generateId('bm'),
                      savedAt: new Date().toISOString(),
                    },
                    ...prev,
                  ];
                });
              }}
              onRemoveBookmark={(id) =>
                setBibleBookmarks((prev) => prev.filter((b) => b.id !== id))
              }
              onTogglePreview={() => {
                if (previewBibleOverlay.visible) {
                  setPreviewBibleOverlay((prev) => ({ ...prev, visible: false }));
                  return;
                }
                const source = previewBibleOverlay.text.trim()
                  ? previewBibleOverlay
                  : bibleOverlay.text.trim()
                  ? bibleOverlay
                  : null;
                if (source) {
                  handlePreviewVerse({
                    reference: source.reference,
                    text: source.text,
                    translation: source.translation,
                  });
                }
              }}
              onToggleVisible={() => {
                if (bibleOverlay.visible) {
                  setBibleOverlay((prev) => ({ ...prev, visible: false }));
                  return;
                }
                const source = previewBibleOverlay.visible && previewBibleOverlay.text.trim()
                  ? previewBibleOverlay
                  : bibleOverlay.text.trim()
                  ? bibleOverlay
                  : previewBibleOverlay.text.trim()
                  ? previewBibleOverlay
                  : null;
                if (source) {
                  handleSendVerse({
                    reference: source.reference,
                    text: source.text,
                    translation: source.translation,
                  });
                }
              }}
              onChangeLayout={(layout) => {
                setBibleOverlay((prev) => ({ ...prev, layout }));
                setPreviewBibleOverlay((prev) => ({ ...prev, layout }));
              }}
              onAddRecentVerse={(verse) =>
                setVerses((prev) =>
                  prev.some((v) => v.reference === verse.reference)
                    ? prev
                    : [verse, ...prev]
                )
              }
            />
          )}

          {activeDock === 'lower-thirds' && (
            <LowerThirdDock
              presets={lowerThirdPresets}
              activeOverlay={lowerThirdOverlay}
              previewOverlay={previewLowerThirdOverlay}
              overlayAssignments={overlayButtonAssignments}
              onAssignSlot={(slot, preset) => {
                const current = overlayButtonAssignments[slot];
                handleAssignOverlay(
                  slot,
                  current?.kind === 'lower-third' && current.id === preset.id
                    ? null
                    : { kind: 'lower-third', id: preset.id }
                );
              }}
              onUpdateDraft={(patch) => {
                setLowerThirdOverlay((prev) => ({ ...prev, ...patch }));
                setPreviewLowerThirdOverlay((prev) => ({ ...prev, ...patch }));
              }}
              onPreviewPreset={(preset) => {
                const next = {
                  title: preset.title,
                  subtitle: preset.subtitle,
                  style: preset.style,
                  position: preset.position,
                };
                setLowerThirdOverlay((prev) => ({ ...prev, ...next }));
                setPreviewLowerThirdOverlay({ visible: true, ...next });
              }}
              onSendPreset={(preset) => {
                const next = {
                  title: preset.title,
                  subtitle: preset.subtitle,
                  style: preset.style,
                  position: preset.position,
                };
                setLowerThirdOverlay({ visible: true, ...next });
                setPreviewLowerThirdOverlay((prev) => ({ ...prev, visible: false }));
              }}
              onTogglePreview={() =>
                setPreviewLowerThirdOverlay((prev) => ({
                  ...prev,
                  title: lowerThirdOverlay.title,
                  subtitle: lowerThirdOverlay.subtitle,
                  style: lowerThirdOverlay.style,
                  position: lowerThirdOverlay.position,
                  visible: !prev.visible,
                }))
              }
              onToggleVisible={() =>
                setLowerThirdOverlay((prev) => ({ ...prev, visible: !prev.visible }))
              }
              onSaveAsPreset={() => {
                if (!lowerThirdOverlay.title.trim()) return;
                setLowerThirdPresets((prev) => [
                  {
                    id: generateId('lt'),
                    name: lowerThirdOverlay.title.trim().slice(0, 22),
                    title: lowerThirdOverlay.title.trim(),
                    subtitle: lowerThirdOverlay.subtitle.trim(),
                    style: lowerThirdOverlay.style,
                    position: lowerThirdOverlay.position,
                  },
                  ...prev,
                ]);
              }}
            />
          )}

          {activeDock === 'split-screen' && (
            <SplitScreenDock
              cameras={cameras}
              splitScreen={splitScreen}
              previewVisible={previewSplitVisible}
              onUpdate={(patch) => setSplitScreen((prev) => ({ ...prev, ...patch }))}
              onSetSlot={(slotIndex, cameraId) =>
                setSplitScreen((prev) => {
                  const next = [...prev.slots];
                  next[slotIndex] = cameraId;
                  return { ...prev, slots: next };
                })
              }
              onSwapSlots={(a, b) =>
                setSplitScreen((prev) => {
                  const next = [...prev.slots];
                  const tmp = next[a] ?? '';
                  next[a] = next[b] ?? '';
                  next[b] = tmp;
                  return { ...prev, slots: next };
                })
              }
              onTogglePreview={() => setPreviewSplitVisible((prev) => !prev)}
              onToggleVisible={() => {
                setSplitScreen((prev) => ({ ...prev, visible: !prev.visible }));
                if (!splitScreen.visible) setPreviewSplitVisible(false);
              }}
            />
          )}

          {activeDock === 'countdown' && (
            <CountdownDock
              countdown={countdown}
              previewVisible={previewCountdownVisible}
              cameras={cameras}
              onUpdateCountdown={(patch) =>
                setCountdown((prev) => ({ ...prev, ...patch }))
              }
              onTogglePreview={() => setPreviewCountdownVisible((prev) => !prev)}
              onSetDuration={(secs) =>
                setCountdown((prev) => ({
                  ...prev,
                  initialSeconds: Math.max(10, secs),
                  remainingSeconds: Math.max(10, secs),
                  running: false,
                }))
              }
              onToggleRun={() =>
                setCountdown((prev) => ({
                  ...prev,
                  running: !prev.running,
                }))
              }
              onReset={() =>
                setCountdown((prev) => ({
                  ...prev,
                  running: false,
                  remainingSeconds: prev.initialSeconds,
                }))
              }
            />
          )}

          {activeDock === 'audio' && (
            <AudioMixerDock
              channels={audio.channels}
              buses={audio.buses}
              masterMuted={audio.isMuted}
              masterGain={audio.gain}
              masterMonitor={audio.masterMonitor}
              masterLevelLeft={audio.levelLeft}
              masterLevelRight={audio.levelRight}
              meterDecayDbPerSec={audio.meterDecayDbPerSec}
              sampleRate={audio.sampleRate}
              latencyMs={audio.latencyMs}
              feedbackWarnings={audio.feedbackWarnings}
              audioError={audio.error}
              availableDevices={audio.availableDevices}
              onRefreshDevices={audio.refreshDevices}
              onAddMicInput={audio.addMicInput}
              onRemoveChannel={audio.removeChannel}
              onRenameChannel={audio.renameChannel}
              onUpdateChannel={audio.updateChannel}
              onUpdateChannelDsp={audio.updateChannelDsp}
              onEnhanceVoice={audio.enhanceVoice}
              onUpdateBus={audio.updateBus}
              onChangeMeterDecay={audio.setMeterDecayDbPerSec}
              onToggleMasterMute={audio.toggleMute}
              onChangeMasterGain={audio.setGain}
              onToggleMasterMonitor={audio.toggleMasterMonitor}
            />
          )}

          {activeDock === 'recording' && (
            <RecordingDock
              recordingMode={recordingMode}
              onChangeRecordingMode={setRecordingMode}
              recordingFormat={recordingFormat}
              onChangeRecordingFormat={setRecordingFormat}
              recordingResolution={recordingConfig.resolution}
              onChangeRecordingResolution={(resolution) => {
                setStreamSettings((previous) => ({ ...previous, recordResolution: resolution }));
                setRecordingConfig((previous) => ({ ...previous, resolution }));
              }}
              recordingConfig={recordingConfig}
              onChangeRecordingConfig={(config) => {
                setRecordingConfig(config);
                setRecordingFormat(config.format);
                setStreamSettings((previous) => ({
                  ...previous,
                  recordResolution: config.resolution,
                }));
              }}
              encoderStatus={encoderStatus}
              onRestoreOBSReference={() => {
                setRecordingConfig({ ...OBS_REFERENCE_RECORDING_CONFIG });
                setRecordingFormat(OBS_REFERENCE_RECORDING_CONFIG.format);
                setStreamSettings((previous) => ({
                  ...previous,
                  recordResolution: OBS_REFERENCE_RECORDING_CONFIG.resolution,
                }));
              }}
              recordingDestination={recordingDestination}
              onChangeRecordingDestination={(dest) => {
                setFolderError(null);
                setRecordingDestination(dest);
              }}
              recordingFilePrefix={recordingFilePrefix}
              onChangeRecordingFilePrefix={setRecordingFilePrefix}
              folderName={recordingFolderName}
              folderError={folderError}
              onPickFolder={handlePickRecordingFolder}
              serverSubfolder={recordingServerSubfolder}
              onChangeServerSubfolder={setRecordingServerSubfolder}
              recordingStatus={recorder.status}
              recordingSeconds={recorder.elapsedSeconds}
              recordedBytes={recorder.recordedBytes}
              landscapeBytes={recorder.landscapeBytes}
              portraitBytes={recorder.portraitBytes}
              recordingError={recorder.error}
              lastErrorInfo={recorder.lastErrorInfo}
              encoderNotice={recorder.encoderNotice}
              liveMetrics={recorder.liveMetrics}
              lastSavedMessage={recorder.lastSavedMessage}
              onStartRecording={recorder.startRecording}
              onPauseRecording={recorder.pauseRecording}
              onResumeRecording={recorder.resumeRecording}
              onStopRecording={recorder.stopRecording}
              recordingsCount={recordings.length}
              onViewRecordings={() => {
                setIsDockOpen(false);
                setActiveView('recordings');
              }}
            />
          )}

          {activeDock === 'graphics' && (
            <GraphicsMediaView
              compact
              songs={songs}
              onAddSong={(song) => {
                setSongs((prev) => [song, ...prev]);
                setSelectedSongId(song.id);
                setActiveSlideIndex(0);
              }}
              onUpdateSong={(updated) =>
                setSongs((prev) =>
                  prev.map((s) => (s.id === updated.id ? updated : s))
                )
              }
              onDeleteSong={(id) =>
                setSongs((prev) => prev.filter((s) => s.id !== id))
              }
              lowerThirdPresets={lowerThirdPresets}
              onAddLowerThird={(preset) =>
                setLowerThirdPresets((prev) => [preset, ...prev])
              }
              onDeleteLowerThird={(id) =>
                handleRemoveLowerThirdPreset(id)
              }
              onSendSongToSwitcher={(songId) => {
                setSelectedSongId(songId);
                setActiveSlideIndex(0);
                setActiveDock('lyrics');
                setActiveView('switcher');
                setIsDockOpen(true);
              }}
              backdropOptions={BACKDROP_OPTIONS}
              activeBackdropSrc={backdropSrc}
              onSelectBackdrop={setBackdropSrc}
            />
          )}

          {activeDock === 'stream' && (
            <StreamSetupView
              compact
              settings={streamSettings}
              onUpdateSettings={(patch) =>
                setStreamSettings((prev) => ({ ...prev, ...patch }))
              }
              streamer={streamer}
              onToggleLive={handleToggleLive}
              audioEnabled={audio.isEnabled}
              activeCamerasCount={cameras.length}
              lastScan={lastHardwareScan}
              onSaveScan={setLastHardwareScan}
            />
          )}

          {activeDock === 'output' && (
            <PgmOutputView
              settings={pgmOutputSettings}
              onUpdateSettings={(patch) =>
                setPgmOutputSettings((prev) => ({ ...prev, ...patch }))
              }
              engine={pgmOutputEngine}
              audioEnabled={audio.isEnabled}
            />
          )}
      </BottomDockDrawer>

      {activeView === 'graphics' && (
        <main className="flex-1 pb-[66px]">
          <GraphicsMediaView
            songs={songs}
            onAddSong={(song) => {
              setSongs((prev) => [song, ...prev]);
              setSelectedSongId(song.id);
              setActiveSlideIndex(0);
            }}
            onUpdateSong={(updated) =>
              setSongs((prev) =>
                prev.map((s) => (s.id === updated.id ? updated : s))
              )
            }
            onDeleteSong={(id) =>
              setSongs((prev) => prev.filter((s) => s.id !== id))
            }
            lowerThirdPresets={lowerThirdPresets}
            onAddLowerThird={(preset) =>
              setLowerThirdPresets((prev) => [preset, ...prev])
            }
            onDeleteLowerThird={(id) =>
              handleRemoveLowerThirdPreset(id)
            }
            onSendSongToSwitcher={(songId) => {
              setSelectedSongId(songId);
              setActiveSlideIndex(0);
              setActiveDock('lyrics');
              setActiveView('switcher');
            }}
            backdropOptions={BACKDROP_OPTIONS}
            activeBackdropSrc={backdropSrc}
            onSelectBackdrop={setBackdropSrc}
          />
        </main>
      )}

      {activeView === 'recordings' && (
        <main className="flex-1 pb-[66px]">
          <RecordingsView
            recordings={recordings}
            onRenameRecording={(id, title, speaker) =>
              setRecordings((prev) =>
                prev.map((r) => (r.id === id ? { ...r, title, speaker } : r))
              )
            }
            onDeleteRecording={(id) => {
              const target = recordings.find((recording) => recording.id === id);
              if (target?.blobUrl) URL.revokeObjectURL(target.blobUrl);
              if (target?.archiveStorageId) {
                void deleteInputAsset(target.archiveStorageId).catch((error: unknown) => {
                  console.error('Could not remove the archived recording data.', error);
                });
              }
              setRecordings((previous) => previous.filter((recording) => recording.id !== id));
            }}
            onStartRecordingFromArchive={() => {
              setActiveView('switcher');
              setActiveDock('recording');
              setIsDockOpen(true);
            }}
            recordingStatus={recorder.status}
          />
        </main>
      )}

      {activeView === 'stream' && (
        <main className="flex-1 pb-[66px]">
          <StreamSetupView
            settings={streamSettings}
            onUpdateSettings={(patch) =>
              setStreamSettings((prev) => ({ ...prev, ...patch }))
            }
            streamer={streamer}
            onToggleLive={handleToggleLive}
            audioEnabled={audio.isEnabled}
            activeCamerasCount={cameras.length}
            lastScan={lastHardwareScan}
            onSaveScan={setLastHardwareScan}
          />
        </main>
      )}

      {activeView === 'output' && (
        <main className="flex-1 pb-[66px]">
          <PgmOutputView
            settings={pgmOutputSettings}
            onUpdateSettings={(patch) =>
              setPgmOutputSettings((prev) => ({ ...prev, ...patch }))
            }
            engine={pgmOutputEngine}
            audioEnabled={audio.isEnabled}
          />
        </main>
      )}

      {showAddInputModal && (
        <AddInputModal
          onClose={() => setShowAddInputModal(false)}
          onAddCamera={(cam) => {
            const deviceId = cam.deviceId;
            const knownCameraId = deviceId
              ? videoCameraIdsRef.current.get(deviceId)
              : undefined;
            if (knownCameraId) {
              const existingCamera = camerasRef.current.find(
                (camera) => camera.id === knownCameraId
              );
              if (existingCamera) {
                const existingStreamIsLive = existingCamera.stream
                  ?.getVideoTracks()
                  .some((track) => track.readyState === 'live');
                if (existingStreamIsLive) {
                  if (cam.stream && cam.stream !== existingCamera.stream) {
                    cam.stream.getTracks().forEach((track) => track.stop());
                  }
                  setCameras((prev) =>
                    prev.map((camera) =>
                      camera.id === knownCameraId ? { ...camera } : camera
                    )
                  );
                  setPreviewCameraId(knownCameraId);
                  return;
                }
              }
              if (existingCamera && cam.stream) {
                const reopenedCamera = { ...existingCamera, ...cam, id: knownCameraId };
                camerasRef.current = camerasRef.current.map((camera) =>
                  camera.id === knownCameraId ? reopenedCamera : camera
                );
                setCameras((prev) =>
                  prev.map((camera) =>
                    camera.id === knownCameraId ? reopenedCamera : camera
                  )
                );
                watchCameraStream(knownCameraId, cam.stream);
                if (deviceId) scannedVideoDeviceIdsRef.current.add(deviceId);
                setPreviewCameraId(knownCameraId);
                return;
              }
              if (existingCamera) {
                setPreviewCameraId(knownCameraId);
                return;
              }
            }
            if (cam.deviceId) {
              videoCameraIdsRef.current.set(cam.deviceId, cam.id);
              scannedVideoDeviceIdsRef.current.add(cam.deviceId);
            }
            if (cam.kind === 'webcam' && cam.stream) {
              watchCameraStream(cam.id, cam.stream);
            }
            camerasRef.current = [...camerasRef.current, cam];
            setCameras((prev) => [...prev, cam]);
            setPreviewCameraId(cam.id);
          }}
          cameras={cameras}
          audioDevices={audio.availableDevices}
          onRefreshAudioDevices={audio.refreshDevices}
          onAddMicInput={audio.addMicInput}
          existingCount={cameras.length}
          builtInImages={[
            { name: 'Wide Sanctuary', src: '/src/assets/images/cam_wide_sanctuary_1798143875220.jpg' },
            { name: 'Pulpit Close-Up', src: '/src/assets/images/cam_pulpit_pastor_1798143875134.jpg' },
            { name: 'Worship Band', src: '/src/assets/images/cam_worship_band_1798143876942.jpg' },
            { name: 'Altar & Keys', src: '/src/assets/images/cam_altar_keys_1798143878189.jpg' },
          ]}
        />
      )}

      {showCleanFeed && (
        <CleanFeedModal
          sourceCanvasRef={programCanvasRef}
          onClose={() => setShowCleanFeed(false)}
        />
      )}
    </div>
  );
}
