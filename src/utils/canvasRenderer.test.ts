import assert from 'node:assert/strict';
import test from 'node:test';
import { CameraSource } from '../types/broadcast';
import { getGraphicOverlayRect, pauseInactiveFileVideos } from './canvasRenderer';

const graphic: CameraSource = {
  id: 'graphic',
  label: 'Graphic',
  shortLabel: 'GFX',
  kind: 'image',
  src: 'graphic.png',
  overlayScale: 2,
  overlayX: 1,
  overlayY: 1,
};
const landscapeImage = { naturalWidth: 1920, naturalHeight: 1080 };

test('graphic overlays adapt to portrait output and stay fully inside its frame', () => {
  const landscape = getGraphicOverlayRect(graphic, landscapeImage, 1920, 1080);
  const portrait = getGraphicOverlayRect(graphic, landscapeImage, 1080, 1920, true);

  assert.deepEqual(landscape, { x: 0, y: 0, width: 3840, height: 2160 });
  assert.deepEqual(portrait, { x: 0, y: 1312.5, width: 1080, height: 607.5 });
  assert.ok(portrait);
  assert.ok(portrait.x >= 0 && portrait.y >= 0);
  assert.ok(portrait.x + portrait.width <= 1080);
  assert.ok(portrait.y + portrait.height <= 1920);
});

test('pauses cached video inputs when they are not active in preview or program', () => {
  const makeVideo = (paused: boolean) => ({
    paused,
    dataset: {} as Record<string, string>,
    pause() {
      this.paused = true;
    },
  });
  const activeVideo = makeVideo(false);
  const inactiveVideo = makeVideo(false);
  const manuallyPausedVideo = makeVideo(true);
  const image: CameraSource = {
    id: 'image',
    label: 'Image',
    shortLabel: 'IMG',
    kind: 'image',
    src: 'image.png',
  };
  const cameras: CameraSource[] = [
    { ...image, id: 'active', kind: 'video', src: 'active.mp4' },
    { ...image, id: 'inactive', kind: 'video', src: 'inactive.mp4' },
    { ...image, id: 'manually-paused', kind: 'video', src: 'paused.mp4' },
    image,
  ];

  pauseInactiveFileVideos(
    cameras,
    new Set(['active']),
    new Map([
      ['active', activeVideo],
      ['inactive', inactiveVideo],
      ['manually-paused', manuallyPausedVideo],
      ['image', makeVideo(false)],
    ])
  );

  assert.equal(activeVideo.paused, false);
  assert.equal(inactiveVideo.paused, true);
  assert.equal(inactiveVideo.dataset.mixerInactivePaused, 'true');
  assert.equal(manuallyPausedVideo.dataset.mixerInactivePaused, undefined);
});
