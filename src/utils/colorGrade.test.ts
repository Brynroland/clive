import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCubeLut } from './colorGrade';

test('parses a 3D .cube LUT in red-fastest order and keeps its domain', () => {
  const lut = parseCubeLut([
    'TITLE "small test"',
    'LUT_3D_SIZE 2',
    'DOMAIN_MIN 0.1 0.2 0.3',
    'DOMAIN_MAX 1 1 1',
    '0 0 0',
    '1 0 0',
    '0 1 0',
    '1 1 0',
    '0 0 1',
    '1 0 1',
    '0 1 1',
    '1 1 1',
  ].join('\n'));

  assert.equal(lut.size, 2);
  assert.deepEqual(lut.domainMin, [0.1, 0.2, 0.3]);
  assert.deepEqual(Array.from(lut.data.slice(0, 6)), [0, 0, 0, 1, 0, 0]);
  assert.deepEqual(Array.from(lut.data.slice(-3)), [1, 1, 1]);
});

test('expands a 1D .cube LUT into a 3D lookup table', () => {
  const lut = parseCubeLut([
    'LUT_1D_SIZE 2',
    '0 0.1 0.2',
    '1 0.9 0.8',
  ].join('\n'));

  assert.equal(lut.size, 2);
  assert.deepEqual(
    Array.from(lut.data, (value) => Math.round(value * 100) / 100),
    [
      0, 0.1, 0.2,
      1, 0.1, 0.2,
      0, 0.9, 0.2,
      1, 0.9, 0.2,
      0, 0.1, 0.8,
      1, 0.1, 0.8,
      0, 0.9, 0.8,
      1, 0.9, 0.8,
    ]
  );
});

test('rejects malformed, oversized, and unsupported .cube LUTs', () => {
  assert.throws(() => parseCubeLut('LUT_3D_SIZE 2\n0 0 0'), /expected 8/);
  assert.throws(() => parseCubeLut('LUT_3D_SIZE 66'), /cannot exceed 65/);
  assert.throws(() => parseCubeLut('LUT_3D_SIZE 2\n1 2'), /Invalid .cube color entry/);
  assert.throws(() => parseCubeLut('LUT_3D_SIZE 2\nLUT_1D_INPUT_RANGE 0 1'), /Unsupported .cube directive/);
});
