import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { describe, it } from 'node:test';
import { OutputPipeline } from '../encoding/OutputPipeline.ts';
import { MultiDestinationManager } from './MultiDestinationManager.ts';
import { ReconnectionManager } from './ReconnectionManager.ts';
import { redactSecrets } from './StreamEventManager.ts';
import { StreamKeyManager } from './StreamKeyManager.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

describe('Phase 5 Professional Live Streaming Engine', () => {
  it('encrypts stream keys at rest with AES-256-GCM, masks readouts, and never leaks plaintext into files or logs', () => {
    const dir = makeTempDir('brynetic-p5-sec-');
    const vaultPath = path.join(dir, 'keys.enc.json');
    const secretKey = 'live_super_secret_church_key_99482';

    try {
      const km = new StreamKeyManager({
        storagePath: vaultPath,
        secretEnv: 'test-only-vault-passphrase',
      });
      const meta = km.setKey('dst-youtube', secretKey);
      assert.equal(meta.hasKey, true);
      assert.equal(meta.masked, '••••••••9482');
      assert.equal(km.getKey('dst-youtube'), secretKey);

      const rawDisk = fs.readFileSync(vaultPath, 'utf8');
      assert.equal(rawDisk.includes(secretKey), false, 'Plaintext stream key must NEVER appear on disk');

      // Reload from disk with same secret
      const km2 = new StreamKeyManager({
        storagePath: vaultPath,
        secretEnv: 'test-only-vault-passphrase',
      });
      assert.equal(km2.getKey('dst-youtube'), secretKey);

      // Redaction check
      const redacted = redactSecrets(
        `Failed pushing to rtmps://a.rtmps.youtube.com/live2/${secretKey} with key=${secretKey} Bearer abc.def.ghi`,
        [secretKey]
      );
      assert.equal(redacted.includes(secretKey), false);
      assert.equal(redacted.includes('abc.def.ghi'), false);
      assert.match(redacted, /\[REDACTED\]/);

      // Delete key
      assert.equal(km2.deleteKey('dst-youtube'), true);
      assert.equal(km2.getKey('dst-youtube'), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports platform CRUD, duplicate without copying secret keys, and enforces platform bitrate/codec limits', () => {
    const dir = makeTempDir('brynetic-p5-plat-');
    try {
      const outPipe = new OutputPipeline({ recordingsDir: dir });
      const engine = new MultiDestinationManager({ outputPipeline: outPipe });
      const list = engine.platforms.list();
      assert.ok(list.length >= 4);

      const fb = list.find((d) => d.platform === 'facebook');
      assert.ok(fb);
      engine.keys.setKey(fb.id, 'FB-TEST-KEY-123456');

      const copy = engine.platforms.duplicate(fb.id);
      assert.notEqual(copy.id, fb.id);
      assert.equal(copy.hasStreamKey, false, 'Duplicate must not clone stream key silently');
      assert.equal(copy.enabled, false);

      // Validate platform limits (Facebook rejects AV1 / > 9000 kbps)
      const limits = engine.platforms.getPlatformLimits('facebook');
      const badProfile = { ...fb.profile, videoCodec: 'av1' as const, videoBitrateKbps: 15000 };
      const check = engine.profiles.validateAgainstPlatform(badProfile, limits);
      assert.equal(check.ok, false);
      assert.ok(check.errors.length >= 2);

      // Multi-destination packet sharing eligibility
      const d1 = engine.platforms.create({ name: 'YT 1', platform: 'youtube', profileId: '1080p30' });
      const d2 = engine.platforms.create({ name: 'Custom Same', platform: 'custom-rtmp', profileId: '1080p30' });
      const d3 = engine.platforms.create({ name: 'Custom Diff', platform: 'custom-rtmp', profileId: '720p30' });
      assert.equal(engine.canShareEncodedPackets(d1, d2), true);
      assert.equal(engine.canShareEncodedPackets(d1, d3), false);

      assert.equal(engine.platforms.remove(copy.id), true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates RTMPS TLS certificates strictly and rejects untrusted self-signed certificates', async () => {
    const dir = makeTempDir('brynetic-p5-tls-');
    const keyPath = path.join(dir, 'server.key');
    const certPath = path.join(dir, 'server.crt');

    try {
      // Generate temporary self-signed TLS certificate using openssl
      execFileSync('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', keyPath, '-out', certPath,
        '-days', '1', '-subj', '/CN=127.0.0.1',
        '-addext', 'subjectAltName=IP:127.0.0.1',
      ]);

      const port = await getFreePort();
      const server = tls.createServer({
        key: fs.readFileSync(keyPath),
        cert: fs.readFileSync(certPath),
      });
      await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));

      try {
        const outPipe = new OutputPipeline({ recordingsDir: dir });
        const engine = new MultiDestinationManager({ outputPipeline: outPipe });

        // 1) Default probe MUST REJECT untrusted self-signed certificate
        const rejected = await engine.rtmps.testConnection(`rtmps://127.0.0.1:${port}/live`, 3000);
        assert.equal(rejected.ok, false, 'Untrusted self-signed cert must be rejected');
        assert.equal(rejected.tlsVerified, false);

        // 2) Explicit trusted CA probe MUST SUCCEED and return real TLS metadata
        const trusted = await engine.rtmps.testConnection(`rtmps://127.0.0.1:${port}/live`, 3000, {
          ca: fs.readFileSync(certPath),
        });
        assert.equal(trusted.ok, true, `Trusted CA TLS handshake failed: ${trusted.error}`);
        assert.equal(trusted.tlsVerified, true);
        assert.ok(trusted.tlsProtocol?.startsWith('TLSv'));
        assert.ok(typeof trusted.latencyMs === 'number');
        console.log('[P5 RTMPS Probe]', { rejectedError: rejected.error, trusted });
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('streams real encoded H.264/AAC FLV over local RTMP independently of Phase 4 recording and cleans up PIDs', async () => {
    const dir = makeTempDir('brynetic-p5-rtmp-');
    const sourcePath = path.join(dir, 'source.mkv');
    const receivedFlv = path.join(dir, 'received.flv');
    const recMkv = path.join(dir, 'independent_rec.mkv');

    try {
      // Generate real 2s 48kHz audio + testsrc2 video clip
      execFileSync('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=2',
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2',
        '-ac', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        '-c:a', 'pcm_s16le', sourcePath,
      ]);

      const port = await getFreePort();
      const listener = spawn(
        'ffmpeg',
        ['-y', '-hide_banner', '-loglevel', 'error', '-listen', '1', '-f', 'flv', '-i', `rtmp://127.0.0.1:${port}/live`, '-c', 'copy', receivedFlv],
        { shell: false, stdio: ['ignore', 'ignore', 'pipe'] }
      );
      // Wait briefly for RTMP listener socket to bind
      await new Promise((r) => setTimeout(r, 300));

      const outPipe = new OutputPipeline({ recordingsDir: dir });
      await outPipe.detector.detectAll();
      const engine = new MultiDestinationManager({ outputPipeline: outPipe });

      const dest = engine.platforms.create({
        name: 'Local RTMP Test',
        platform: 'custom-rtmp',
        protocol: 'rtmp',
        serverUrl: `rtmp://127.0.0.1:${port}/live`,
        streamKey: 'test_secret_stream_key_888',
        profileId: '720p30',
        profile: { width: 640, height: 360, fps: 30, videoBitrateKbps: 1500, audioBitrateKbps: 128 },
        reconnection: { enabled: false, maxRetries: 0, baseDelayMs: 200, maxDelayMs: 1000, connectionTimeoutMs: 5000 },
      });

      // Start BOTH real Phase 4 recording AND real Phase 5 RTMP stream simultaneously
      await outPipe.startPipeline(
        {
          id: 'program-recording',
          label: 'Independent Rec',
          kind: 'recording',
          container: 'mkv',
          outputTarget: recMkv,
          video: {
            codec: 'h264',
            requestedEncoder: 'auto',
            preset: 'performance',
            width: 640,
            height: 360,
            fps: 30,
            rateControl: 'crf',
            bitrateKbps: 1500,
            qualityLevel: 24,
            keyframeIntervalSeconds: 2,
            profile: 'main',
            bFrames: 0,
            lookahead: false,
            lookaheadFrames: 0,
            multipass: false,
            pixelFormat: 'yuv420p',
            colorSpace: 'bt709',
            colorRange: 'tv',
          },
          audioTracks: [{ trackIndex: 1, label: 'Master', sourceBus: 'master', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 128 }],
        },
        { inputPath: sourcePath }
      );

      // First verify real TCP probe against the listener port using a reusable net server
      const probePort = await getFreePort();
      const probeSrv = net.createServer((s) => s.destroy());
      await new Promise<void>((r) => probeSrv.listen(probePort, '127.0.0.1', r));
      const tcpProbe = await engine.rtmp.testConnection(`rtmp://127.0.0.1:${probePort}/live`, 3000);
      await new Promise<void>((r) => probeSrv.close(() => r()));
      assert.equal(tcpProbe.ok, true, `TCP probe failed: ${tcpProbe.error}`);
      assert.ok(typeof tcpProbe.latencyMs === 'number');

      // Start real single-shot RTMP push (skipProbe prevents consuming ffmpeg -listen 1 socket)
      await engine.startDestination(dest.id, { inputPath: sourcePath, realtime: false, skipProbe: true });

      // Wait for listener to close after receiving stream
      const listenerExit = await new Promise<number | null>((resolve) => {
        const timer = setTimeout(() => {
          try {
            listener.kill('SIGTERM');
          } catch {}
          resolve(null);
        }, 8000);
        listener.on('close', (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      });

      // Verify independent recording finished cleanly even after stream ends/stops
      const recExit = await outPipe.waitForExit('program-recording');
      assert.equal(recExit.code, 0, 'Recording must complete independently of streaming');
      assert.ok(fs.existsSync(recMkv) && fs.statSync(recMkv).size > 1000);

      // Verify received FLV bytes via ffprobe
      assert.ok(fs.existsSync(receivedFlv) && fs.statSync(receivedFlv).size > 1000, `Received FLV missing/empty (listener exit ${listenerExit})`);
      const probeOut = execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-print_format', 'json', receivedFlv], { encoding: 'utf8' });
      const parsed = JSON.parse(probeOut) as { streams: Array<{ codec_type: string; codec_name: string; sample_rate?: string }>; format: { duration?: string } };
      const vStream = parsed.streams.find((s) => s.codec_type === 'video');
      const aStream = parsed.streams.find((s) => s.codec_type === 'audio');
      assert.equal(vStream?.codec_name, 'h264');
      assert.equal(aStream?.codec_name, 'aac');
      assert.equal(aStream?.sample_rate, '48000');

      // Confirm zero plaintext key leakage in event log
      const eventsText = JSON.stringify(engine.events.list(100));
      assert.equal(eventsText.includes('test_secret_stream_key_888'), false, 'Stream key must never appear in events');

      await engine.stopAll();
      await outPipe.stopAll();
      assert.equal(engine.getActivePids().length, 0);
      assert.equal(outPipe.getActivePids().length, 0);

      console.log('[P5 RTMP E2E]', {
        receivedFlvBytes: fs.statSync(receivedFlv).size,
        durationSec: Number(parsed.format.duration || 0),
        videoCodec: vStream?.codec_name,
        audioCodec: aStream?.codec_name,
        sampleRate: aStream?.sample_rate,
        independentRecBytes: fs.statSync(recMkv).size,
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('schedules exponential-backoff reconnection and cancels cleanly on manual stop', async () => {
    const rc = new ReconnectionManager({
      enabled: true,
      maxRetries: 3,
      baseDelayMs: 50,
      maxDelayMs: 500,
      connectionTimeoutMs: 2000,
    });
    assert.equal(rc.computeDelayMs(1), 50);
    assert.equal(rc.computeDelayMs(2), 100);
    assert.equal(rc.computeDelayMs(3), 200);

    let fired = 0;
    const s1 = rc.schedule(() => {
      fired += 1;
    });
    assert.equal(s1.scheduled, true);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(fired, 1);

    // Cancellation prevents firing
    const s2 = rc.schedule(() => {
      fired += 1;
    });
    assert.equal(s2.scheduled, true);
    rc.cancel();
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(fired, 1);
  });
});
