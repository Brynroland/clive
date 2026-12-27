import assert from 'node:assert/strict';
import test from 'node:test';
import { getRecordingDimensions, getRecordingFormatFromMimeType } from './recordingQuality';

test('recording resolution selects the exact landscape and portrait output dimensions', () => {
  const cases = [
    ['1920x1080', { width: 1920, height: 1080 }, { width: 1080, height: 1920 }],
    ['1280x720', { width: 1280, height: 720 }, { width: 720, height: 1280 }],
    ['854x480', { width: 854, height: 480 }, { width: 480, height: 854 }],
    ['640x360', { width: 640, height: 360 }, { width: 360, height: 640 }],
  ] as const;

  for (const [resolution, landscape, portrait] of cases) {
    assert.deepEqual(getRecordingDimensions(resolution, '16:9'), landscape);
    assert.deepEqual(getRecordingDimensions(resolution, '9:16'), portrait);
  }
});

test('recording MIME types are matched to their actual container format', () => {
  assert.equal(getRecordingFormatFromMimeType('video/mp4;codecs=avc1'), 'mp4');
  assert.equal(getRecordingFormatFromMimeType('video/x-matroska;codecs=vp8'), 'mkv');
  assert.equal(getRecordingFormatFromMimeType('video/webm;codecs=vp9'), 'webm');
  assert.equal(getRecordingFormatFromMimeType('application/octet-stream'), null);
});
