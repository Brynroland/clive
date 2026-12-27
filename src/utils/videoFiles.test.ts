import assert from 'node:assert/strict';
import test from 'node:test';
import { isSupportedVideoFile } from './videoFiles';

test('recognizes common broadcast container and codec filename formats', () => {
  for (const name of [
    'LG-OLED-4K-HDR-60.mkv',
    'film.MOV',
    'camera.M2TS',
    'archive.MXF',
    'clip.HEVC',
    'old-video.WMV',
    'transport.ts',
  ]) {
    assert.equal(
      isSupportedVideoFile({ name, type: '' } as File),
      true,
      `${name} should be accepted`
    );
  }
});

test('accepts files whose MIME type identifies a video', () => {
  assert.equal(
    isSupportedVideoFile({ name: 'unknown-container', type: 'video/x-custom' } as File),
    true
  );
});
