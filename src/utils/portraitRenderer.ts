import {
  ActiveBibleOverlay,
  ActiveLowerThirdOverlay,
  ActiveLyricsOverlay,
  CameraSource,
  CountdownState,
  PortraitFitMode,
} from '../types/broadcast';
import { formatCountdown } from './formatters';
import { drawGraphicOverlays, MediaAssetCache } from './canvasRenderer';

export interface RenderPortraitParams {
  ctx: CanvasRenderingContext2D;
  sourceCanvas: HTMLCanvasElement;
  width: number;
  height: number;
  fitMode: PortraitFitMode;
  lyrics: ActiveLyricsOverlay;
  bible: ActiveBibleOverlay;
  lowerThird: ActiveLowerThirdOverlay;
  countdown: CountdownState;
  rawCameraCanvas?: HTMLCanvasElement | null;
  allCameras: CameraSource[];
  graphicOverlayCameraIds: string[];
  cache: MediaAssetCache;
}

let sharedBlurCanvas: HTMLCanvasElement | null = null;
function getFastBlurCanvas(): HTMLCanvasElement {
  if (!sharedBlurCanvas) {
    sharedBlurCanvas = document.createElement('canvas');
    sharedBlurCanvas.width = 48;
    sharedBlurCanvas.height = 85;
  }
  return sharedBlurCanvas;
}

function wrapVerticalText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const next = `${cur} ${words[i]}`;
      if (ctx.measureText(next).width <= maxWidth) {
        cur = next;
      } else {
        lines.push(cur);
        cur = words[i];
      }
    }
    lines.push(cur);
  }
  return lines;
}

function roundRect(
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

export function renderPortraitScene(params: RenderPortraitParams): void {
  const {
    ctx,
    sourceCanvas,
    rawCameraCanvas,
    width,
    height,
    fitMode,
    lyrics,
    bible,
    lowerThird,
    countdown,
    allCameras,
    graphicOverlayCameraIds,
    cache,
  } = params;

  const baseFrame = rawCameraCanvas || sourceCanvas;
  const sw = baseFrame.width;
  const sh = baseFrame.height;
  if (!sw || !sh) return;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#07090D';
  ctx.fillRect(0, 0, width, height);

  const srcRatio = sw / sh;
  const dstRatio = width / height;

  if (fitMode === 'cover') {
    // Center crop to fill 9:16 completely (TikTok native look)
    const drawH = height;
    const drawW = drawH * srcRatio;
    const ox = (width - drawW) / 2;
    ctx.drawImage(baseFrame, ox, 0, drawW, drawH);
  } else if (fitMode === 'blur-fit') {
    // Fast GPU-free downscale/upscale blur fill (avoids expensive ctx.filter Gaussian blur on low-spec PCs)
    const blurCanvas = getFastBlurCanvas();
    const bw = blurCanvas.width;
    const bh = blurCanvas.height;
    const bCtx = blurCanvas.getContext('2d');
    if (bCtx) {
      bCtx.imageSmoothingEnabled = true;
      bCtx.clearRect(0, 0, bw, bh);
      const bScaleH = bh * 1.1;
      const bScaleW = bScaleH * srcRatio;
      bCtx.drawImage(baseFrame, (bw - bScaleW) / 2, (bh - bScaleH) / 2, bScaleW, bScaleH);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(blurCanvas, 0, 0, width, height);
      ctx.fillStyle = 'rgba(7, 9, 13, 0.55)';
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    const fgW = width;
    const fgH = fgW / srcRatio;
    const fgY = (height - fgH) / 2;
    ctx.drawImage(baseFrame, 0, fgY, fgW, fgH);
  } else {
    // Contain inside dark letterbox
    let drawW = width;
    let drawH = width / srcRatio;
    if (srcRatio < dstRatio) {
      drawH = height;
      drawW = height * srcRatio;
    }
    ctx.drawImage(baseFrame, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
  }

  drawGraphicOverlays(ctx, width, height, allCameras, graphicOverlayCameraIds, cache, true);

  // Scale overlay coordinates proportionally so 1080×1920 Full HD renders razor-sharp
  // typography identical in layout to 720×1280.
  const vw = 720;
  const vh = 1280;
  const uiScale = width / vw;
  const drawCrispShadowText = (text: string, x: number, y: number, fill: string, offsetY = 2) => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillText(text, x, y + offsetY);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  };

  // Render crisp vertical-friendly overlays so text never clips on TikTok 9:16!
  if (countdown.visible) {
    ctx.save();
    ctx.scale(uiScale, uiScale);
    if (countdown.layout === 'fullscreen') {
      ctx.fillStyle = 'rgba(7, 9, 13, 0.72)';
      ctx.fillRect(0, 0, vw, vh);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '600 28px "Outfit", sans-serif';
      ctx.fillStyle = '#60A5FA';
      const titleLines = wrapVerticalText(ctx, countdown.title || 'Service Begins In', vw - 90);
      titleLines.forEach((line, i) => ctx.fillText(line, vw / 2, vh * 0.36 + i * 36));
      ctx.font = '600 112px "JetBrains Mono", monospace';
      drawCrispShadowText(formatCountdown(countdown.remainingSeconds), vw / 2, vh * 0.5, '#F8FAFC', 4);
      if (countdown.subtitle) {
        ctx.font = '400 24px "DM Sans", sans-serif';
        ctx.fillStyle = 'rgba(241, 245, 249, 0.8)';
        const subLines = wrapVerticalText(ctx, countdown.subtitle, vw - 100);
        subLines.forEach((line, i) => ctx.fillText(line, vw / 2, vh * 0.63 + i * 34));
      }
    } else {
      const boxW = 240;
      const boxH = 88;
      const x = (vw - boxW) / 2;
      const y = 72;
      roundRect(ctx, x, y, boxW, boxH, 10);
      ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.font = '500 14px "DM Sans", sans-serif';
      ctx.fillStyle = '#60A5FA';
      ctx.fillText(countdown.title || 'Starts In', vw / 2, y + 14);
      ctx.font = '600 36px "JetBrains Mono", monospace';
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(formatCountdown(countdown.remainingSeconds), vw / 2, y + 36);
    }
    ctx.restore();
    return;
  }

  // Lyrics overlay tuned for 9:16 mobile safe zone (keeps bottom clear of TikTok chat/icons)
  if (lyrics.visible && lyrics.text.trim()) {
    ctx.save();
    ctx.scale(uiScale, uiScale);
    if (lyrics.layout === 'fullscreen') {
      ctx.fillStyle = 'rgba(7, 9, 13, 0.72)';
      ctx.fillRect(0, 0, vw, vh);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '600 42px "Outfit", sans-serif';
      const lines = wrapVerticalText(ctx, lyrics.text, vw - 96);
      const lh = 56;
      const startY = (vh - lines.length * lh) / 2 + lh / 2;
      lines.forEach((l, i) => drawCrispShadowText(l, vw / 2, startY + i * lh, '#FFFFFF', 3));
    } else {
      const grad = ctx.createLinearGradient(0, vh * 0.62, 0, vh);
      grad.addColorStop(0, 'rgba(7,9,13,0)');
      grad.addColorStop(0.5, 'rgba(7,9,13,0.78)');
      grad.addColorStop(1, 'rgba(7,9,13,0.92)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, vh * 0.62, vw, vh * 0.38);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.font = '600 32px "Outfit", sans-serif';
      const lines = wrapVerticalText(ctx, lyrics.text, vw - 84).slice(0, 5);
      const lh = 42;
      const bottomSafe = 210;
      lines.forEach((l, i) => {
        drawCrispShadowText(l, vw / 2, vh - bottomSafe - (lines.length - 1 - i) * lh, '#FFFFFF', 2);
      });
    }
    ctx.restore();
  }

  // Bible verse overlay using the lyrics fade style tuned for 9:16 mobile safe zone
  if (bible.visible && bible.text.trim()) {
    const verseText = bible.text.trim();
    const referenceLabel = [bible.reference, bible.translation].filter(Boolean).join(' · ');

    ctx.save();
    ctx.scale(uiScale, uiScale);
    if (bible.layout === 'fullscreen') {
      ctx.fillStyle = 'rgba(7, 9, 13, 0.72)';
      ctx.fillRect(0, 0, vw, vh);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const fontPx = verseText.length > 220 ? 30 : verseText.length > 120 ? 34 : 40;
      ctx.font = `600 ${fontPx}px "Outfit", sans-serif`;
      const lines = wrapVerticalText(ctx, `“${verseText}”`, vw - 96);
      const lh = Math.round(fontPx * 1.36);
      const startY = (vh - lines.length * lh) / 2 + lh / 2 - 16;

      lines.forEach((l, i) => drawCrispShadowText(l, vw / 2, startY + i * lh, '#FFFFFF', 3));

      if (referenceLabel) {
        ctx.font = '500 20px "DM Sans", sans-serif';
        ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
        ctx.fillText(referenceLabel, vw / 2, Math.min(vh - 140, startY + lines.length * lh + 26));
      }
    } else {
      const fontPx = verseText.length > 220 ? 24 : verseText.length > 130 ? 27 : 31;
      ctx.font = `600 ${fontPx}px "Outfit", sans-serif`;
      const lines = wrapVerticalText(ctx, verseText, vw - 84).slice(0, 7);
      const lh = Math.round(fontPx * 1.32);
      const bottomSafe = referenceLabel ? 224 : 210;
      const topTextY = vh - bottomSafe - lines.length * lh;

      const fadeTop = Math.max(vh * 0.42, Math.min(vh * 0.62, topTextY - 120));
      const grad = ctx.createLinearGradient(0, fadeTop, 0, vh);
      grad.addColorStop(0, 'rgba(7,9,13,0)');
      grad.addColorStop(0.5, 'rgba(7,9,13,0.78)');
      grad.addColorStop(1, 'rgba(7,9,13,0.92)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, fadeTop, vw, vh - fadeTop);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      lines.forEach((l, i) => {
        drawCrispShadowText(l, vw / 2, vh - bottomSafe - (lines.length - 1 - i) * lh, '#FFFFFF', 2);
      });

      if (referenceLabel) {
        ctx.font = '500 18px "DM Sans", sans-serif';
        drawCrispShadowText(referenceLabel, vw / 2, vh - 188, 'rgba(241, 245, 249, 0.75)', 1.5);
      }
    }
    ctx.restore();
  }

  // Lower third tuned above TikTok mobile UI overlay area
  if (lowerThird.visible && (lowerThird.title.trim() || lowerThird.subtitle.trim())) {
    ctx.save();
    ctx.scale(uiScale, uiScale);
    const isAccent = lowerThird.style === 'amber' || lowerThird.style === 'blue';
    const boxW = vw - 76;
    const boxH = lowerThird.subtitle.trim() ? 98 : 66;
    const x = 38;
    const y = vh - boxH - 140;
    roundRect(ctx, x, y, boxW, boxH, 10);
    ctx.fillStyle = 'rgba(11, 14, 20, 0.9)';
    ctx.fill();
    ctx.strokeStyle = isAccent
      ? 'rgba(59, 130, 246, 0.55)'
      : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (isAccent) {
      ctx.fillStyle = '#2563EB';
      roundRect(ctx, x + 16, y + 18, 5, boxH - 36, 2);
      ctx.fill();
    }

    const tx = isAccent ? x + 34 : x + 24;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 28px "Outfit", sans-serif';
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(lowerThird.title, tx, y + 16, boxW - 56);

    if (lowerThird.subtitle.trim()) {
      ctx.font = '400 20px "DM Sans", sans-serif';
      ctx.fillStyle = isAccent ? '#93C5FD' : '#CBD5E1';
      ctx.fillText(lowerThird.subtitle, tx, y + 54, boxW - 56);
    }
    ctx.restore();
  }
}
