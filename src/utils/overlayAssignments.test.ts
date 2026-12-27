import assert from 'node:assert/strict';
import test from 'node:test';
import { CameraSource, OverlayButtonAssignment } from '../types/broadcast';
import { isAssignedImageOverlay } from './overlayAssignments';

const cameras: CameraSource[] = [
  { id: 'graphic', label: 'Graphic', shortLabel: 'GFX', kind: 'image' },
  { id: 'camera', label: 'Camera', shortLabel: 'CAM', kind: 'webcam' },
  { id: 'photo', label: 'Photo', shortLabel: 'PHOTO', kind: 'image' },
];
const assignments: Array<OverlayButtonAssignment | null> = [
  { kind: 'image', id: 'graphic' },
  { kind: 'lower-third', id: 'lower-third-1' },
];

test('only assigned image sources are treated as overlay previews', () => {
  assert.equal(isAssignedImageOverlay('graphic', cameras, assignments), true);
  assert.equal(isAssignedImageOverlay('photo', cameras, assignments), false);
  assert.equal(isAssignedImageOverlay('camera', cameras, assignments), false);
  assert.equal(isAssignedImageOverlay(null, cameras, assignments), false);
});
