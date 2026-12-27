import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Film,
  Image,
  Images,
  ListVideo,
  Mic,
  MonitorUp,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CameraSource,
  FitMode,
  SlideshowSlide,
  VideoPlaylistItem,
} from '../types/broadcast';
import { AudioInputDeviceOption } from '../hooks/useAudioAnalyser';
import { openCameraCapture } from '../utils/cameraCapture';
import { describeCameraDeviceError } from '../utils/cameraDeviceErrors';
import { generateId } from '../utils/formatters';
import {
  deleteInputAsset,
  deletePlaylistVideo,
  saveInputAsset,
  savePlaylistVideo,
} from '../utils/playlistStorage';
import { isSupportedVideoFile, normalizeVideoForBrowser } from '../utils/videoFiles';

type InputCategory = 'video' | 'audio' | 'graphics' | 'advanced';
type InputType =
  | 'camera'
  | 'display'
  | 'video'
  | 'playlist'
  | 'microphone'
  | 'image'
  | 'slideshow';

interface PlaylistDraftItem extends VideoPlaylistItem {
  src: string;
  file: File;
}

interface DisplayCaptureSource {
  id: string;
  name: string;
}

interface AddInputModalProps {
  onClose: () => void;
  onAddCamera: (camera: CameraSource) => void;
  cameras: CameraSource[];
  audioDevices: AudioInputDeviceOption[];
  onRefreshAudioDevices: () => Promise<void>;
  onAddMicInput: (
    deviceId?: string,
    label?: string,
    signal?: AbortSignal
  ) => Promise<void>;
  existingCount: number;
  builtInImages: Array<{ name: string; src: string }>;
}

const INPUT_TYPES: Record<
  InputCategory,
  Array<{ id: InputType; label: string; description: string; icon: typeof Camera }>
> = {
  video: [
    { id: 'camera', label: 'Camera / Capture Device', description: 'Webcams and supported capture devices', icon: Camera },
    { id: 'display', label: 'Display Capture', description: 'Screen, application window, or tab', icon: MonitorUp },
    { id: 'video', label: 'Video File', description: 'Play a local video file', icon: Film },
    { id: 'playlist', label: 'Video Playlist', description: 'Queue and arrange multiple videos', icon: ListVideo },
  ],
  audio: [
    { id: 'microphone', label: 'Microphone / Audio Device', description: 'Windows recording devices', icon: Mic },
  ],
  graphics: [
    { id: 'image', label: 'Image', description: 'Add a still image', icon: Image },
    { id: 'slideshow', label: 'Image Sequence', description: 'Create a timed image slideshow', icon: Images },
  ],
  advanced: [],
};

const TYPE_DEFAULT_LABELS: Record<InputType, string> = {
  camera: 'Camera Input',
  display: 'Screen Share',
  video: 'Service Video',
  playlist: 'Video Playlist',
  microphone: 'Audio Input',
  image: 'Image',
  slideshow: 'Announcement Slides',
};

export function AddInputModal({
  onClose,
  onAddCamera,
  cameras,
  audioDevices,
  onRefreshAudioDevices,
  onAddMicInput,
  existingCount,
  builtInImages,
}: AddInputModalProps) {
  const [category, setCategory] = useState<InputCategory>('graphics');
  const [selectedType, setSelectedType] = useState<InputType | null>('slideshow');
  const [label, setLabel] = useState('Announcement Slides');
  const [fitMode, setFitMode] = useState<FitMode>('cover');
  const [error, setError] = useState<string | null>(null);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState('');
  const [loadingVideoDevices, setLoadingVideoDevices] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraStreamDeviceId, setCameraStreamDeviceId] = useState('');
  const [cameraBusy, setCameraBusy] = useState(false);
  const [audioDeviceId, setAudioDeviceId] = useState('');
  const [audioBusy, setAudioBusy] = useState(false);
  const [displaySources, setDisplaySources] = useState<DisplayCaptureSource[]>([]);
  const [selectedDisplaySourceId, setSelectedDisplaySourceId] = useState('');
  const [loadingDisplaySources, setLoadingDisplaySources] = useState(false);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const ownsCameraStreamRef = useRef(false);
  const cameraStreamTransferredRef = useRef(false);
  const cameraPreviewRef = useRef<HTMLVideoElement | null>(null);
  const isMountedRef = useRef(true);
  const micAbortControllerRef = useRef<AbortController | null>(null);

  // Slideshow state
  const [slides, setSlides] = useState<SlideshowSlide[]>(() =>
    builtInImages.slice(0, 3).map((img, i) => ({
      id: generateId(`sl-${i}`),
      src: img.src,
      name: img.name,
    }))
  );
  const [slideDuration, setSlideDuration] = useState(6);
  const [transitionSecs, setTransitionSecs] = useState(1.0);
  const [zoomEnabled, setZoomEnabled] = useState(true);
  const [zoomIntensity, setZoomIntensity] = useState(0.12);

  // Video state
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoName, setVideoName] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoLoop, setVideoLoop] = useState(true);
  const [videoMuted, setVideoMuted] = useState(false);
  const [normalizingVideo, setNormalizingVideo] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageName, setImageName] = useState('');
  const [playlistItems, setPlaylistItems] = useState<PlaylistDraftItem[]>([]);
  const draggedPlaylistIndexRef = useRef<number | null>(null);
  const [playlistLoop, setPlaylistLoop] = useState(true);
  const [playlistMuted, setPlaylistMuted] = useState(false);
  const playlistUrlsRef = useRef(new Set<string>());
  const playlistTransferredRef = useRef(false);
  const slideUrlsRef = useRef(new Set<string>());
  const slideFilesRef = useRef(new Map<string, File>());
  const slidesTransferredRef = useRef(false);
  const imageUrlRef = useRef<string | null>(null);
  const imageTransferredRef = useRef(false);
  const videoUrlRef = useRef<string | null>(null);
  const videoTransferredRef = useRef(false);

  useEffect(() => {
    const video = cameraPreviewRef.current;
    if (!video) return;
    video.srcObject = cameraStream;
    if (cameraStream) void video.play().catch(() => {});
    return () => {
      video.srcObject = null;
    };
  }, [cameraStream]);

  useEffect(() => {
    const desktop = window.bryneticDesktop;
    if (selectedType !== 'display' || !desktop?.isDesktop) return;
    let active = true;
    setLoadingDisplaySources(true);
    desktop.getDisplayCaptureSources().then((sources) => {
      if (!active) return;
      setDisplaySources(sources);
      setSelectedDisplaySourceId((current) =>
        sources.some((source) => source.id === current) ? current : sources[0]?.id ?? ''
      );
    }).catch((loadError: unknown) => {
      if (active) {
        setError(
          loadError instanceof Error ? loadError.message : 'Could not list windows and displays.'
        );
      }
    }).finally(() => {
      if (active) setLoadingDisplaySources(false);
    });
    return () => {
      active = false;
    };
  }, [selectedType]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      micAbortControllerRef.current?.abort();
      const stream = cameraStreamRef.current;
      if (stream && ownsCameraStreamRef.current && !cameraStreamTransferredRef.current) {
        stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const releaseCameraPreview = () => {
    const stream = cameraStreamRef.current;
    if (stream && ownsCameraStreamRef.current && !cameraStreamTransferredRef.current) {
      stream.getTracks().forEach((track) => track.stop());
    }
    cameraStreamRef.current = null;
    ownsCameraStreamRef.current = false;
    setCameraStream(null);
    setCameraStreamDeviceId('');
  };

  const scanVideoDevices = useCallback(async (requestPermission = false) => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setError('Video device discovery is not available in this browser.');
      return;
    }
    setLoadingVideoDevices(true);
    setError(null);
    try {
      let inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
        (device) => device.kind === 'videoinput' && Boolean(device.deviceId)
      );
      let permissionError: unknown = null;
      if (requestPermission && (inputs.length === 0 || inputs.every((device) => !device.label))) {
        try {
          const temporaryStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
          temporaryStream.getTracks().forEach((track) => track.stop());
        } catch (err) {
          permissionError = err;
        }
        inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
          (device) => device.kind === 'videoinput' && Boolean(device.deviceId)
        );
      }
      if (!isMountedRef.current) return;
      setVideoDevices(inputs);
      if (!inputs.some((device) => device.deviceId === selectedVideoDeviceId)) {
        setSelectedVideoDeviceId(inputs[0]?.deviceId ?? '');
      }
      if (inputs.length === 0) {
        setError(
          permissionError
            ? `No video device is accessible: ${describeCameraDeviceError(permissionError)}`
            : 'No video capture devices are available. Connect a device and allow camera access, then refresh.'
        );
      } else if (permissionError) {
        setError(`Devices are listed but permission was not granted: ${describeCameraDeviceError(permissionError)}`);
      }
    } catch (err) {
      if (isMountedRef.current) setError(describeCameraDeviceError(err));
    } finally {
      if (isMountedRef.current) setLoadingVideoDevices(false);
    }
  }, [selectedVideoDeviceId]);

  useEffect(() => {
    if (selectedType !== 'camera') return;
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const onDeviceChange = () => void scanVideoDevices();
    mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => mediaDevices.removeEventListener('devicechange', onDeviceChange);
  }, [scanVideoDevices, selectedType]);

  const handleSelectCategory = (next: InputCategory) => {
    setCategory(next);
    setError(null);
    const firstType = INPUT_TYPES[next][0]?.id;
    if (firstType) {
      setSelectedType(firstType);
      setLabel(TYPE_DEFAULT_LABELS[firstType]);
      if (firstType === 'camera') void scanVideoDevices(true);
      if (firstType === 'microphone') void onRefreshAudioDevices();
    } else {
      setSelectedType(null);
      setLabel('');
    }
  };

  const handleSelectType = (next: InputType) => {
    setSelectedType(next);
    setLabel(TYPE_DEFAULT_LABELS[next]);
    setError(null);
    if (next === 'camera') void scanVideoDevices(true);
    if (next === 'microphone') void onRefreshAudioDevices();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(
    () => () => {
      if (!playlistTransferredRef.current) {
        playlistUrlsRef.current.forEach((src) => URL.revokeObjectURL(src));
      }
      if (!slidesTransferredRef.current) {
        slideUrlsRef.current.forEach((src) => URL.revokeObjectURL(src));
      }
      if (imageUrlRef.current && !imageTransferredRef.current) {
        URL.revokeObjectURL(imageUrlRef.current);
      }
      if (videoUrlRef.current && !videoTransferredRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
      }
    },
    []
  );

  const handleUploadSlides = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: SlideshowSlide[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f.type.startsWith('image/')) continue;
      const id = generateId('sl');
      const src = URL.createObjectURL(f);
      slideUrlsRef.current.add(src);
      slideFilesRef.current.set(id, f);
      added.push({
        id,
        src,
        name: f.name,
      });
    }
    if (added.length > 0) {
      setSlides((prev) => [...prev, ...added]);
    }
  };

  const handleUploadVideo = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!isSupportedVideoFile(file)) {
      setError('Please pick a supported video container (MP4, MOV, MKV, AVI, TS, WMV, M2TS, MXF, HEVC, and more).');
      return;
    }
    setError(null);
    setNormalizingVideo(true);
    try {
      const normalized = await normalizeVideoForBrowser(file);
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      const url = URL.createObjectURL(normalized);
      videoUrlRef.current = url;
      setVideoUrl(url);
      setVideoName(normalized.name);
      setVideoFile(normalized);
      setLabel(normalized.name.replace(/-browser\.mp4$|-[^.]+\.mp4$|\.[^.]+$/, '').slice(0, 26));
      if (normalized !== file) setError('Format converted to H.264 MP4 for reliable 4K/HDR browser playback.');
    } catch (normalizeError) {
      setError(normalizeError instanceof Error ? normalizeError.message : 'Could not prepare this video for playback.');
    } finally {
      setNormalizingVideo(false);
    }
  };

  const handleUploadImage = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose a supported image file.');
      return;
    }
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    const url = URL.createObjectURL(file);
    imageUrlRef.current = url;
    setImageUrl(url);
    setImageFile(file);
    setImageName(file.name);
    setLabel(file.name.replace(/\.[^.]+$/, '').slice(0, 26));
    setError(null);
  };

  const handleUploadPlaylistVideos = async (files: FileList | null) => {
    if (!files?.length) return;
    const additions: PlaylistDraftItem[] = [];
    const rejectedNames: string[] = [];
    setNormalizingVideo(true);
    setError(null);
    for (const file of Array.from(files)) {
      if (!isSupportedVideoFile(file)) {
        rejectedNames.push(file.name);
        continue;
      }
      try {
        const normalized = await normalizeVideoForBrowser(file);
        const src = URL.createObjectURL(normalized);
        playlistUrlsRef.current.add(src);
        additions.push({ id: generateId('plv'), name: normalized.name, src, file: normalized });
      } catch (normalizeError) {
        rejectedNames.push(
          `${file.name}: ${normalizeError instanceof Error ? normalizeError.message : 'could not be decoded'}`
        );
      }
    }
    setNormalizingVideo(false);
    if (additions.length) {
      setPlaylistItems((current) => [...current, ...additions]);
    }
    setError(
      rejectedNames.length
        ? `Unsupported video files: ${rejectedNames.join(', ')}.`
        : null
    );
  };

  const handleMovePlaylistItem = (index: number, delta: -1 | 1) => {
    handleMovePlaylistItemTo(index, index + delta);
  };

  const handleMovePlaylistItemTo = (sourceIndex: number, targetIndex: number) => {
    setPlaylistItems((current) => {
      if (
        sourceIndex < 0 ||
        sourceIndex >= current.length ||
        targetIndex < 0 ||
        targetIndex >= current.length
      ) return current;
      const reordered = [...current];
      const [moved] = reordered.splice(sourceIndex, 1);
      reordered.splice(targetIndex, 0, moved);
      return reordered;
    });
  };

  const handleRemovePlaylistItem = (item: PlaylistDraftItem) => {
    URL.revokeObjectURL(item.src);
    playlistUrlsRef.current.delete(item.src);
    setPlaylistItems((current) => current.filter((entry) => entry.id !== item.id));
  };

  const handleRemoveSlide = (slide: SlideshowSlide) => {
    if (slideUrlsRef.current.delete(slide.src)) URL.revokeObjectURL(slide.src);
    slideFilesRef.current.delete(slide.id);
    setSlides((current) => current.filter((item) => item.id !== slide.id));
  };

  const handleAddPlaylist = async () => {
    if (playlistItems.length === 0) {
      setError('Add at least one video to create a playlist.');
      return;
    }
    const savedIds: string[] = [];
    try {
      for (const item of playlistItems) {
        await savePlaylistVideo(item.id, item.file);
        savedIds.push(item.id);
        if (!isMountedRef.current) {
          throw new DOMException('Playlist creation was cancelled.', 'AbortError');
        }
      }
    } catch (err) {
      const cleanupErrors: string[] = [];
      for (const id of savedIds) {
        try {
          await deletePlaylistVideo(id);
        } catch (cleanupError) {
          cleanupErrors.push(
            cleanupError instanceof Error ? cleanupError.message : 'Could not clean up stored video.'
          );
        }
      }
      const saveError = err instanceof Error ? err.message : 'Could not save playlist videos.';
      if (isMountedRef.current) setError([saveError, ...cleanupErrors].join(' '));
      return;
    }
    if (!isMountedRef.current) return;

    const items: VideoPlaylistItem[] = playlistItems.map(({ id, name, src }) => ({
      id,
      name,
      src,
      storageId: id,
    }));
    const cam: CameraSource = {
      id: generateId('playlist'),
      label: label.trim() || 'Video Playlist',
      shortLabel: `PL ${existingCount + 1}`,
      kind: 'playlist',
      fitMode,
      isLiveDevice: true,
      playlist: {
        items,
        currentIndex: 0,
        playing: false,
        loop: playlistLoop,
        muted: playlistMuted,
        volume: 1,
        playbackRate: 1,
      },
    };
    playlistTransferredRef.current = true;
    playlistUrlsRef.current.clear();
    onAddCamera(cam);
    onClose();
  };

  const handleAddSlideshow = async () => {
    if (slides.length === 0) {
      setError('Add at least one image to create a slideshow.');
      return;
    }
    const savedIds: string[] = [];
    const persistentSlides: SlideshowSlide[] = [];
    try {
      for (const slide of slides) {
        const file = slideFilesRef.current.get(slide.id);
        if (!file) {
          persistentSlides.push(slide);
          continue;
        }
        const storageId = generateId('asset');
        await saveInputAsset(storageId, file);
        savedIds.push(storageId);
        persistentSlides.push({ ...slide, assetStorageId: storageId });
        if (!isMountedRef.current) {
          throw new DOMException('Slideshow creation was cancelled.', 'AbortError');
        }
      }
    } catch (err) {
      const cleanupErrors: string[] = [];
      for (const id of savedIds) {
        try {
          await deleteInputAsset(id);
        } catch (cleanupError) {
          cleanupErrors.push(
            cleanupError instanceof Error ? cleanupError.message : 'Could not clean up saved images.'
          );
        }
      }
      if (isMountedRef.current) {
        const saveError = err instanceof Error ? err.message : 'Could not save slideshow images.';
        setError([saveError, ...cleanupErrors].join(' '));
      }
      return;
    }
    if (!isMountedRef.current) return;
    const cam: CameraSource = {
      id: generateId('show'),
      label: label.trim() || 'Slideshow',
      shortLabel: `SLD ${existingCount + 1}`,
      kind: 'slideshow',
      src: persistentSlides[0].src,
      fitMode,
      isLiveDevice: true,
      slideshow: {
        slides: persistentSlides,
        durationSeconds: Math.max(2, Math.min(60, slideDuration)),
        transitionSeconds: Math.max(0.2, Math.min(3, transitionSecs)),
        zoomEnabled,
        zoomIntensity,
        playing: true,
        startedAtMs: performance.now(),
      },
    };
    slidesTransferredRef.current = true;
    slideUrlsRef.current.clear();
    onAddCamera(cam);
    onClose();
  };

  const handleAddVideo = async () => {
    if (!videoUrl || !videoFile) {
      setError('Upload a video file first.');
      return;
    }
    const storageId = generateId('asset');
    try {
      await saveInputAsset(storageId, videoFile);
    } catch (err) {
      if (isMountedRef.current) {
        setError(err instanceof Error ? err.message : 'Could not save this video to the project.');
      }
      return;
    }
    if (!isMountedRef.current) {
      await deleteInputAsset(storageId);
      return;
    }
    const cam: CameraSource = {
      id: generateId('vid'),
      label: label.trim() || videoName || 'Video Clip',
      shortLabel: `VID ${existingCount + 1}`,
      kind: 'video',
      src: videoUrl,
      assetStorageId: storageId,
      fitMode,
      isLiveDevice: true,
      videoConfig: {
        loop: videoLoop,
        muted: videoMuted,
      },
    };
    videoTransferredRef.current = true;
    onAddCamera(cam);
    onClose();
  };

  const verifyCameraStream = async (stream: MediaStream) => {
    const track = stream.getVideoTracks()[0];
    if (!track || track.readyState !== 'live') {
      throw new Error('The selected device did not provide a live video track.');
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    try {
      await new Promise<void>((resolve, reject) => {
        let timeoutId: number;
        const complete = () => {
          window.clearTimeout(timeoutId);
          video.removeEventListener('loadedmetadata', onReady);
          video.removeEventListener('error', onError);
        };
        const onReady = () => {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            complete();
            resolve();
          }
        };
        const onError = () => {
          complete();
          reject(new Error('The camera opened but its video format could not be decoded.'));
        };
        timeoutId = window.setTimeout(() => {
          complete();
          reject(new Error('The camera opened but did not deliver video frames.'));
        }, 8000);
        video.addEventListener('loadedmetadata', onReady);
        video.addEventListener('error', onError);
        void video.play().then(() => {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            complete();
            resolve();
          }
        }, (err: unknown) => {
          complete();
          reject(err);
        });
      });
    } finally {
      video.pause();
      video.srcObject = null;
    }
  };

  const handleTestCamera = async () => {
    if (!selectedVideoDeviceId) {
      setError('Select a detected camera or capture device first.');
      return null;
    }
    setCameraBusy(true);
    setError(null);
    let newlyOpenedStream: MediaStream | null = null;
    try {
      if (cameraStreamDeviceId !== selectedVideoDeviceId) releaseCameraPreview();
      const existing = cameras.find(
        (camera) =>
          camera.kind === 'webcam' &&
          camera.deviceId === selectedVideoDeviceId &&
          camera.stream?.getVideoTracks().some((track) => track.readyState === 'live')
      );
      const stream =
        cameraStreamRef.current && cameraStreamDeviceId === selectedVideoDeviceId
          ? cameraStreamRef.current
          : existing?.stream ??
            (newlyOpenedStream = await openCameraCapture(selectedVideoDeviceId, {
              width: { ideal: 1920 },
              height: { ideal: 1080 },
              frameRate: { ideal: 60 },
            }));
      await verifyCameraStream(stream);
      if (!isMountedRef.current) {
        if (newlyOpenedStream) newlyOpenedStream.getTracks().forEach((track) => track.stop());
        return null;
      }
      if (stream !== cameraStreamRef.current) {
        cameraStreamRef.current = stream;
        ownsCameraStreamRef.current = !existing;
        setCameraStreamDeviceId(selectedVideoDeviceId);
        setCameraStream(stream);
      }
      const settings = stream.getVideoTracks()[0]?.getSettings();
      setError(
        settings?.width && settings.height
          ? `Live video verified at ${settings.width}×${settings.height}${settings.frameRate ? ` · ${Math.round(settings.frameRate)} fps` : ''}.`
          : 'Live video verified from the selected device.'
      );
      return stream;
    } catch (err) {
      if (newlyOpenedStream && newlyOpenedStream !== cameraStreamRef.current) {
        newlyOpenedStream.getTracks().forEach((track) => track.stop());
      }
      if (isMountedRef.current) setError(describeCameraDeviceError(err));
      return null;
    } finally {
      if (isMountedRef.current) setCameraBusy(false);
    }
  };

  const handleAddCamera = async () => {
    const stream =
      cameraStreamRef.current && cameraStreamDeviceId === selectedVideoDeviceId
        ? cameraStreamRef.current
        : await handleTestCamera();
    if (!stream) return;
    const device = videoDevices.find((item) => item.deviceId === selectedVideoDeviceId);
    const track = stream.getVideoTracks()[0];
    const camera: CameraSource = {
      id: generateId('cam'),
      label: (label.trim() || device?.label || track?.label || 'Camera Input').slice(0, 26),
      shortLabel: `CAM ${existingCount + 1}`,
      kind: 'webcam',
      stream,
      deviceId: track?.getSettings().deviceId || selectedVideoDeviceId,
      fitMode,
      isLiveDevice: true,
    };
    cameraStreamTransferredRef.current = ownsCameraStreamRef.current;
    onAddCamera(camera);
    onClose();
  };

  const handleAddImage = async () => {
    if (!imageUrl || !imageFile) {
      setError('Choose an image file first.');
      return;
    }
    const storageId = generateId('asset');
    try {
      await saveInputAsset(storageId, imageFile);
    } catch (err) {
      if (isMountedRef.current) {
        setError(err instanceof Error ? err.message : 'Could not save this image to the project.');
      }
      return;
    }
    if (!isMountedRef.current) {
      await deleteInputAsset(storageId);
      return;
    }
    const image: CameraSource = {
      id: generateId('image'),
      label: label.trim() || imageName || 'Image',
      shortLabel: `IMG ${existingCount + 1}`,
      kind: 'image',
      src: imageUrl,
      assetStorageId: storageId,
      fitMode,
      isLiveDevice: true,
    };
    imageTransferredRef.current = true;
    onAddCamera(image);
    onClose();
  };

  const handleAddMicrophone = async () => {
    setAudioBusy(true);
    setError(null);
    const abortController = new AbortController();
    micAbortControllerRef.current = abortController;
    try {
        const device = audioDevices.find((item) => item.deviceId === audioDeviceId);
        await onAddMicInput(device?.deviceId, label.trim() || device?.label, abortController.signal);
        if (!isMountedRef.current || abortController.signal.aborted) return;
      onClose();
    } catch (err) {
        if (isMountedRef.current && !abortController.signal.aborted) {
          setError(err instanceof Error ? err.message : 'The audio input could not be connected.');
        }
    } finally {
        if (isMountedRef.current) setAudioBusy(false);
        if (micAbortControllerRef.current === abortController) micAbortControllerRef.current = null;
    }
  };

  const handleAddScreenShare = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      const desktop = window.bryneticDesktop;
      if (desktop?.isDesktop && selectedDisplaySourceId) {
        const selected = await desktop.setDisplayCaptureSource(selectedDisplaySourceId);
        if (!selected) throw new Error('The selected display or window is no longer available.');
      }
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
      } catch (err) {
        if (
          err instanceof DOMException &&
          (err.name === 'NotAllowedError' || err.name === 'AbortError')
        ) {
          throw err;
        }
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
      }
      if (!isMountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const cam: CameraSource = {
        id: generateId('screen'),
        label: label.trim() || 'Screen Share',
        shortLabel: `SCR ${existingCount + 1}`,
        kind: 'screen',
        stream,
        fitMode,
        isLiveDevice: true,
        audioEnabled: stream.getAudioTracks().some((track) => track.readyState === 'live'),
      };
      onAddCamera(cam);
      onClose();
    } catch (err) {
      if (err instanceof Error && !err.message.toLowerCase().includes('cancel')) {
        setError(err.message);
      }
    }
  };

  const selectedInput = INPUT_TYPES[category].find((item) => item.id === selectedType);

  const handleCreateInput = async () => {
    if (!selectedType) return;
    if (selectedType === 'camera') return void (await handleAddCamera());
    if (selectedType === 'display') return void (await handleAddScreenShare());
    if (selectedType === 'microphone') return void (await handleAddMicrophone());
    if (selectedType === 'image') return void (await handleAddImage());
    if (selectedType === 'slideshow') return void (await handleAddSlideshow());
    if (selectedType === 'video') return handleAddVideo();
    if (selectedType === 'playlist') return void (await handleAddPlaylist());
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add Broadcast Input Source"
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div className="bg-[#131720] border border-white/[0.12] rounded-lg w-full max-w-[1180px] max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08]">
          <h2 className="font-display text-[17px] font-semibold text-slate-100">
            Add Input Source
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-slate-400 hover:text-white p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[150px_220px_minmax(0,1fr)] overflow-y-auto">
          <aside className="border-b md:border-b-0 md:border-r border-white/[0.08] p-3">
            <h3 className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Categories
            </h3>
            <nav className="grid grid-cols-2 md:grid-cols-1 gap-1">
              {([
                ['video', 'Video'],
                ['audio', 'Audio'],
                ['graphics', 'Graphics'],
                ['advanced', 'Advanced'],
              ] as Array<[InputCategory, string]>).map(([id, title]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectCategory(id)}
                  aria-current={category === id ? 'page' : undefined}
                  className={`rounded px-3 py-2 text-left text-[12px] font-medium transition-colors ${
                    category === id
                      ? 'bg-blue-500/15 text-blue-200'
                      : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                  }`}
                >
                  {title}
                </button>
              ))}
            </nav>
          </aside>

          <aside className="border-b md:border-b-0 md:border-r border-white/[0.08] p-3">
            <h3 className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Available Inputs
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-1 gap-1">
              {INPUT_TYPES[category].map((item) => {
                const Icon = item.icon;
                const active = selectedType === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectType(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-w-0 items-start gap-2 rounded border p-2 text-left transition-colors ${
                      active
                        ? 'border-blue-500/60 bg-blue-500/10 text-slate-100'
                        : 'border-transparent text-slate-400 hover:border-white/10 hover:bg-white/[0.04] hover:text-slate-200'
                    }`}
                  >
                    <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-[11px] font-medium leading-tight">{item.label}</span>
                      <span className="mt-1 hidden text-[10px] leading-tight text-slate-500 md:block">{item.description}</span>
                    </span>
                  </button>
                );
              })}
              {INPUT_TYPES[category].length === 0 && (
                <p className="col-span-full rounded border border-dashed border-white/10 p-3 text-[11px] text-slate-500">
                  No additional input adapters are available in this build.
                </p>
              )}
            </div>
          </aside>

          <section className="min-w-0 overflow-y-auto studio-scroll p-4 md:p-5 space-y-4">
          {error && (
            <div className="flex items-start justify-between gap-3 text-[12px] text-blue-300 bg-blue-500/10 border border-blue-500/30 rounded px-3 py-2">
              <span>{error}</span>
            </div>
          )}

          <div className="border-b border-white/[0.08] pb-3">
            <h3 className="text-[14px] font-semibold text-slate-100">
              {selectedInput?.label ?? 'Advanced Inputs'}
            </h3>
            <p className="mt-1 text-[11px] text-slate-500">
              {selectedInput?.description ?? 'No unimplemented source types are shown as available.'}
            </p>
          </div>

          <div className={`grid grid-cols-1 ${selectedType === 'microphone' ? '' : 'sm:grid-cols-[1fr_200px]'} gap-3`}>
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Source Name</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 text-[13px] text-slate-100"
              />
            </div>

            {selectedType !== 'microphone' && selectedType !== null && <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Scaling / Fit Mode</label>
              <div className="grid grid-cols-3 bg-[#0B0E14] border border-white/10 rounded p-0.5 h-9">
                {(['cover', 'contain', 'fill'] as FitMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setFitMode(mode)}
                    className={`rounded text-[11px] font-medium capitalize transition-colors ${
                      fitMode === mode
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>}
          </div>

          {selectedType === 'camera' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] text-slate-300">
                  Device availability is verified by opening it and receiving live video.
                </p>
                <button
                  type="button"
                  onClick={() => void scanVideoDevices(true)}
                  disabled={loadingVideoDevices}
                  className="inline-flex items-center gap-1.5 rounded bg-white/[0.06] px-3 py-1.5 text-[11px] text-slate-200 hover:bg-white/[0.12] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingVideoDevices ? 'animate-spin' : ''}`} />
                  Refresh devices
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                <select
                  aria-label="Select camera or capture device"
                  value={selectedVideoDeviceId}
                  onChange={(event) => {
                    if (event.target.value !== selectedVideoDeviceId) releaseCameraPreview();
                    setSelectedVideoDeviceId(event.target.value);
                    setError(null);
                  }}
                  className="h-9 min-w-0 rounded border border-white/10 bg-[#0B0E14] px-2.5 text-[12px] text-slate-100"
                >
                  <option value="">Select a detected device</option>
                  {videoDevices.map((device, index) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label || `Video device ${index + 1}`}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleTestCamera()}
                  disabled={!selectedVideoDeviceId || cameraBusy}
                  className="h-9 rounded border border-white/10 bg-[#0B0E14] px-3 text-[11px] font-medium text-slate-200 hover:bg-white/[0.06] disabled:opacity-40"
                >
                  {cameraBusy ? 'Testing…' : 'Test Device'}
                </button>
              </div>
              {videoDevices.length === 0 && !loadingVideoDevices && (
                <p className="rounded border border-dashed border-white/10 p-3 text-[11px] text-slate-500">
                  No video devices detected. Connect a webcam or capture device, grant camera access, and refresh.
                </p>
              )}
              <div className="aspect-video max-h-[300px] overflow-hidden rounded border border-white/10 bg-black">
                {cameraStream ? (
                  <video ref={cameraPreviewRef} muted playsInline autoPlay className="h-full w-full object-contain" />
                ) : (
                  <div className="flex h-full items-center justify-center text-[11px] text-slate-500">
                    Test a device to verify its live video before adding it.
                  </div>
                )}
              </div>
            </div>
          )}

          {selectedType === 'microphone' && (
            <div className="space-y-3 rounded border border-white/[0.08] bg-[#0B0E14] p-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="input-audio-device" className="text-[11px] text-slate-400">
                  Windows recording device
                </label>
                <button
                  type="button"
                  onClick={() => void onRefreshAudioDevices()}
                  className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-white"
                >
                  <RefreshCw className="h-3 w-3" />
                  Refresh
                </button>
              </div>
              <select
                id="input-audio-device"
                value={audioDeviceId}
                onChange={(event) => setAudioDeviceId(event.target.value)}
                className="h-9 w-full rounded border border-white/10 bg-[#131720] px-2.5 text-[12px] text-slate-100"
              >
                <option value="">Default audio input</option>
                {audioDevices.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label}
                  </option>
                ))}
              </select>
              {audioDevices.length === 0 && (
                <p className="text-[11px] text-slate-500">
                  Device names may appear after microphone permission is granted. The mixer will show live levels after connection.
                </p>
              )}
            </div>
          )}

          {selectedType === 'image' && (
            <div className="space-y-3">
              <label className="block cursor-pointer rounded-md border border-dashed border-white/20 bg-[#0B0E14] p-5 text-center hover:border-blue-500/60">
                <Image className="mx-auto mb-2 h-6 w-6 text-slate-400" />
                <span className="text-[12px] text-slate-100">{imageName || 'Choose an image file'}</span>
                <input type="file" accept="image/*" className="sr-only" onChange={(event) => handleUploadImage(event.target.files)} />
              </label>
              {imageUrl && (
                <div className="max-h-[320px] overflow-hidden rounded border border-white/10 bg-black">
                  <img src={imageUrl} alt={imageName} className={`max-h-[320px] w-full ${fitMode === 'contain' ? 'object-contain' : fitMode === 'fill' ? 'object-fill' : 'object-cover'}`} />
                </div>
              )}
            </div>
          )}

          {selectedType === 'slideshow' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#0B0E14] border border-white/[0.08] rounded-md p-3.5">
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">Seconds per Slide</label>
                  <input
                    type="number"
                    min={2}
                    max={60}
                    value={slideDuration}
                    onChange={(e) => setSlideDuration(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded bg-[#131720] border border-white/10 font-mono tabular-nums text-[12px] text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">Crossfade (sec)</label>
                  <input
                    type="number"
                    min={0.2}
                    max={3}
                    step={0.2}
                    value={transitionSecs}
                    onChange={(e) => setTransitionSecs(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded bg-[#131720] border border-white/10 font-mono tabular-nums text-[12px] text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">Zoom-In Effect</label>
                  <button
                    type="button"
                    onClick={() => setZoomEnabled((z) => !z)}
                    className={`w-full h-8 rounded text-[12px] font-medium border transition-colors ${
                      zoomEnabled
                        ? 'bg-blue-500/20 border-blue-500 text-blue-300'
                        : 'bg-[#131720] border-white/10 text-slate-400'
                    }`}
                  >
                    {zoomEnabled ? 'Enabled' : 'Off'}
                  </button>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">
                    Zoom ({Math.round(zoomIntensity * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.04}
                    max={0.28}
                    step={0.02}
                    disabled={!zoomEnabled}
                    value={zoomIntensity}
                    onChange={(e) => setZoomIntensity(Number(e.target.value))}
                    className="w-full accent-blue-500 mt-1.5 disabled:opacity-40"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] text-slate-300 font-medium">
                  Slides ({slides.length})
                </span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/[0.07] hover:bg-white/[0.14] text-[12px] font-medium text-slate-100 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Add Images from Computer</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="sr-only"
                    onChange={(e) => handleUploadSlides(e.target.files)}
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 max-h-[210px] overflow-y-auto studio-scroll pr-1">
                {slides.map((sl, idx) => (
                  <div
                    key={sl.id}
                    className="relative aspect-video rounded overflow-hidden bg-[#090B0F] border border-white/10 group"
                  >
                    <img
                      src={sl.src}
                      alt={sl.name}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full ${
                        fitMode === 'contain'
                          ? 'object-contain'
                          : fitMode === 'fill'
                          ? 'object-fill'
                          : 'object-cover'
                      }`}
                    />
                    <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/75 font-mono text-[10px] text-slate-200">
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveSlide(sl)}
                      title="Remove slide"
                      className="absolute top-1 right-1 p-1 rounded bg-black/75 text-slate-300 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {slides.length === 0 && (
                  <div className="col-span-full py-8 text-center text-[12px] text-slate-500">
                    Upload one or more images to generate automatic zoom-in slides.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VIDEO TAB */}
          {selectedType === 'video' && (
            <div className="space-y-4">
              <label className="block border border-dashed border-white/20 hover:border-blue-500/60 rounded-md p-8 text-center cursor-pointer bg-[#0B0E14] transition-colors">
                <Film className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                <div className="text-[13px] font-medium text-slate-100">
                  {normalizingVideo
                    ? 'Preparing video for browser playback…'
                    : videoName || 'Choose any supported video file'}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  MP4, MOV, MKV, AVI, TS, WMV, M2TS, MXF, HEVC/H.265, 4K and HDR
                </div>
                <input
                  type="file"
                  accept="video/*"
                  className="sr-only"
                  disabled={normalizingVideo}
                  onChange={(e) => handleUploadVideo(e.target.files)}
                />
              </label>

              {videoUrl && (
                <div className="aspect-video w-full max-w-[380px] mx-auto bg-black rounded overflow-hidden border border-white/10">
                  <video
                    src={videoUrl}
                    controls
                    muted={videoMuted}
                    loop={videoLoop}
                    className={`w-full h-full ${
                      fitMode === 'contain'
                        ? 'object-contain'
                        : fitMode === 'fill'
                        ? 'object-fill'
                        : 'object-cover'
                    }`}
                  />
                </div>
              )}

              <div className="flex items-center gap-6 text-[13px] text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={videoLoop}
                    onChange={(e) => setVideoLoop(e.target.checked)}
                    className="accent-blue-500"
                  />
                  <span>Loop continuously</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={videoMuted}
                    onChange={(e) => setVideoMuted(e.target.checked)}
                    className="accent-blue-500"
                  />
                  <span>Mute video audio</span>
                </label>
              </div>
            </div>
          )}

          {selectedType === 'playlist' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[12px] text-slate-200 font-medium">Playlist videos</p>
                  <p className="text-[11px] text-slate-500">
                    Add multiple video files, then arrange the playback order.
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/[0.07] hover:bg-white/[0.14] text-[12px] font-medium text-slate-100 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Add videos</span>
                  <input
                    type="file"
                    accept="video/*"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      handleUploadPlaylistVideos(e.target.files);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>

              <div className="max-h-[250px] overflow-y-auto studio-scroll space-y-1.5">
                {playlistItems.map((item, index) => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(event) => {
                      draggedPlaylistIndexRef.current = index;
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      const sourceIndex = draggedPlaylistIndexRef.current;
                      draggedPlaylistIndexRef.current = null;
                      if (sourceIndex !== null) handleMovePlaylistItemTo(sourceIndex, index);
                    }}
                    onDragEnd={() => {
                      draggedPlaylistIndexRef.current = null;
                    }}
                    className="flex items-center gap-2 rounded border border-white/10 bg-[#0B0E14] px-2 py-1.5"
                  >
                    <span className="w-6 text-center font-mono text-[11px] text-slate-500">
                      {index + 1}
                    </span>
                    <Film className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-slate-200" title={item.name}>
                      {item.name}
                    </span>
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => handleMovePlaylistItem(index, -1)}
                      aria-label={`Move ${item.name} up`}
                      className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === playlistItems.length - 1}
                      onClick={() => handleMovePlaylistItem(index, 1)}
                      aria-label={`Move ${item.name} down`}
                      className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemovePlaylistItem(item)}
                      aria-label={`Remove ${item.name} from playlist`}
                      className="p-1 text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {playlistItems.length === 0 && (
                  <div className="rounded border border-dashed border-white/10 py-7 text-center text-[12px] text-slate-500">
                    No videos added yet.
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={playlistLoop}
                    onChange={(e) => setPlaylistLoop(e.target.checked)}
                    className="accent-blue-500"
                  />
                  <span>Loop entire playlist</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={playlistMuted}
                    onChange={(e) => setPlaylistMuted(e.target.checked)}
                    className="accent-blue-500"
                  />
                  <span>Mute playlist audio</span>
                </label>
              </div>
              <p className="text-[11px] text-slate-500">
                The playlist appears as one input. Its controls let you play it on Preview or take it to Program.
              </p>
            </div>
          )}

          {selectedType === 'display' && (
            <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-4 space-y-3">
              <div className="text-center space-y-1">
                <MonitorUp className="w-7 h-7 text-blue-400 mx-auto" />
                <p className="text-[13px] text-slate-200 font-medium">
                  Capture a display, app window, or browser
                </p>
                <p className="text-[11px] text-slate-400">
                  Capture Chrome, VLC, presentations, or a full display. Available capture audio is routed to its own Audio Mixer channel.
                </p>
              </div>
              {window.bryneticDesktop?.isDesktop && (
                <div className="max-h-40 overflow-y-auto studio-scroll space-y-1">
                  {loadingDisplaySources && (
                    <p className="py-2 text-center text-[11px] text-slate-500">Finding windows and displays…</p>
                  )}
                  {!loadingDisplaySources && displaySources.map((source) => (
                    <button
                      key={source.id}
                      type="button"
                      onClick={() => setSelectedDisplaySourceId(source.id)}
                      className={`w-full rounded border px-2.5 py-2 text-left text-[11px] ${
                        selectedDisplaySourceId === source.id
                          ? 'border-blue-500/50 bg-blue-500/10 text-blue-100'
                          : 'border-white/[0.08] bg-black/20 text-slate-300 hover:bg-white/[0.05]'
                      }`}
                    >
                      {source.name}
                    </button>
                  ))}
                  {!loadingDisplaySources && displaySources.length === 0 && (
                    <p className="py-2 text-center text-[11px] text-slate-500">No capturable windows or displays found.</p>
                  )}
                </div>
              )}
            </div>
          )}
          </section>
        </div>

        <div className="px-5 py-3.5 border-t border-white/[0.08] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[13px] font-medium text-slate-200"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleCreateInput()}
            disabled={cameraBusy || audioBusy || !selectedType}
            className="h-9 px-4 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-60 disabled:cursor-wait text-white text-[13px] font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>
              {!selectedType
                ? 'No supported inputs'
                : selectedType === 'camera'
                ? cameraBusy ? 'Connecting…' : 'Add Camera'
                : selectedType === 'display'
                ? 'Start Display Capture'
                : selectedType === 'microphone'
                ? audioBusy ? 'Connecting…' : 'Add Audio Input'
                : selectedType === 'image'
                ? 'Add Image'
                : selectedType === 'slideshow'
                ? 'Add Slideshow'
                : selectedType === 'video'
                ? 'Add Video Source'
                : 'Create Playlist'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
