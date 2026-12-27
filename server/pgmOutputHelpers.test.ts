import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSrtOutputUrl } from '../src/utils/srtUrl.ts';
import { validatePgmOutputConfig } from './pgmOutputHelpers.ts';

const baseConfig = {
  fps: 30,
  resolution: '1280x720',
  videoBitrateKbps: 3500,
  audioBitrateKbps: 160,
  encoder: 'auto',
  preset: 'balanced',
};

test('validates RTMP targets and appends the separately supplied stream key', () => {
  const result = validatePgmOutputConfig({
    ...baseConfig,
    id: 'rtmp',
    rtmpUrl: 'rtmps://stream.example.test/live',
    streamKey: 'secure-key_123',
    preset: 'quality',
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(
    result.value.outputUrl,
    'rtmps://stream.example.test/live/secure-key_123'
  );
  assert.equal(result.value.secret, 'secure-key_123');
  assert.equal(result.value.width, 1280);
  assert.equal(result.value.preset, 'quality');
});

test('rejects RTMP URLs with embedded credentials and invalid stream keys', () => {
  const embeddedCredentials = validatePgmOutputConfig({
    ...baseConfig,
    id: 'rtmp',
    rtmpUrl: 'rtmp://user:password@stream.example.test/live',
    streamKey: 'secure-key_123',
  });
  assert.equal(embeddedCredentials.ok, false);

  const queryCredentials = validatePgmOutputConfig({
    ...baseConfig,
    id: 'rtmp',
    rtmpUrl: 'rtmp://stream.example.test/live?token=secret',
    streamKey: 'secure-key_123',
  });
  assert.equal(queryCredentials.ok, false);

  const invalidKey = validatePgmOutputConfig({
    ...baseConfig,
    id: 'rtmp',
    rtmpUrl: 'rtmp://stream.example.test/live',
    streamKey: 'bad/key',
  });
  assert.equal(invalidKey.ok, false);
});

test('builds SRT caller, listener, and rendezvous targets with bounded latency', () => {
  for (const mode of ['caller', 'listener', 'rendezvous']) {
    const result = validatePgmOutputConfig({
      ...baseConfig,
      id: 'srt',
      srtAddress: '127.0.0.1',
      srtPort: 9000,
      srtMode: mode,
      srtLatencyMs: 250,
    });
    assert.equal(result.ok, true);
    if (!result.ok) continue;
    assert.equal(
      result.value.outputUrl,
      `srt://127.0.0.1:9000?mode=${mode}&latency=250&transtype=live`
    );
  }

  const invalidLatency = validatePgmOutputConfig({
    ...baseConfig,
    id: 'srt',
    srtAddress: '127.0.0.1',
    srtPort: 9000,
    srtMode: 'caller',
    srtLatencyMs: 9000,
  });
  assert.equal(invalidLatency.ok, false);
});

test('adds encoded SRT stream IDs and encryption without exposing the passphrase as a secret', () => {
  const result = validatePgmOutputConfig({
    ...baseConfig,
    id: 'srt',
    srtAddress: '2001:db8::1',
    srtPort: 9000,
    srtMode: 'caller',
    srtLatencyMs: 200,
    srtStreamId: 'publish:camera 1',
    srtPassphrase: 'private passphrase',
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(
    result.value.outputUrl,
    'srt://[2001:db8::1]:9000?mode=caller&latency=200&transtype=live&streamid=publish%3Acamera%201&passphrase=private%20passphrase&pbkeylen=16'
  );
  assert.equal(result.value.secret, 'private passphrase');
});

test('rejects invalid SRT encryption and stream ID values', () => {
  const invalidPassphrase = validatePgmOutputConfig({
    ...baseConfig,
    id: 'srt',
    srtAddress: 'receiver.example.test',
    srtPort: 9000,
    srtMode: 'caller',
    srtLatencyMs: 200,
    srtPassphrase: 'short',
  });
  assert.equal(invalidPassphrase.ok, false);

  const invalidStreamId = validatePgmOutputConfig({
    ...baseConfig,
    id: 'srt',
    srtAddress: 'receiver.example.test',
    srtPort: 9000,
    srtMode: 'caller',
    srtLatencyMs: 200,
    srtStreamId: 'bad\nid',
  });
  assert.equal(invalidStreamId.ok, false);
});

test('builds SRT URL without embedding optional empty credentials', () => {
  assert.equal(
    buildSrtOutputUrl('receiver.example.test', 9000, 'caller', 200),
    'srt://receiver.example.test:9000?mode=caller&latency=200&transtype=live'
  );
});
