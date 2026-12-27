import {
  ActiveBibleOverlay,
  ActiveLowerThirdOverlay,
  ActiveLyricsOverlay,
  CameraSource,
  CountdownState,
  FitMode,
  SplitScreenState,
  TransitionType,
} from '../types/broadcast';
import { formatCountdown } from './formatters';
import { computeSplitRects } from './splitLayouts';
import { ColorLut } from './colorGrade';
import { ColorGradeRenderer } from './colorGradeRenderer';

export interface MediaAssetCache {
  images: Map<string, HTMLImageElement>;
  videos: Map<string, HTMLVideoElement>;
  colorLuts?: Map<string, ColorLut>;
  colorGradeRenderer?: ColorGradeRenderer | null;
  onColorGradeError?: (message: string) => void;
  onPlaylistItemEnded?: (cameraId: string) => void;
  onPlaylistItemError?: (cameraId: string, itemName: string, message: string) => void;
}

type CachedMediaVideo = Pick<HTMLVideoElement, 'dataset' | 'pause' | 'paused'>;

export function pauseInactiveFileVideos<TVideo extends CachedMediaVideo>(
  cameras: readonly CameraSource[],
  activeCameraIds: ReadonlySet<string>,
  videos: Map<string, TVideo>
): void {
  const fileVideoIds = new Set(
    cameras
      .filter((camera) => camera.kind === 'video' || camera.kind === 'playlist')
      .map((camera) => camera.id)
  );

  for (const [cameraId, video] of videos) {
    if (!fileVideoIds.has(cameraId) || activeCameraIds.has(cameraId) || video.paused) continue;
    video.pause();
    video.dataset.mixerInactivePaused = 'true';
  }
}

export interface GraphicOverlayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function getGraphicOverlayRect(
  camera: CameraSource,
  image: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>,
  width: number,
  height: number,
  keepInside = false
): GraphicOverlayRect | null {
  if (!image.naturalWidth || !image.naturalHeight || width <= 0 || height <= 0) return null;

  const requestedScale = Math.max(0.1, Math.min(2, camera.overlayScale ?? 1));
  const scale = keepInside ? Math.min(1, requestedScale) : requestedScale;
  const fitScale = Math.min(width / image.naturalWidth, height / image.naturalHeight) * scale;
  const drawWidth = image.naturalWidth * fitScale;
  const drawHeight = image.naturalHeight * fitScale;
  let centerX = width / 2 + Math.max(-1, Math.min(1, camera.overlayX ?? 0)) * width / 2;
  let centerY = height / 2 + Math.max(-1, Math.min(1, camera.overlayY ?? 0)) * height / 2;

  if (keepInside) {
    centerX = Math.max(drawWidth / 2, Math.min(width - drawWidth / 2, centerX));
    centerY = Math.max(drawHeight / 2, Math.min(height - drawHeight / 2, centerY));
  }

  return {
    x: centerX - drawWidth / 2,
    y: centerY - drawHeight / 2,
    width: drawWidth,
    height: drawHeight,
  };
}

export function drawGraphicOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  allCameras: CameraSource[],
  graphicOverlayCameraIds: string[],
  cache: MediaAssetCache,
  keepInside = false
): void {
  for (const cameraId of graphicOverlayCameraIds) {
    const camera = allCameras.find(
      (candidate) => candidate.id === cameraId && candidate.kind === 'image'
    );
    if (!camera?.src) continue;
    const image = getOrLoadImage(camera.src, cache);
    if (!image.complete || !image.naturalWidth || !image.naturalHeight) continue;
    const rect = getGraphicOverlayRect(camera, image, width, height, keepInside);
    if (rect) ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height);
  }
}

export function getPlaylistPlaybackErrorMessage(
  error?: unknown,
  mediaErrorCode?: number
): string {
  const errorName = error instanceof DOMException ? error.name : '';
  if (errorName === 'NotAllowedError') {
    return 'Playback was blocked by the browser. Click Play to try again.';
  }
  if (errorName === 'NotSupportedError' || mediaErrorCode === 4) {
    return 'This video format or codec is not supported by the browser.';
  }
  return 'The video could not be loaded. Check the file and try again.';
}

export interface RenderSceneParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  nowMs: number;
  primaryCamera: CameraSource | undefined;
  secondaryCamera: CameraSource | undefined;
  transitionType: TransitionType;
  transitionProgress: number;
  ftbAlpha: number;
  ambientMotion: boolean;
  lyrics: ActiveLyricsOverlay;
  bible: ActiveBibleOverlay;
  lowerThird: ActiveLowerThirdOverlay;
  lowerThirdAnim: number;
  countdown: CountdownState;
  backdropSrc: string;
  cache: MediaAssetCache;
  allCameras?: CameraSource[];
  splitScreen?: SplitScreenState;
  overlaysOnly?: boolean;
  graphicOverlayCameraIds?: string[];
}

function drawFittedMedia(
  ctx: CanvasRenderingContext2D,
  media: HTMLImageElement | HTMLVideoElement,
  naturalW: number,
  naturalH: number,
  targetW: number,
  targetH: number,
  fitMode: FitMode = 'cover',
  zoom = 1,
  panX = 0,
  panY = 0
) {
  if (!naturalW || !naturalH) return;

  if (fitMode === 'fill') {
    const drawW = targetW * zoom;
    const drawH = targetH * zoom;
    const offsetX = (targetW - drawW) / 2;
    const offsetY = (targetH - drawH) / 2;
    ctx.drawImage(media, offsetX, offsetY, drawW, drawH);
    return;
  }

  const srcRatio = naturalW / naturalH;
  const dstRatio = targetW / targetH;
  let drawW = targetW;
  let drawH = targetH;

  if (fitMode === 'contain') {
    if (srcRatio > dstRatio) {
      drawW = targetW * zoom;
      drawH = drawW / srcRatio;
    } else {
      drawH = targetH * zoom;
      drawW = drawH * srcRatio;
    }
    const offsetX = (targetW - drawW) / 2;
    const offsetY = (targetH - drawH) / 2;
    ctx.drawImage(media, offsetX, offsetY, drawW, drawH);
    return;
  }

  // 'cover' mode
  if (srcRatio > dstRatio) {
    drawH = targetH * zoom;
    drawW = drawH * srcRatio;
  } else {
    drawW = targetW * zoom;
    drawH = drawW / srcRatio;
  }

  const maxOffsetX = Math.max(0, (drawW - targetW) / 2);
  const maxOffsetY = Math.max(0, (drawH - targetH) / 2);
  const offsetX = (targetW - drawW) / 2 + panX * maxOffsetX;
  const offsetY = (targetH - drawH) / 2 + panY * maxOffsetY;

  ctx.drawImage(media, offsetX, offsetY, drawW, drawH);
}

function getOrLoadImage(src: string, cache: MediaAssetCache): HTMLImageElement {
  const existing = cache.images.get(src);
  if (existing) return existing;
  const img = new Image();
  if (!src.startsWith('blob:') && !src.startsWith('data:')) {
    img.crossOrigin = 'anonymous';
  }
  img.src = src;
  cache.images.set(src, img);
  return img;
}

function getOrBindStreamVideo(
  cam: CameraSource,
  cache: MediaAssetCache
): HTMLVideoElement | null {
  if (!cam.stream) return null;
  let video = cache.videos.get(cam.id);
  if (!video) {
    video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    cache.videos.set(cam.id, video);
  }
  if (video.srcObject !== cam.stream) {
    video.srcObject = cam.stream;
    video.play().catch(() => {});
  }
  return video;
}

function getOrBindFileVideo(
  cam: CameraSource,
  cache: MediaAssetCache
): HTMLVideoElement | null {
  const playlist = cam.kind === 'playlist' ? cam.playlist : undefined;
  const playlistItem = playlist?.items[playlist.currentIndex];
  const src = playlist ? playlistItem?.src : cam.src;
  if (!src) {
    const inactiveVideo = cache.videos.get(cam.id);
    if (inactiveVideo) {
      inactiveVideo.pause();
      inactiveVideo.removeAttribute('src');
      inactiveVideo.load();
      cache.videos.delete(cam.id);
    }
    return null;
  }
  let video = cache.videos.get(cam.id);
  const reportPlaylistError = (error?: unknown) => {
    if (!playlist || !video || video.dataset.playlistErrorSrc === src) return;
    video.dataset.playlistErrorSrc = src;
    cache.onPlaylistItemError?.(
      cam.id,
      playlistItem?.name ?? 'Playlist video',
      getPlaylistPlaybackErrorMessage(error, video.error?.code)
    );
  };

  if (!video) {
    video = document.createElement('video');
    video.playsInline = true;
    video.autoplay = playlist ? playlist.playing : true;
    video.loop = playlist ? false : cam.videoConfig?.loop ?? true;
    video.muted = playlist?.muted ?? cam.videoConfig?.muted ?? true;
    video.volume = playlist?.volume ?? cam.videoConfig?.volume ?? 1;
    video.playbackRate = playlist?.playbackRate ?? cam.videoConfig?.playbackRate ?? 1;
    video.src = src;
    video.setAttribute('data-src', src);
    if (playlist) {
      video.onended = () => cache.onPlaylistItemEnded?.(cam.id);
      video.onerror = () => reportPlaylistError();
    }
    if (!src.startsWith('blob:')) {
      video.crossOrigin = 'anonymous';
    }
    if (!playlist) video.play().catch(() => {});
    cache.videos.set(cam.id, video);
  } else {
    video.loop = playlist ? false : cam.videoConfig?.loop ?? true;
    if (video.dataset.mixerBound !== 'true') {
      video.muted = playlist?.muted ?? cam.videoConfig?.muted ?? true;
      const volume = playlist?.volume ?? cam.videoConfig?.volume;
      if (typeof volume === 'number') {
        video.volume = Math.max(0, Math.min(1, volume));
      }
    }
    const playbackRate = playlist?.playbackRate ?? cam.videoConfig?.playbackRate;
    if (typeof playbackRate === 'number') {
      video.playbackRate = Math.max(0.25, Math.min(4, playbackRate));
    }
    if (playlist) {
      video.onended = () => cache.onPlaylistItemEnded?.(cam.id);
      video.onerror = () => reportPlaylistError();
    }
    if (video.getAttribute('data-src') !== src) {
      video.src = src;
      video.setAttribute('data-src', src);
      video.dataset.playlistPlaying = '';
      delete video.dataset.playlistErrorSrc;
      if (!playlist) {
        delete video.dataset.mixerInactivePaused;
        video.play().catch(() => {});
      }
    }
  }

  const wasPausedWhileInactive = video.dataset.mixerInactivePaused === 'true';
  if (playlist) {
    const shouldPlay = playlist.playing;
    const playbackState = String(shouldPlay);
    if (shouldPlay && (video.dataset.playlistPlaying !== playbackState || wasPausedWhileInactive)) {
      video.dataset.playlistPlaying = playbackState;
      delete video.dataset.mixerInactivePaused;
      video.play().catch(() => {
        video.dataset.playlistPlaying = 'false';
        reportPlaylistError();
      });
    } else if (!shouldPlay) {
      video.dataset.playlistPlaying = playbackState;
      delete video.dataset.mixerInactivePaused;
      if (!video.paused) video.pause();
    }
  } else if (wasPausedWhileInactive) {
    delete video.dataset.mixerInactivePaused;
    video.play().catch(() => {});
  }
  return video;
}

function drawSlideshowLayer(
  ctx: CanvasRenderingContext2D,
  cam: CameraSource,
  width: number,
  height: number,
  nowMs: number,
  cache: MediaAssetCache
) {
  const cfg = cam.slideshow;
  if (!cfg || cfg.slides.length === 0) {
    ctx.fillStyle = '#0B0E14';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(241, 245, 249, 0.55)';
    ctx.font = '600 22px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('No slides in slideshow', width / 2, height / 2);
    return;
  }

  const fitMode: FitMode = cam.fitMode ?? 'cover';
  const durationMs = Math.max(1500, cfg.durationSeconds * 1000);
  const fadeMs = Math.min(durationMs * 0.4, Math.max(200, cfg.transitionSeconds * 1000));
  const count = cfg.slides.length;

  const hasManual = typeof cfg.manualSlideIndex === 'number' && !cfg.playing;
  const elapsed = cfg.playing ? Math.max(0, nowMs - cfg.startedAtMs) : 0;
  const totalPos = elapsed / durationMs;
  const currentIndex = hasManual
    ? ((cfg.manualSlideIndex as number) % count + count) % count
    : Math.floor(totalPos) % count;
  const prevIndex = (currentIndex - 1 + count) % count;
  const slideElapsedMs = elapsed % durationMs;
  const slideProgress = cfg.playing ? Math.min(1, slideElapsedMs / durationMs) : 0.35;

  const zoomAmount = cfg.zoomEnabled ? Math.max(0.02, Math.min(0.32, cfg.zoomIntensity)) : 0;
  const currentZoom = cfg.playing ? 1 + zoomAmount * slideProgress : 1;

  // Draw black backdrop behind contain-fitted images
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, width, height);

  // Crossfade outgoing slide during transition window
  const inFade = count > 1 && cfg.playing && slideElapsedMs < fadeMs;
  if (inFade) {
    const prevSlide = cfg.slides[prevIndex];
    const prevImg = getOrLoadImage(prevSlide.src, cache);
    if (prevImg.complete && prevImg.naturalWidth > 0) {
      drawFittedMedia(
        ctx,
        prevImg,
        prevImg.naturalWidth,
        prevImg.naturalHeight,
        width,
        height,
        fitMode,
        1 + zoomAmount,
        0,
        0
      );
    }
  }

  const curSlide = cfg.slides[currentIndex];
  const curImg = getOrLoadImage(curSlide.src, cache);
  if (curImg.complete && curImg.naturalWidth > 0) {
    ctx.save();
    if (inFade) {
      const alpha = Math.min(1, slideElapsedMs / fadeMs);
      ctx.globalAlpha = alpha * alpha * (3 - 2 * alpha); // smoothstep
    }
    drawFittedMedia(
      ctx,
      curImg,
      curImg.naturalWidth,
      curImg.naturalHeight,
      width,
      height,
      fitMode,
      currentZoom,
      0,
      0
    );
    ctx.restore();
  }
}

function drawCameraLayerRaw(
  ctx: CanvasRenderingContext2D,
  cam: CameraSource | undefined,
  width: number,
  height: number,
  nowMs: number,
  ambientMotion: boolean,
  cache: MediaAssetCache,
  alpha = 1,
  overrideFitMode?: FitMode
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  if (!cam || cam.kind === 'color') {
    ctx.fillStyle = cam?.color ?? '#050608';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }

  const fitMode: FitMode = overrideFitMode ?? cam.fitMode ?? 'cover';

  if (cam.mirrored) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }

  if (cam.kind === 'slideshow') {
    drawSlideshowLayer(ctx, cam, width, height, nowMs, cache);
    ctx.restore();
    return;
  }

  if ((cam.kind === 'video' && cam.src) || (cam.kind === 'playlist' && cam.playlist)) {
    const video = getOrBindFileVideo(cam, cache);
    if (video && video.readyState >= 2) {
      if (fitMode !== 'cover') {
        ctx.fillStyle = '#050608';
        ctx.fillRect(0, 0, width, height);
      }
      drawFittedMedia(ctx, video, video.videoWidth, video.videoHeight, width, height, fitMode, 1, 0, 0);
      ctx.restore();
      return;
    }
  }

  if ((cam.kind === 'webcam' || cam.kind === 'screen') && cam.stream) {
    const video = getOrBindStreamVideo(cam, cache);
    if (video && video.readyState >= 2) {
      if (fitMode !== 'cover') {
        ctx.fillStyle = '#050608';
        ctx.fillRect(0, 0, width, height);
      }
      drawFittedMedia(ctx, video, video.videoWidth, video.videoHeight, width, height, fitMode, 1, 0, 0);
      ctx.restore();
      return;
    }
  }

  if (cam.src) {
    const img = getOrLoadImage(cam.src, cache);
    if (img.complete && img.naturalWidth > 0) {
      const seed = cam.id.charCodeAt(cam.id.length - 1) || 1;
      const zoom = ambientMotion ? 1.03 + Math.sin(nowMs * 0.00018 + seed) * 0.025 : 1.0;
      const panX = ambientMotion ? Math.sin(nowMs * 0.00012 + seed * 2) * 0.55 : 0;
      const panY = ambientMotion ? Math.cos(nowMs * 0.0001 + seed) * 0.35 : 0;
      if (fitMode !== 'cover' || zoom < 1) {
        ctx.fillStyle = '#050608';
        ctx.fillRect(0, 0, width, height);
      }
      drawFittedMedia(ctx, img, img.naturalWidth, img.naturalHeight, width, height, fitMode, zoom, panX, panY);
      ctx.restore();
      return;
    }
  }

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#131720');
  grad.addColorStop(1, '#090b0f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(241, 245, 249, 0.55)';
  ctx.font = '600 22px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(cam.label, width / 2, height / 2);
  ctx.restore();
}

function drawCameraLayer(
  ctx: CanvasRenderingContext2D,
  cam: CameraSource | undefined,
  width: number,
  height: number,
  nowMs: number,
  ambientMotion: boolean,
  cache: MediaAssetCache,
  alpha = 1,
  overrideFitMode?: FitMode
) {
  const grade = cam?.colorGrade;
  if (!grade?.enabled) {
    drawCameraLayerRaw(ctx, cam, width, height, nowMs, ambientMotion, cache, alpha, overrideFitMode);
    return;
  }

  if (cache.colorGradeRenderer === null) {
    drawCameraLayerWithFallbackFilter(
      ctx,
      cam,
      width,
      height,
      nowMs,
      ambientMotion,
      cache,
      alpha,
      overrideFitMode,
      grade
    );
    return;
  }

  try {
    if (cache.colorGradeRenderer === undefined) {
      cache.colorGradeRenderer = new ColorGradeRenderer();
    }
    if (!cache.colorGradeRenderer) {
      throw new Error('Real-time color grading is unavailable in this graphics environment.');
    }

    const renderer = cache.colorGradeRenderer;
    const stageContext = renderer.getInputContext(width, height);
    drawCameraLayerRaw(
      stageContext,
      cam,
      width,
      height,
      nowMs,
      ambientMotion,
      cache,
      1,
      overrideFitMode
    );
    const lutKey = grade.lutStorageId;
    const output = renderer.render(
      grade,
      lutKey ? cache.colorLuts?.get(lutKey) : undefined,
      lutKey
    );
    ctx.save();
    ctx.globalAlpha *= Math.max(0, Math.min(1, alpha));
    ctx.drawImage(output, 0, 0, width, height);
    ctx.restore();
  } catch (error) {
    cache.colorGradeRenderer = null;
    const message = error instanceof Error ? error.message : 'Real-time color grading failed.';
    cache.onColorGradeError?.(message);
    drawCameraLayerWithFallbackFilter(
      ctx,
      cam,
      width,
      height,
      nowMs,
      ambientMotion,
      cache,
      alpha,
      overrideFitMode,
      grade
    );
  }
}

function drawCameraLayerWithFallbackFilter(
  ctx: CanvasRenderingContext2D,
  cam: CameraSource | undefined,
  width: number,
  height: number,
  nowMs: number,
  ambientMotion: boolean,
  cache: MediaAssetCache,
  alpha: number,
  overrideFitMode: FitMode | undefined,
  grade: NonNullable<CameraSource['colorGrade']>
) {
  ctx.save();
  ctx.globalAlpha *= Math.max(0, Math.min(1, alpha));
  ctx.filter = [
    `brightness(${Math.pow(2, grade.exposure)})`,
    `contrast(${Math.max(0, 100 + grade.contrast)}%)`,
    `saturate(${Math.max(0, grade.saturation)}%)`,
    `hue-rotate(${grade.creativeHue}deg)`,
  ].join(' ');
  drawCameraLayerRaw(ctx, cam, width, height, nowMs, ambientMotion, cache, 1, overrideFitMode);
  ctx.restore();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = words[0] ?? '';

    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawWorshipBackdrop(
  ctx: CanvasRenderingContext2D,
  backdropSrc: string,
  width: number,
  height: number,
  nowMs: number,
  ambientMotion: boolean,
  cache: MediaAssetCache,
  opacity = 0.94
) {
  ctx.save();
  ctx.globalAlpha = opacity;
  const img = getOrLoadImage(backdropSrc, cache);
  if (img.complete && img.naturalWidth > 0) {
    const zoom = ambientMotion ? 1.04 + Math.sin(nowMs * 0.00014) * 0.03 : 1.02;
    const panX = ambientMotion ? Math.sin(nowMs * 0.00009) * 0.4 : 0;
    drawFittedMedia(ctx, img, img.naturalWidth, img.naturalHeight, width, height, 'cover', zoom, panX, 0);
  } else {
    const g = ctx.createRadialGradient(width * 0.5, height * 0.45, 60, width * 0.5, height * 0.5, width * 0.7);
    g.addColorStop(0, '#1e293b');
    g.addColorStop(1, '#0b0e14');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }
  const scrim = ctx.createRadialGradient(width / 2, height / 2, width * 0.08, width / 2, height / 2, width * 0.72);
  scrim.addColorStop(0, 'rgba(9, 11, 15, 0.35)');
  scrim.addColorStop(1, 'rgba(9, 11, 15, 0.72)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function drawLyricsOverlay(
  ctx: CanvasRenderingContext2D,
  lyrics: ActiveLyricsOverlay,
  width: number,
  height: number,
  nowMs: number,
  ambientMotion: boolean,
  backdropSrc: string,
  cache: MediaAssetCache
) {
  if (!lyrics.visible || !lyrics.text.trim()) return;

  const vw = 1280;
  const vh = 720;
  const uiScale = width / vw;
  ctx.save();
  if (lyrics.layout === 'fullscreen') {
    drawWorshipBackdrop(ctx, backdropSrc, width, height, nowMs, ambientMotion, cache, 0.96);
    ctx.scale(uiScale, uiScale);

    const fontPx = Math.round((lyrics.fontSize / 100) * 58);
    ctx.font = `600 ${fontPx}px "Outfit", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lines = wrapText(ctx, lyrics.text, vw * 0.78);
    const lineHeight = fontPx * 1.38;
    const blockH = lines.length * lineHeight;
    const startY = (vh - blockH) / 2 + lineHeight / 2;

    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
      ctx.fillText(line, vw / 2, y + 3);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(line, vw / 2, y);
    });

    ctx.font = '500 18px "DM Sans", sans-serif';
    ctx.fillStyle = 'rgba(241, 245, 249, 0.65)';
    const footerLabel = [lyrics.songTitle, lyrics.section].filter(Boolean).join(' · ');
    if (footerLabel) {
      ctx.fillText(footerLabel, vw / 2, vh - 46);
    }
  } else {
    ctx.scale(uiScale, uiScale);
    const grad = ctx.createLinearGradient(0, vh * 0.56, 0, vh);
    grad.addColorStop(0, 'rgba(9, 11, 15, 0)');
    grad.addColorStop(0.45, 'rgba(9, 11, 15, 0.74)');
    grad.addColorStop(1, 'rgba(9, 11, 15, 0.92)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, vh * 0.56, vw, vh * 0.44);

    const fontPx = Math.round((lyrics.fontSize / 100) * 38);
    ctx.font = `600 ${fontPx}px "Outfit", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    const lines = wrapText(ctx, lyrics.text, vw * 0.82).slice(0, 4);
    const lineHeight = fontPx * 1.28;
    const bottomMargin = 42;

    lines.forEach((line, i) => {
      const y = vh - bottomMargin - (lines.length - 1 - i) * lineHeight;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillText(line, vw / 2, y + 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(line, vw / 2, y);
    });
  }
  ctx.restore();
}

function drawBibleOverlay(
  ctx: CanvasRenderingContext2D,
  bible: ActiveBibleOverlay,
  width: number,
  height: number,
  nowMs: number,
  ambientMotion: boolean,
  backdropSrc: string,
  cache: MediaAssetCache
) {
  if (!bible.visible || !bible.text.trim()) return;

  const verseText = bible.text.trim();
  const referenceLabel = [bible.reference, bible.translation].filter(Boolean).join(' · ');

  const vw = 1280;
  const vh = 720;
  const uiScale = width / vw;
  ctx.save();
  if (bible.layout === 'fullscreen') {
    drawWorshipBackdrop(ctx, backdropSrc, width, height, nowMs, ambientMotion, cache, 0.96);
    ctx.scale(uiScale, uiScale);

    const maxW = vw * 0.78;
    const textLen = verseText.length;
    const fontPx = textLen > 240 ? 34 : textLen > 140 ? 40 : 48;

    ctx.font = `600 ${fontPx}px "Outfit", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lines = wrapText(ctx, `“${verseText}”`, maxW);
    const lineHeight = fontPx * 1.38;
    const blockH = lines.length * lineHeight;
    const startY = (vh - blockH) / 2 + lineHeight / 2 - 12;

    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
      ctx.fillText(line, vw / 2, y + 3);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(line, vw / 2, y);
    });

    if (referenceLabel) {
      ctx.font = '500 18px "DM Sans", sans-serif';
      ctx.fillStyle = 'rgba(241, 245, 249, 0.7)';
      ctx.fillText(referenceLabel, vw / 2, vh - 46);
    }
  } else {
    ctx.scale(uiScale, uiScale);
    const textLen = verseText.length;
    const fontPx = textLen > 240 ? 25 : textLen > 160 ? 28 : 34;
    ctx.font = `600 ${fontPx}px "Outfit", sans-serif`;
    const lines = wrapText(ctx, verseText, vw * 0.82).slice(0, 5);
    const lineHeight = fontPx * 1.28;
    const bottomMargin = referenceLabel ? 56 : 42;
    const blockH = lines.length * lineHeight;
    const topTextY = vh - bottomMargin - blockH;

    // Soft bottom fade gradient matching the lyrics overlay style
    const fadeTop = Math.max(vh * 0.38, Math.min(vh * 0.56, topTextY - 96));
    const grad = ctx.createLinearGradient(0, fadeTop, 0, vh);
    grad.addColorStop(0, 'rgba(9, 11, 15, 0)');
    grad.addColorStop(0.45, 'rgba(9, 11, 15, 0.74)');
    grad.addColorStop(1, 'rgba(9, 11, 15, 0.92)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, fadeTop, vw, vh - fadeTop);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    lines.forEach((line, i) => {
      const y = vh - bottomMargin - (lines.length - 1 - i) * lineHeight;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillText(line, vw / 2, y + 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(line, vw / 2, y);
    });

    if (referenceLabel) {
      ctx.font = '500 17px "DM Sans", sans-serif';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      ctx.fillText(referenceLabel, vw / 2, vh - 22.5);
      ctx.fillStyle = 'rgba(241, 245, 249, 0.75)';
      ctx.fillText(referenceLabel, vw / 2, vh - 24);
    }
  }
  ctx.restore();
}

function drawLowerThird(
  ctx: CanvasRenderingContext2D,
  lt: ActiveLowerThirdOverlay,
  anim: number,
  width: number,
  height: number
) {
  if (anim <= 0.01 || (!lt.title.trim() && !lt.subtitle.trim())) return;

  const eased = 1 - Math.pow(1 - Math.min(1, Math.max(0, anim)), 3);
  const slideY = (1 - eased) * 28;

  const vw = 1280;
  const vh = 720;
  const uiScale = width / vw;
  ctx.save();
  ctx.scale(uiScale, uiScale);
  ctx.globalAlpha = eased;
  ctx.translate(0, slideY);

  ctx.font = '600 30px "Outfit", sans-serif';
  const titleW = ctx.measureText(lt.title).width;
  ctx.font = '400 19px "DM Sans", sans-serif';
  const subW = ctx.measureText(lt.subtitle).width;

  const contentW = Math.min(vw - 140, Math.max(320, Math.max(titleW, subW) + 56));
  const boxH = lt.subtitle.trim() ? 90 : 62;
  const x = lt.position === 'bottom-center' ? (vw - contentW) / 2 : 68;
  const y = vh - boxH - 54;

  const isAccent = lt.style === 'amber' || lt.style === 'blue';

  if (lt.style === 'minimal') {
    const grad = ctx.createLinearGradient(x, y, x, y + boxH);
    grad.addColorStop(0, 'rgba(11, 14, 20, 0.72)');
    grad.addColorStop(1, 'rgba(11, 14, 20, 0.88)');
    roundRectPath(ctx, x, y, contentW, boxH, 4);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.fillStyle = '#3B82F6';
    ctx.fillRect(x, y + boxH - 2, contentW * eased, 2);
  } else if (isAccent) {
    roundRectPath(ctx, x, y, contentW, boxH, 6);
    ctx.fillStyle = 'rgba(11, 14, 20, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#2563EB';
    roundRectPath(ctx, x + 16, y + 18, 4, boxH - 36, 2);
    ctx.fill();
  } else {
    roundRectPath(ctx, x, y, contentW, boxH, 6);
    ctx.fillStyle = 'rgba(19, 23, 32, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const textX = isAccent ? x + 32 : x + 24;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '600 30px "Outfit", sans-serif';
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(lt.title, textX, y + 14);

  if (lt.subtitle.trim()) {
    ctx.font = '400 19px "DM Sans", sans-serif';
    ctx.fillStyle = isAccent ? '#93C5FD' : '#CBD5E1';
    ctx.fillText(lt.subtitle, textX, y + 52);
  }

  ctx.restore();
}

function drawCountdown(
  ctx: CanvasRenderingContext2D,
  countdown: CountdownState,
  width: number,
  height: number,
  nowMs: number,
  ambientMotion: boolean,
  backdropSrc: string,
  cache: MediaAssetCache
) {
  if (!countdown.visible) return;
  const formatted = formatCountdown(countdown.remainingSeconds);

  const vw = 1280;
  const vh = 720;
  const uiScale = width / vw;
  ctx.save();
  if (countdown.layout === 'fullscreen') {
    drawWorshipBackdrop(ctx, backdropSrc, width, height, nowMs, ambientMotion, cache, 0.97);
    ctx.scale(uiScale, uiScale);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (countdown.title.trim()) {
      ctx.font = '600 26px "Outfit", sans-serif';
      ctx.fillStyle = '#60A5FA';
      ctx.fillText(countdown.title, vw / 2, vh * 0.34);
    }

    ctx.font = '600 148px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillText(formatted, vw / 2, vh * 0.51 + 4);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(formatted, vw / 2, vh * 0.51);

    if (countdown.subtitle.trim()) {
      ctx.font = '400 24px "DM Sans", sans-serif';
      ctx.fillStyle = 'rgba(241, 245, 249, 0.78)';
      ctx.fillText(countdown.subtitle, vw / 2, vh * 0.67);
    }
  } else {
    ctx.scale(uiScale, uiScale);
    const boxW = 248;
    const boxH = 88;
    const x = vw - boxW - 44;
    const y = 38;

    roundRectPath(ctx, x, y, boxW, boxH, 8);
    ctx.fillStyle = 'rgba(11, 14, 20, 0.86)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '500 13px "DM Sans", sans-serif';
    ctx.fillStyle = '#60A5FA';
    ctx.fillText(countdown.title || 'Service Begins In', x + boxW / 2, y + 14);

    ctx.font = '600 38px "JetBrains Mono", monospace';
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(formatted, x + boxW / 2, y + 34);
  }
  ctx.restore();
}

function drawSplitScreenComposite(
  ctx: CanvasRenderingContext2D,
  splitScreen: SplitScreenState,
  allCameras: CameraSource[],
  width: number,
  height: number,
  nowMs: number,
  ambientMotion: boolean,
  cache: MediaAssetCache
) {
  // Backdrop behind divider gaps
  ctx.fillStyle =
    splitScreen.borderStyle === 'blue'
      ? '#0E172A'
      : splitScreen.borderStyle === 'white'
      ? '#E2E8F0'
      : '#050608';
  ctx.fillRect(0, 0, width, height);

  const rects = computeSplitRects(splitScreen.layout, width, height, splitScreen.gap);
  const strokeColor =
    splitScreen.borderStyle === 'blue'
      ? 'rgba(59, 130, 246, 0.9)'
      : splitScreen.borderStyle === 'white'
      ? 'rgba(248, 250, 252, 0.92)'
      : splitScreen.borderStyle === 'dark'
      ? 'rgba(255, 255, 255, 0.16)'
      : null;

  rects.forEach((rect, idx) => {
    const slotId = splitScreen.slots[idx];
    const cam =
      (slotId ? allCameras.find((c) => c.id === slotId) : undefined) ??
      allCameras[idx % Math.max(1, allCameras.length)];

    ctx.save();
    if (rect.inset) {
      // Lightweight 1-pass drop shadow (avoids expensive Gaussian shadowBlur per frame)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(rect.x + 6, rect.y + 8, rect.w, rect.h);
      ctx.fillStyle = '#050608';
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }

    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();

    ctx.translate(rect.x, rect.y);
    drawCameraLayer(ctx, cam, rect.w, rect.h, nowMs, ambientMotion, cache, 1, splitScreen.fitMode);
    ctx.restore();

    if (strokeColor) {
      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = rect.inset ? 3 : 2;
      ctx.strokeRect(rect.x + 1, rect.y + 1, Math.max(0, rect.w - 2), Math.max(0, rect.h - 2));
      ctx.restore();
    }

    if (splitScreen.showLabels && cam) {
      const labelText = cam.label || cam.shortLabel || `Feed ${idx + 1}`;
      ctx.save();
      ctx.font = '600 14px "Outfit", sans-serif';
      const padX = 10;
      const boxW = Math.min(rect.w - 16, ctx.measureText(labelText).width + padX * 2 + 8);
      const boxH = 26;
      const lx = rect.x + 10;
      const ly = rect.y + rect.h - boxH - 10;
      roundRectPath(ctx, lx, ly, Math.max(40, boxW), boxH, 4);
      ctx.fillStyle = 'rgba(11, 14, 20, 0.82)';
      ctx.fill();
      ctx.fillStyle = '#3B82F6';
      ctx.fillRect(lx, ly, 3, boxH);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(labelText, lx + 10, ly + boxH / 2 + 0.5, Math.max(20, boxW - 18));
      ctx.restore();
    }
  });
}

function drawTransitionLayers(
  ctx: CanvasRenderingContext2D,
  primaryCamera: CameraSource | undefined,
  secondaryCamera: CameraSource | undefined,
  transitionType: TransitionType,
  p: number,
  width: number,
  height: number,
  nowMs: number,
  ambientMotion: boolean,
  cache: MediaAssetCache
) {
  if (p <= 0 || !secondaryCamera || transitionType === 'cut') {
    const active = p >= 1 && secondaryCamera ? secondaryCamera : primaryCamera;
    drawCameraLayer(ctx, active, width, height, nowMs, ambientMotion, cache, 1);
    return;
  }

  switch (transitionType) {
    case 'dissolve':
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, p);
      return;

    case 'dip':
      if (p < 0.5) {
        drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1 - p * 2);
      } else {
        drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, (p - 0.5) * 2);
      }
      return;

    case 'dip-white':
      if (p < 0.5) {
        drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
        ctx.fillStyle = `rgba(255, 255, 255, ${p * 2})`;
        ctx.fillRect(0, 0, width, height);
      } else {
        drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
        ctx.fillStyle = `rgba(255, 255, 255, ${(1 - p) * 2})`;
        ctx.fillRect(0, 0, width, height);
      }
      return;

    case 'slide-left':
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.save();
      ctx.translate(width * (1 - p), 0);
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      return;

    case 'slide-right':
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.save();
      ctx.translate(-width * (1 - p), 0);
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      return;

    case 'push-left':
      ctx.save();
      ctx.translate(-width * p, 0);
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      ctx.save();
      ctx.translate(width * (1 - p), 0);
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      return;

    case 'push-right':
      ctx.save();
      ctx.translate(width * p, 0);
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      ctx.save();
      ctx.translate(-width * (1 - p), 0);
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      return;

    case 'push-up':
      ctx.save();
      ctx.translate(0, -height * p);
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      ctx.save();
      ctx.translate(0, height * (1 - p));
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      return;

    case 'wipe-left':
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.save();
      ctx.beginPath();
      ctx.rect(width * (1 - p), 0, width * p, height);
      ctx.clip();
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      return;

    case 'wipe-right':
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width * p, height);
      ctx.clip();
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      return;

    case 'wipe-up':
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, height * (1 - p), width, height * p);
      ctx.clip();
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      return;

    case 'barn-door': {
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      const halfW = (width / 2) * p;
      ctx.save();
      ctx.beginPath();
      ctx.rect(width / 2 - halfW, 0, halfW * 2, height);
      ctx.clip();
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      return;
    }

    case 'wipe-radial': {
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      const maxR = Math.hypot(width / 2, height / 2);
      ctx.save();
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, maxR * p, 0, Math.PI * 2);
      ctx.clip();
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, 1);
      ctx.restore();
      return;
    }

    case 'zoom-in': {
      const outScale = 1 + 0.14 * p;
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(outScale, outScale);
      ctx.translate(-width / 2, -height / 2);
      drawCameraLayer(ctx, primaryCamera, width, height, nowMs, ambientMotion, cache, 1 - p);
      ctx.restore();

      const inScale = 0.84 + 0.16 * p;
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(inScale, inScale);
      ctx.translate(-width / 2, -height / 2);
      drawCameraLayer(ctx, secondaryCamera, width, height, nowMs, ambientMotion, cache, p);
      ctx.restore();
      return;
    }
  }
}

export function renderBroadcastScene(params: RenderSceneParams): void {
  const {
    ctx,
    width,
    height,
    nowMs,
    primaryCamera,
    secondaryCamera,
    transitionType,
    transitionProgress,
    ftbAlpha,
    ambientMotion,
    lyrics,
    bible,
    lowerThird,
    lowerThirdAnim,
    countdown,
    backdropSrc,
    cache,
    allCameras,
    splitScreen,
    graphicOverlayCameraIds = [],
    overlaysOnly = false,
  } = params;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, width, height);

  if (!overlaysOnly) {
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, width, height);

    if (splitScreen?.visible && allCameras && allCameras.length > 0) {
      drawSplitScreenComposite(
        ctx,
        splitScreen,
        allCameras,
        width,
        height,
        nowMs,
        ambientMotion,
        cache
      );
    } else {
      drawTransitionLayers(
        ctx,
        primaryCamera,
        secondaryCamera,
        transitionType,
        transitionProgress,
        width,
        height,
        nowMs,
        ambientMotion,
        cache
      );
    }
  }

  if (graphicOverlayCameraIds.length > 0 && allCameras) {
    drawGraphicOverlays(ctx, width, height, allCameras, graphicOverlayCameraIds, cache);
  }

  if (countdown.visible && countdown.layout === 'fullscreen') {
    drawCountdown(ctx, countdown, width, height, nowMs, ambientMotion, backdropSrc, cache);
  } else {
    drawLyricsOverlay(ctx, lyrics, width, height, nowMs, ambientMotion, backdropSrc, cache);
    drawBibleOverlay(ctx, bible, width, height, nowMs, ambientMotion, backdropSrc, cache);
    drawLowerThird(ctx, lowerThird, lowerThirdAnim, width, height);
    if (countdown.visible && countdown.layout === 'corner') {
      drawCountdown(ctx, countdown, width, height, nowMs, ambientMotion, backdropSrc, cache);
    }
  }

  if (ftbAlpha > 0.005) {
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(1, ftbAlpha)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}
