import express from 'express';
import type { MediaEngine } from './MediaEngine.ts';
import type { CaptureBackend, EncoderFamily, TransitionMode } from './types.ts';

const ALLOWED_BACKENDS = new Set<CaptureBackend>([
  'dshow',
  'mediafoundation',
  'v4l2',
  'avfoundation',
  'wasapi',
  'pulse',
  'alsa',
]);

const ALLOWED_ENCODERS = new Set<'auto' | EncoderFamily>(['auto', 'nvenc', 'qsv', 'amf', 'x264']);

export function createMediaEngineRouter(engine: MediaEngine): express.Router {
  const router = express.Router();

  router.get('/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.getStatus());
  });

  router.get('/performance', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.performance.sample());
  });

  router.get('/devices', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      devices: engine.devices.getDevices(),
      scanning: engine.devices.isScanning(),
      lastScannedAt: engine.devices.getLastScannedAt(),
      lastError: engine.devices.getLastError(),
    });
  });

  router.post('/devices/refresh', async (_req, res) => {
    try {
      const devices = await engine.devices.refreshDevices();
      res.json({
        devices,
        lastScannedAt: engine.devices.getLastScannedAt(),
        lastError: engine.devices.getLastError(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Device scan failed.' });
    }
  });

  router.post('/devices/probe', async (req, res) => {
    const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
    if (!deviceId || deviceId.length > 256) {
      res.status(400).json({ error: 'Valid deviceId is required.' });
      return;
    }
    const modes = await engine.devices.probeDeviceModes(deviceId);
    res.json({ deviceId, modes });
  });

  router.get('/encoders', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      availability: engine.encoders.getAvailability(),
      sessions: engine.encoders.listActiveSessions(),
    });
  });

  router.post('/encoders/refresh', async (_req, res) => {
    const availability = await engine.encoders.detectEncoders();
    res.json({ availability });
  });

  router.get('/inputs', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ inputs: engine.inputs.listInputs() });
  });

  router.post('/inputs/connect', async (req, res) => {
    const body = req.body ?? {};
    const id = typeof body.id === 'string' ? body.id.trim().slice(0, 128) : '';
    const label = typeof body.label === 'string' ? body.label.trim().slice(0, 128) : id;
    const kind = body.kind === 'audio-input' ? 'audio-input' : body.kind === 'video' ? 'video' : null;
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim().slice(0, 256) : '';
    const deviceName = typeof body.deviceName === 'string' ? body.deviceName.trim().slice(0, 256) : '';
    const backend = typeof body.backend === 'string' ? (body.backend as CaptureBackend) : null;

    if (!id || !kind || !deviceId || !deviceName || !backend || !ALLOWED_BACKENDS.has(backend)) {
      res.status(400).json({ error: 'Invalid input connection parameters.' });
      return;
    }

    const width = Number.isFinite(Number(body.width)) ? Math.max(160, Math.min(3840, Number(body.width))) : undefined;
    const height = Number.isFinite(Number(body.height)) ? Math.max(90, Math.min(2160, Number(body.height))) : undefined;
    const fps = Number.isFinite(Number(body.fps)) ? Math.max(1, Math.min(120, Number(body.fps))) : undefined;
    const pixelFormat =
      typeof body.pixelFormat === 'string' && /^[a-z0-9_]{2,20}$/i.test(body.pixelFormat)
        ? body.pixelFormat
        : undefined;

    const input = await engine.inputs.connectInput({
      id,
      label,
      kind,
      deviceId,
      deviceName,
      backend,
      width,
      height,
      fps,
      pixelFormat,
    });
    res.json({ input });
  });

  router.post('/inputs/disconnect', async (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    if (!id || id.length > 128) {
      res.status(400).json({ error: 'Valid input id is required.' });
      return;
    }
    const ok = await engine.inputs.disconnectInput(id);
    res.json({ ok });
  });

  router.get('/scenes', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      scenes: engine.scenes.listScenes(),
      previewSceneId: engine.preview.getActiveSceneId(),
      programSceneId: engine.program.getActiveSceneId(),
      transition: engine.program.getTransitionState(),
    });
  });

  router.post('/preview/select', (req, res) => {
    const sceneId = typeof req.body?.sceneId === 'string' ? req.body.sceneId.trim() : '';
    if (!sceneId || !engine.scenes.getScene(sceneId)) {
      res.status(400).json({ error: 'Scene not found.' });
      return;
    }
    const activeSceneId = engine.preview.setActiveSceneId(sceneId);
    res.json({ previewSceneId: activeSceneId });
  });

  router.post('/program/cut', (_req, res) => {
    res.json(engine.cutPreviewToProgram());
  });

  router.post('/program/transition', (req, res) => {
    const type: TransitionMode = req.body?.type === 'cut' ? 'cut' : 'fade';
    const durationMs = Number.isFinite(Number(req.body?.durationMs))
      ? Math.max(50, Math.min(10_000, Number(req.body.durationMs)))
      : 600;
    const transition = engine.transitionPreviewToProgram(type, durationMs);
    res.json({ transition });
  });

  router.get('/recording/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.recording.getStatus());
  });

  router.post('/recording/start', async (req, res) => {
    const body = req.body ?? {};
    const format = body.format === 'mp4' ? 'mp4' : 'mkv';
    const requestedEncoder =
      typeof body.encoder === 'string' && ALLOWED_ENCODERS.has(body.encoder as 'auto' | EncoderFamily)
        ? (body.encoder as 'auto' | EncoderFamily)
        : 'auto';
    const width = Number.isFinite(Number(body.width)) ? Math.max(320, Math.min(3840, Number(body.width))) : 1920;
    const height = Number.isFinite(Number(body.height)) ? Math.max(180, Math.min(2160, Number(body.height))) : 1080;
    const fps = Number(body.fps) === 60 ? 60 : 30;
    const filePrefix = typeof body.filePrefix === 'string' ? body.filePrefix.slice(0, 64) : undefined;
    const audioBitrateKbps = Number.isFinite(Number(body.audioBitrateKbps))
      ? Math.max(64, Math.min(320, Number(body.audioBitrateKbps)))
      : 160;

    try {
      const status = await engine.recording.startRecording({
        format,
        encoder: requestedEncoder,
        width,
        height,
        fps,
        filePrefix,
        audioBitrateKbps,
      });
      res.json({ status });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Could not start recording.' });
    }
  });

  router.post('/recording/stop', async (_req, res) => {
    const result = await engine.recording.stopRecording();
    res.json(result);
  });

  // --- Phase 2 Persistent Source Registry & Shared Capture Routes ---
  router.get('/catalog', (_req, res) => {
    res.json({ catalog: engine.sources.getCatalog() });
  });

  router.get('/sources', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ sources: engine.sources.list() });
  });

  router.post('/sources', (req, res) => {
    try {
      const source = engine.sources.create(req.body ?? {});
      res.status(201).json({ source });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid source configuration.' });
    }
  });

  router.patch('/sources/:id', (req, res) => {
    try {
      const source = engine.sources.update(req.params.id, req.body ?? {});
      res.json({ source });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update source.' });
    }
  });

  router.delete('/sources/:id', async (req, res) => {
    const ok = await engine.sources.remove(req.params.id);
    res.status(ok ? 200 : 404).json({ ok });
  });

  router.post('/sources/:id/duplicate', (req, res) => {
    try {
      const source = engine.sources.duplicate(req.params.id);
      res.status(201).json({ source });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Source not found.' });
    }
  });

  router.post('/sources/:id/connect', async (req, res) => {
    try {
      const source = await engine.sources.connect(req.params.id);
      res.json({ source });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Source not found.' });
    }
  });

  router.post('/sources/:id/disconnect', async (req, res) => {
    try {
      const source = await engine.sources.disconnect(req.params.id);
      res.json({ source });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Source not found.' });
    }
  });

  router.post('/sources/:id/reconnect', async (req, res) => {
    try {
      const source = await engine.sources.reconnect(req.params.id);
      res.json({ source });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Source not found.' });
    }
  });

  router.post('/sources/reorder', (req, res) => {
    const ids = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.filter((v: unknown): v is string => typeof v === 'string')
      : [];
    res.json({ sources: engine.sources.reorder(ids) });
  });

  router.post('/sources/:id/attach-scene', (req, res) => {
    const sceneId = typeof req.body?.sceneId === 'string' ? req.body.sceneId.trim() : '';
    if (!sceneId) {
      res.status(400).json({ error: 'Valid sceneId is required.' });
      return;
    }
    try {
      const source = engine.sources.attachToScene(req.params.id, sceneId, {
        visible: typeof req.body?.visible === 'boolean' ? req.body.visible : undefined,
        transform: req.body?.transform,
      });
      res.json({ source });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not attach source to scene.' });
    }
  });

  router.post('/sources/:id/detach-scene', (req, res) => {
    const sceneId = typeof req.body?.sceneId === 'string' ? req.body.sceneId.trim() : '';
    if (!sceneId) {
      res.status(400).json({ error: 'Valid sceneId is required.' });
      return;
    }
    try {
      const source = engine.sources.detachFromScene(req.params.id, sceneId);
      res.json({ source });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not detach source from scene.' });
    }
  });

  // --- Phase 3 Headless Audio Mixer & DSP Routes ---
  router.get('/audio/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.audioMixer.getSnapshot());
  });

  router.get('/audio/backends', (_req, res) => {
    res.json({ backends: engine.audioMixer.devices.evaluateBackends() });
  });

  router.post('/audio/channels', (req, res) => {
    try {
      const channel = engine.audioMixer.addChannel(req.body ?? {});
      res.status(201).json({ channel });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid audio channel.' });
    }
  });

  router.patch('/audio/channels/:id', (req, res) => {
    try {
      const channel = engine.audioMixer.updateChannel(req.params.id, req.body ?? {});
      res.json({ channel });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update audio channel.' });
    }
  });

  router.delete('/audio/channels/:id', (req, res) => {
    const ok = engine.audioMixer.removeChannel(req.params.id);
    res.status(ok ? 200 : 404).json({ ok });
  });

  router.post('/audio/channels/:id/enhance', (req, res) => {
    const preset =
      req.body?.preset === 'studio'
        ? 'studio'
        : req.body?.preset === 'natural'
        ? 'natural'
        : 'broadcast';
    try {
      const result = engine.audioMixer.enhanceVoice(req.params.id, preset);
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Audio channel not found.' });
    }
  });

  router.patch('/audio/buses/:id', (req, res) => {
    const busId = req.params.id as 'master' | 'mic' | 'music' | 'media' | 'aux1' | 'aux2';
    try {
      if (req.body?.volumeDb !== undefined) {
        engine.audioMixer.buses.setVolumeDb(busId, Number(req.body.volumeDb));
      }
      if (req.body?.muted !== undefined) {
        engine.audioMixer.buses.setMuted(busId, Boolean(req.body.muted));
      }
      if (Array.isArray(req.body?.outputTargets)) {
        engine.audioMixer.routing.setBusOutputs(busId, req.body.outputTargets);
      }
      if (Array.isArray(req.body?.feedsBuses)) {
        engine.audioMixer.buses.setBusFeeds(busId, req.body.feedsBuses);
      }
      if (Array.isArray(req.body?.filters)) {
        engine.audioMixer.buses.setFilters(busId, req.body.filters);
      }
      res.json({ bus: engine.audioMixer.buses.get(busId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid bus update.' });
    }
  });

  router.put('/audio/routing/:channelId', (req, res) => {
    const channelId = req.params.channelId;
    if (Array.isArray(req.body?.outputs)) {
      engine.audioMixer.routing.setChannelOutputs(channelId, req.body.outputs);
    }
    if (Array.isArray(req.body?.tracks)) {
      engine.audioMixer.routing.setChannelTracks(channelId, req.body.tracks);
    }
    res.json({ routing: engine.audioMixer.routing.getMatrix() });
  });

  router.patch('/audio/outputs', (req, res) => {
    engine.audioMixer.updateOutputProfiles({
      recording: req.body?.recording,
      streaming: req.body?.streaming,
    });
    res.json({
      recordingOutput: engine.audioMixer.outputs.getRecordingProfile(),
      streamingOutput: engine.audioMixer.outputs.getStreamingProfile(),
    });
  });

  // --- Phase 4 Advanced Encoding, Recording & Output Pipeline Routes ---
  const ALLOWED_PIPELINE_IDS = new Set(['program-recording', 'streaming', 'secondary-recording']);
  const ALLOWED_VIDEO_CODECS = new Set(['h264', 'hevc', 'av1']);
  const ALLOWED_AUDIO_CODECS = new Set(['aac', 'opus', 'pcm_s16le']);
  const ALLOWED_PRESETS = new Set(['performance', 'balanced', 'quality', 'max-quality', 'custom']);
  const ALLOWED_RATE_CONTROL = new Set(['cbr', 'vbr', 'cqp', 'crf']);
  const ALLOWED_CONTAINERS = new Set(['mkv', 'mp4', 'mov', 'flv']);
  const ALLOWED_PIX_FMT = new Set(['yuv420p', 'nv12', 'p010le']);
  const ALLOWED_COLOR_SPACE = new Set(['bt709', 'bt601', 'bt2020nc']);
  const ALLOWED_COLOR_RANGE = new Set(['tv', 'pc']);
  const ALLOWED_PROFILES = new Set(['baseline', 'main', 'high', 'main10']);
  const ALLOWED_BUSES = new Set(['master', 'mic', 'music', 'media', 'aux1', 'aux2']);

  const sanitizeVideoConfig = (raw: Record<string, unknown> | undefined) => {
    const src = raw ?? {};
    const codec = ALLOWED_VIDEO_CODECS.has(String(src.codec)) ? (src.codec as 'h264' | 'hevc' | 'av1') : 'h264';
    const preset = ALLOWED_PRESETS.has(String(src.preset))
      ? (src.preset as 'performance' | 'balanced' | 'quality' | 'max-quality' | 'custom')
      : 'balanced';
    const rateControl = ALLOWED_RATE_CONTROL.has(String(src.rateControl))
      ? (src.rateControl as 'cbr' | 'vbr' | 'cqp' | 'crf')
      : 'crf';
    const requestedEncoder =
      typeof src.requestedEncoder === 'string' && /^[a-z0-9_-]{2,32}$/i.test(src.requestedEncoder.trim())
        ? src.requestedEncoder.trim()
        : 'auto';
    const width = Number.isFinite(Number(src.width)) ? Math.max(320, Math.min(3840, Math.round(Number(src.width)))) : 1920;
    const height = Number.isFinite(Number(src.height)) ? Math.max(180, Math.min(2160, Math.round(Number(src.height)))) : 1080;
    const fps: 30 | 60 = Number(src.fps) === 60 ? 60 : 30;
    const bitrateKbps = Number.isFinite(Number(src.bitrateKbps))
      ? Math.max(250, Math.min(100_000, Math.round(Number(src.bitrateKbps))))
      : 6500;
    const qualityLevel = Number.isFinite(Number(src.qualityLevel))
      ? Math.max(1, Math.min(51, Math.round(Number(src.qualityLevel))))
      : 20;
    const keyframeIntervalSeconds = Number.isFinite(Number(src.keyframeIntervalSeconds))
      ? Math.max(1, Math.min(10, Math.round(Number(src.keyframeIntervalSeconds))))
      : 2;
    const profile = ALLOWED_PROFILES.has(String(src.profile))
      ? (src.profile as 'baseline' | 'main' | 'high' | 'main10')
      : 'high';
    const bFrames = Number.isFinite(Number(src.bFrames)) ? Math.max(0, Math.min(4, Math.round(Number(src.bFrames)))) : 2;
    const lookaheadFrames = Number.isFinite(Number(src.lookaheadFrames))
      ? Math.max(0, Math.min(64, Math.round(Number(src.lookaheadFrames))))
      : 12;
    const pixelFormat = ALLOWED_PIX_FMT.has(String(src.pixelFormat))
      ? (src.pixelFormat as 'yuv420p' | 'nv12' | 'p010le')
      : 'yuv420p';
    const colorSpace = ALLOWED_COLOR_SPACE.has(String(src.colorSpace))
      ? (src.colorSpace as 'bt709' | 'bt601' | 'bt2020nc')
      : 'bt709';
    const colorRange = ALLOWED_COLOR_RANGE.has(String(src.colorRange))
      ? (src.colorRange as 'tv' | 'pc')
      : 'tv';
    return {
      codec,
      requestedEncoder,
      preset,
      width,
      height,
      fps,
      rateControl,
      bitrateKbps,
      qualityLevel,
      keyframeIntervalSeconds,
      profile,
      bFrames,
      lookahead: Boolean(src.lookahead),
      lookaheadFrames,
      multipass: Boolean(src.multipass),
      pixelFormat,
      colorSpace,
      colorRange,
    };
  };

  router.get('/encoding/detectors', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.encoding.detector.getCached());
  });

  router.post('/encoding/detectors/refresh', async (_req, res) => {
    try {
      await engine.encoding.detector.detectAll();
      res.json(engine.encoding.detector.getCached());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Encoder detection failed.' });
    }
  });

  router.get('/encoding/presets', (_req, res) => {
    res.json({ presets: engine.encoding.presets.listPresets() });
  });

  router.get('/encoding/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      pipelines: engine.encoding.listStatuses(),
      disk: engine.encoding.files.checkDiskSpace(),
    });
  });

  router.post('/encoding/select', async (req, res) => {
    try {
      if (engine.encoding.detector.getCached().encoders.length === 0) {
        await engine.encoding.detector.detectAll();
      }
      const video = sanitizeVideoConfig(req.body?.video ?? req.body);
      const selection = engine.encoding.selectEncoder(video);
      const containerRaw = String(req.body?.container ?? 'mkv');
      const container = ALLOWED_CONTAINERS.has(containerRaw) ? (containerRaw as 'mkv' | 'mp4' | 'mov' | 'flv') : 'mkv';
      const audioCodecsRaw = Array.isArray(req.body?.audioCodecs) ? req.body.audioCodecs : ['aac'];
      const audioCodecs = audioCodecsRaw.filter((c: unknown): c is 'aac' | 'opus' | 'pcm_s16le' =>
        ALLOWED_AUDIO_CODECS.has(String(c))
      );
      const compatibility = engine.encoding.muxer.validateCompatibility(
        container,
        video.codec,
        audioCodecs.length > 0 ? audioCodecs : ['aac']
      );
      res.json({ selection, compatibility, video });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid encoder selection request.' });
    }
  });

  router.get('/encoding/disk', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.encoding.files.checkDiskSpace());
  });

  router.get('/encoding/library', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const files = await engine.encoding.files.listLibrary();
      res.json({ files, disk: engine.encoding.files.checkDiskSpace() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not list recording library.' });
    }
  });

  router.post('/encoding/library/remux', async (req, res) => {
    const sourceName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
    const targetFormat =
      req.body?.targetFormat === 'mov' ? 'mov' : req.body?.targetFormat === 'mkv' ? 'mkv' : 'mp4';
    try {
      const inputPath = engine.encoding.files.resolveSafePath(sourceName);
      const baseName = sourceName.replace(/\.[^.]+$/, '');
      const outputName = `${baseName}.${targetFormat}`;
      const outputPath = engine.encoding.files.resolveSafePath(outputName);
      if (inputPath === outputPath) {
        res.status(400).json({ error: `Recording is already in ${targetFormat.toUpperCase()} format.` });
        return;
      }
      const remux = await engine.encoding.muxer.remuxLossless(inputPath, outputPath, targetFormat);
      if (!remux.ok) {
        res.status(500).json({ error: remux.stderr.trim().slice(-240) || 'Lossless remux failed.' });
        return;
      }
      const files = await engine.encoding.files.listLibrary();
      const created = files.find((f) => f.fileName === outputName) ?? null;
      res.json({ ok: true, outputName, file: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid remux request.' });
    }
  });

  router.patch('/encoding/library/rename', (req, res) => {
    const oldName = typeof req.body?.oldName === 'string' ? req.body.oldName.trim() : '';
    const newName = typeof req.body?.newName === 'string' ? req.body.newName.trim() : '';
    try {
      const file = engine.encoding.files.renameRecording(oldName, newName);
      res.json({ ok: true, file });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not rename recording.' });
    }
  });

  router.delete('/encoding/library/:name', (req, res) => {
    try {
      const ok = engine.encoding.files.deleteRecording(req.params.name);
      res.status(ok ? 200 : 404).json({ ok });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid recording filename.' });
    }
  });

  router.post('/encoding/pipelines/start', async (req, res) => {
    const body = req.body ?? {};
    const id = String(body.id ?? 'program-recording');
    if (!ALLOWED_PIPELINE_IDS.has(id)) {
      res.status(400).json({ error: 'Invalid output pipeline id.' });
      return;
    }
    const kind = body.kind === 'streaming' ? 'streaming' : 'recording';
    const containerRaw = String(body.container ?? (kind === 'streaming' ? 'flv' : 'mkv'));
    if (!ALLOWED_CONTAINERS.has(containerRaw)) {
      res.status(400).json({ error: 'Invalid output container format.' });
      return;
    }
    const container = containerRaw as 'mkv' | 'mp4' | 'mov' | 'flv';
    const video = sanitizeVideoConfig(body.video);
    const tracksRaw = Array.isArray(body.audioTracks) ? body.audioTracks : [];
    const audioTracks = (tracksRaw.length > 0 ? tracksRaw : [{ trackIndex: 1, label: 'Master Mix', sourceBus: 'master', codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 160 }])
      .slice(0, 6)
      .map((t: Record<string, unknown>, idx: number) => ({
        trackIndex: Math.max(1, Math.min(6, Math.round(Number(t.trackIndex) || idx + 1))),
        label: typeof t.label === 'string' ? t.label.trim().slice(0, 48) : `Track ${idx + 1}`,
        sourceBus: ALLOWED_BUSES.has(String(t.sourceBus))
          ? (t.sourceBus as 'master' | 'mic' | 'music' | 'media' | 'aux1' | 'aux2')
          : 'master',
        codec: ALLOWED_AUDIO_CODECS.has(String(t.codec))
          ? (t.codec as 'aac' | 'opus' | 'pcm_s16le')
          : 'aac',
        sampleRate: Number(t.sampleRate) === 44100 ? (44100 as const) : (48000 as const),
        channels: Number(t.channels) === 1 ? (1 as const) : (2 as const),
        bitrateKbps: Number.isFinite(Number(t.bitrateKbps))
          ? Math.max(64, Math.min(512, Math.round(Number(t.bitrateKbps))))
          : 160,
      }));

    try {
      let outputTarget = '';
      if (kind === 'recording') {
        const fileName = engine.encoding.files.generateFileName(
          typeof body.filenamePattern === 'string' ? body.filenamePattern : undefined,
          container
        );
        outputTarget = engine.encoding.files.resolveSafePath(fileName);
      } else {
        const rawUrl = typeof body.outputTarget === 'string' ? body.outputTarget.trim() : '';
        if (!/^(rtmps?|srt):\/\//i.test(rawUrl) || rawUrl.length > 1024) {
          res.status(400).json({ error: 'Streaming target must be a valid RTMP, RTMPS, or SRT URL.' });
          return;
        }
        outputTarget = rawUrl;
      }

      const status = await engine.encoding.startPipeline({
        id: id as 'program-recording' | 'streaming' | 'secondary-recording',
        label: typeof body.label === 'string' ? body.label.trim().slice(0, 64) : id,
        kind,
        container,
        outputTarget,
        filenamePattern: typeof body.filenamePattern === 'string' ? body.filenamePattern.slice(0, 80) : undefined,
        video,
        audioTracks,
        safeMkvFirst: Boolean(body.safeMkvFirst),
        autoRemuxToMp4: Boolean(body.autoRemuxToMp4),
      });
      res.status(201).json({ status });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Could not start output pipeline.' });
    }
  });

  router.post('/encoding/pipelines/:id/pause', (req, res) => {
    if (!ALLOWED_PIPELINE_IDS.has(req.params.id)) {
      res.status(400).json({ error: 'Invalid pipeline id.' });
      return;
    }
    try {
      const status = engine.encoding.pausePipeline(req.params.id as 'program-recording' | 'streaming' | 'secondary-recording');
      res.json({ status });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Pipeline not found.' });
    }
  });

  router.post('/encoding/pipelines/:id/resume', (req, res) => {
    if (!ALLOWED_PIPELINE_IDS.has(req.params.id)) {
      res.status(400).json({ error: 'Invalid pipeline id.' });
      return;
    }
    try {
      const status = engine.encoding.resumePipeline(req.params.id as 'program-recording' | 'streaming' | 'secondary-recording');
      res.json({ status });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Pipeline not found.' });
    }
  });

  router.post('/encoding/pipelines/:id/stop', async (req, res) => {
    if (!ALLOWED_PIPELINE_IDS.has(req.params.id)) {
      res.status(400).json({ error: 'Invalid pipeline id.' });
      return;
    }
    const result = await engine.encoding.stopPipeline(
      req.params.id as 'program-recording' | 'streaming' | 'secondary-recording'
    );
    res.json(result);
  });

  // --- Phase 5 Professional Live Streaming Engine Routes ---
  const DEST_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;

  router.get('/stream-engine/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.multiStream.getSnapshot());
  });

  router.get('/stream-engine/platforms', (_req, res) => {
    res.json({ platforms: engine.multiStream.platforms.listPlatforms() });
  });

  router.get('/stream-engine/profiles', (_req, res) => {
    res.json({ profiles: engine.multiStream.profiles.listProfiles() });
  });

  router.get('/stream-engine/destinations', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ destinations: engine.multiStream.platforms.list() });
  });

  router.post('/stream-engine/destinations', (req, res) => {
    try {
      const dest = engine.multiStream.platforms.create(req.body ?? {});
      res.status(201).json({ destination: dest });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid streaming destination.' });
    }
  });

  router.patch('/stream-engine/destinations/:id', (req, res) => {
    if (!DEST_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid destination id.' });
      return;
    }
    try {
      const dest = engine.multiStream.platforms.update(req.params.id, req.body ?? {});
      res.json({ destination: dest });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update destination.' });
    }
  });

  router.post('/stream-engine/destinations/:id/duplicate', (req, res) => {
    if (!DEST_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid destination id.' });
      return;
    }
    try {
      const dest = engine.multiStream.platforms.duplicate(req.params.id);
      res.status(201).json({ destination: dest });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Destination not found.' });
    }
  });

  router.delete('/stream-engine/destinations/:id', async (req, res) => {
    if (!DEST_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid destination id.' });
      return;
    }
    await engine.multiStream.stopDestination(req.params.id).catch(() => undefined);
    const ok = engine.multiStream.platforms.remove(req.params.id);
    res.status(ok ? 200 : 404).json({ ok });
  });

  router.post('/stream-engine/destinations/:id/key/reveal', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!DEST_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid destination id.' });
      return;
    }
    const dest = engine.multiStream.platforms.get(req.params.id);
    if (!dest) {
      res.status(404).json({ error: 'Destination not found.' });
      return;
    }
    res.json({ streamKey: engine.multiStream.keys.getKey(req.params.id) ?? '' });
  });

  router.delete('/stream-engine/destinations/:id/key', (req, res) => {
    if (!DEST_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid destination id.' });
      return;
    }
    const ok = engine.multiStream.keys.deleteKey(req.params.id);
    res.json({ ok });
  });

  router.post('/stream-engine/destinations/:id/test', async (req, res) => {
    if (!DEST_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid destination id.' });
      return;
    }
    try {
      const probe = await engine.multiStream.testDestinationConnection(req.params.id, 5000);
      res.json({ probe });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Destination not found.' });
    }
  });

  router.post('/stream-engine/probe', async (req, res) => {
    const serverUrl = typeof req.body?.serverUrl === 'string' ? req.body.serverUrl.trim() : '';
    const protocol = req.body?.protocol === 'rtmps' ? 'rtmps' : req.body?.protocol === 'rtmp' ? 'rtmp' : undefined;
    if (!serverUrl || serverUrl.length > 512) {
      res.status(400).json({ error: 'Valid serverUrl is required.' });
      return;
    }
    const probe = await engine.multiStream.testRawServerUrl(serverUrl, protocol, 5000);
    res.json({ probe });
  });

  router.post('/stream-engine/destinations/:id/start', async (req, res) => {
    if (!DEST_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid destination id.' });
      return;
    }
    try {
      const status = await engine.multiStream.startDestination(req.params.id);
      res.json({ status });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Could not start destination stream.' });
    }
  });

  router.post('/stream-engine/destinations/:id/stop', async (req, res) => {
    if (!DEST_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid destination id.' });
      return;
    }
    const status = await engine.multiStream.stopDestination(req.params.id);
    res.json({ status });
  });

  router.post('/stream-engine/destinations/:id/reconnect', async (req, res) => {
    if (!DEST_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid destination id.' });
      return;
    }
    try {
      const status = await engine.multiStream.reconnectDestination(req.params.id);
      res.json({ status });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Reconnect failed.' });
    }
  });

  router.post('/stream-engine/start-all', async (_req, res) => {
    try {
      const statuses = await engine.multiStream.startAllEnabled();
      res.json({ statuses });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Could not start streams.' });
    }
  });

  router.post('/stream-engine/stop-all', async (_req, res) => {
    await engine.multiStream.stopAll();
    res.json({ ok: true });
  });

  router.get('/stream-engine/events', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const limit = Number.isFinite(Number(req.query['limit'])) ? Number(req.query['limit']) : 50;
    res.json({ events: engine.multiStream.events.list(limit) });
  });

  // =========================================================================
  // Phase 6: Professional Graphics, Overlay, Transitions & Chroma Key Engine
  // =========================================================================
  const GFX_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
  const parseBus = (v: unknown): 'preview' | 'program' => (v === 'preview' ? 'preview' : 'program');

  router.get('/graphics/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.graphics.getSnapshot());
  });

  router.post('/graphics/clear-all', (req, res) => {
    const bus = req.body?.bus === 'preview' || req.body?.bus === 'program' ? req.body.bus : undefined;
    const cleared = engine.graphics.clearAll(bus);
    res.json({ ok: true, cleared, snapshot: engine.graphics.getSnapshot() });
  });

  // Sources CRUD
  router.get('/graphics/sources', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ sources: engine.graphics.overlays.listSources() });
  });

  router.post('/graphics/sources', (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const source = engine.graphics.overlays.addSource({
        name: typeof body.name === 'string' ? body.name : 'Overlay',
        type: body.type,
        zIndex: typeof body.zIndex === 'number' ? body.zIndex : undefined,
        transform: body.transform,
        animation: body.animation,
        textStyle: body.textStyle,
        assetId: typeof body.assetId === 'string' ? body.assetId : undefined,
        hasAlpha: typeof body.hasAlpha === 'boolean' ? body.hasAlpha : undefined,
        clock: body.clock,
        templateId: typeof body.templateId === 'string' ? body.templateId : undefined,
      });
      res.status(201).json({ source, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create graphics source.' });
    }
  });

  router.patch('/graphics/sources/:id', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid graphics source id.' });
      return;
    }
    try {
      const source = engine.graphics.overlays.updateSource(req.params.id, req.body || {});
      res.json({ source, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Source not found.' });
    }
  });

  router.delete('/graphics/sources/:id', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid graphics source id.' });
      return;
    }
    const ok = engine.graphics.overlays.removeSource(req.params.id);
    res.status(ok ? 200 : 404).json({ ok, snapshot: engine.graphics.getSnapshot() });
  });

  router.post('/graphics/sources/:id/duplicate', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid graphics source id.' });
      return;
    }
    try {
      const source = engine.graphics.overlays.duplicateSource(req.params.id);
      res.status(201).json({ source, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Source not found.' });
    }
  });

  router.post('/graphics/sources/:id/visibility', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid graphics source id.' });
      return;
    }
    try {
      const bus = parseBus(req.body?.bus);
      const visible = Boolean(req.body?.visible);
      const source = engine.graphics.overlays.setSourceBusVisible(req.params.id, bus, visible);
      res.json({ source, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Source not found.' });
    }
  });

  router.post('/graphics/sources/reorder', (req, res) => {
    const ids = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.filter((x: unknown): x is string => typeof x === 'string' && GFX_ID_REGEX.test(x))
      : [];
    const sources = engine.graphics.overlays.reorderSources(ids);
    res.json({ sources, snapshot: engine.graphics.getSnapshot() });
  });

  // Lower Thirds
  router.get('/graphics/lower-thirds', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ lowerThirds: engine.graphics.lowerThirds.list() });
  });

  router.post('/graphics/lower-thirds', (req, res) => {
    try {
      const item = engine.graphics.lowerThirds.create(req.body || {});
      res.status(201).json({ item, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create lower third.' });
    }
  });

  router.patch('/graphics/lower-thirds/:id', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid lower-third id.' });
      return;
    }
    try {
      const item = engine.graphics.lowerThirds.update(req.params.id, req.body || {});
      res.json({ item, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Lower third not found.' });
    }
  });

  router.delete('/graphics/lower-thirds/:id', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid lower-third id.' });
      return;
    }
    const ok = engine.graphics.lowerThirds.remove(req.params.id);
    res.status(ok ? 200 : 404).json({ ok, snapshot: engine.graphics.getSnapshot() });
  });

  router.post('/graphics/lower-thirds/:id/trigger', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid lower-third id.' });
      return;
    }
    try {
      const bus = parseBus(req.body?.bus);
      const active = Boolean(req.body?.active);
      const item = engine.graphics.lowerThirds.setBusActive(req.params.id, bus, active);
      res.json({ item, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Lower third not found.' });
    }
  });

  // Playlist
  router.post('/graphics/playlist/reorder', (req, res) => {
    const ids = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.filter((x: unknown): x is string => typeof x === 'string' && GFX_ID_REGEX.test(x))
      : [];
    const playlist = engine.graphics.overlays.reorderPlaylist(ids);
    res.json({ playlist, snapshot: engine.graphics.getSnapshot() });
  });

  // Ticker
  router.patch('/graphics/ticker', (req, res) => {
    const ticker = engine.graphics.ticker.updateConfig(req.body || {});
    res.json({ ticker, snapshot: engine.graphics.getSnapshot() });
  });

  router.post('/graphics/ticker/control', (req, res) => {
    const action = req.body?.action;
    let ticker = engine.graphics.ticker.getState();
    if (action === 'start') ticker = engine.graphics.ticker.start();
    else if (action === 'pause') ticker = engine.graphics.ticker.pause();
    else if (action === 'resume') ticker = engine.graphics.ticker.resume();
    else if (action === 'stop') ticker = engine.graphics.ticker.stop();
    else if (action === 'show') ticker = engine.graphics.ticker.setBusVisible(parseBus(req.body?.bus), true);
    else if (action === 'hide') ticker = engine.graphics.ticker.setBusVisible(parseBus(req.body?.bus), false);
    else {
      res.status(400).json({ error: 'Invalid ticker control action.' });
      return;
    }
    res.json({ ticker, snapshot: engine.graphics.getSnapshot() });
  });

  router.post('/graphics/ticker/messages', (req, res) => {
    try {
      const message = engine.graphics.ticker.addMessage(req.body?.text, req.body?.tag);
      res.status(201).json({ message, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not add ticker message.' });
    }
  });

  router.delete('/graphics/ticker/messages/:id', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid ticker message id.' });
      return;
    }
    const ok = engine.graphics.ticker.removeMessage(req.params.id);
    res.status(ok ? 200 : 404).json({ ok, snapshot: engine.graphics.getSnapshot() });
  });

  // Scoreboard
  router.patch('/graphics/scoreboard', (req, res) => {
    const scoreboard = engine.graphics.scoreboard.updateData(req.body || {});
    res.json({ scoreboard, snapshot: engine.graphics.getSnapshot() });
  });

  router.post('/graphics/scoreboard/control', (req, res) => {
    const action = req.body?.action;
    let scoreboard = engine.graphics.scoreboard.getState();
    if (action === 'home+') scoreboard = engine.graphics.scoreboard.adjustScore('home', 1);
    else if (action === 'home-') scoreboard = engine.graphics.scoreboard.adjustScore('home', -1);
    else if (action === 'away+') scoreboard = engine.graphics.scoreboard.adjustScore('away', 1);
    else if (action === 'away-') scoreboard = engine.graphics.scoreboard.adjustScore('away', -1);
    else if (action === 'timer-start') scoreboard = engine.graphics.scoreboard.startTimer();
    else if (action === 'timer-pause') scoreboard = engine.graphics.scoreboard.pauseTimer();
    else if (action === 'timer-reset') scoreboard = engine.graphics.scoreboard.resetTimer(Number(req.body?.baseMs) || 0);
    else if (action === 'show') scoreboard = engine.graphics.scoreboard.setBusVisible(parseBus(req.body?.bus), true);
    else if (action === 'hide') scoreboard = engine.graphics.scoreboard.setBusVisible(parseBus(req.body?.bus), false);
    else if (action === 'template' && typeof req.body?.templateId === 'string') {
      scoreboard = engine.graphics.scoreboard.setTemplate(req.body.templateId);
    } else {
      res.status(400).json({ error: 'Invalid scoreboard control action.' });
      return;
    }
    res.json({ scoreboard, snapshot: engine.graphics.getSnapshot() });
  });

  // Browser Sources (sandboxed)
  router.post('/graphics/browser-sources', (req, res) => {
    try {
      const source = engine.graphics.browserSources.create({
        name: typeof req.body?.name === 'string' ? req.body.name : 'Browser Overlay',
        mode: req.body?.mode === 'local-html' ? 'local-html' : 'url',
        url: typeof req.body?.url === 'string' ? req.body.url : undefined,
        localFilePath: typeof req.body?.localFilePath === 'string' ? req.body.localFilePath : undefined,
        width: typeof req.body?.width === 'number' ? req.body.width : undefined,
        height: typeof req.body?.height === 'number' ? req.body.height : undefined,
        allowNavigation: Boolean(req.body?.allowNavigation),
      });
      res.status(201).json({ source, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid browser source.' });
    }
  });

  router.post('/graphics/browser-sources/:id/refresh', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid browser source id.' });
      return;
    }
    try {
      const source = engine.graphics.browserSources.refresh(req.params.id);
      res.json({ source, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Browser source not found.' });
    }
  });

  router.post('/graphics/browser-sources/:id/visibility', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid browser source id.' });
      return;
    }
    try {
      const source = engine.graphics.browserSources.setBusVisible(
        req.params.id,
        parseBus(req.body?.bus),
        Boolean(req.body?.visible)
      );
      res.json({ source, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Browser source not found.' });
    }
  });

  router.delete('/graphics/browser-sources/:id', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid browser source id.' });
      return;
    }
    const ok = engine.graphics.browserSources.dispose(req.params.id);
    res.status(ok ? 200 : 404).json({ ok, snapshot: engine.graphics.getSnapshot() });
  });

  // Chroma Key & Luma Key
  router.put('/graphics/chroma-key', (req, res) => {
    const targetId = typeof req.body?.targetId === 'string' && GFX_ID_REGEX.test(req.body.targetId)
      ? req.body.targetId
      : 'default_camera';
    const config = engine.graphics.chromaKeys.upsert({ ...req.body, targetId });
    res.json({
      config,
      ffmpegFilter: engine.graphics.chromaKeys.buildFfmpegFilter(config),
      snapshot: engine.graphics.getSnapshot(),
    });
  });

  router.put('/graphics/luma-key', (req, res) => {
    const targetId = typeof req.body?.targetId === 'string' && GFX_ID_REGEX.test(req.body.targetId)
      ? req.body.targetId
      : 'default_camera';
    const config = engine.graphics.lumaKeys.upsert({ ...req.body, targetId });
    res.json({
      config,
      ffmpegFilter: engine.graphics.lumaKeys.buildFfmpegFilter(config),
      snapshot: engine.graphics.getSnapshot(),
    });
  });

  // Transitions
  router.post('/graphics/transitions/select', (req, res) => {
    const kind = req.body?.kind;
    const allowedKinds = new Set(['cut', 'fade', 'dissolve', 'wipe', 'stinger']);
    const allowedDirs = new Set(['left', 'right', 'up', 'down']);
    const transition = engine.graphics.transitions.select({
      kind: allowedKinds.has(kind) ? kind : undefined,
      durationMs: typeof req.body?.durationMs === 'number' ? req.body.durationMs : undefined,
      wipeDirection: allowedDirs.has(req.body?.wipeDirection) ? req.body.wipeDirection : undefined,
    });
    res.json({ transition, snapshot: engine.graphics.getSnapshot() });
  });

  router.post('/graphics/transitions/start', (req, res) => {
    const kind = req.body?.kind;
    const allowedKinds = new Set(['cut', 'fade', 'dissolve', 'wipe', 'stinger']);
    const transition = engine.graphics.transitions.start({
      kind: allowedKinds.has(kind) ? kind : undefined,
      durationMs: typeof req.body?.durationMs === 'number' ? req.body.durationMs : undefined,
      fromSceneId: typeof req.body?.fromSceneId === 'string' ? req.body.fromSceneId : undefined,
      toSceneId: typeof req.body?.toSceneId === 'string' ? req.body.toSceneId : undefined,
    });
    res.json({ transition, snapshot: engine.graphics.getSnapshot() });
  });

  // Assets registration (confined path-traversal safe)
  router.post('/graphics/assets', async (req, res) => {
    const filePath = typeof req.body?.filePath === 'string' ? req.body.filePath.trim() : '';
    if (!filePath) {
      res.status(400).json({ error: 'filePath is required.' });
      return;
    }
    try {
      const asset = await engine.graphics.assets.registerAsset({
        name: typeof req.body?.name === 'string' ? req.body.name : undefined,
        filePath,
      });
      res.status(201).json({ asset, snapshot: engine.graphics.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not register asset.' });
    }
  });

  router.delete('/graphics/assets/:id', (req, res) => {
    if (!GFX_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid asset id.' });
      return;
    }
    const ok = engine.graphics.assets.remove(req.params.id);
    res.status(ok ? 200 : 404).json({ ok, snapshot: engine.graphics.getSnapshot() });
  });

  // =========================================================================
  // Phase 7: Scene Management, Automation, Macros & Broadcast Control
  // =========================================================================
  const P7_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;

  router.get('/scene-control/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.sceneState.getSnapshot());
  });

  router.post('/scene-control/scenes', (req, res) => {
    try {
      const scene = engine.sceneState.collections.createScene(req.body || {});
      engine.automation.persist();
      res.status(201).json({ scene, snapshot: engine.sceneState.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create scene.' });
    }
  });

  router.patch('/scene-control/scenes/:id', (req, res) => {
    if (!P7_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid scene id.' });
      return;
    }
    try {
      const scene = engine.sceneState.collections.updateScene(req.params.id, req.body || {});
      engine.automation.persist();
      res.json({ scene, snapshot: engine.sceneState.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Scene not found.' });
    }
  });

  router.post('/scene-control/scenes/:id/duplicate', (req, res) => {
    if (!P7_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid scene id.' });
      return;
    }
    try {
      const scene = engine.sceneState.collections.duplicateScene(req.params.id);
      engine.automation.persist();
      res.status(201).json({ scene, snapshot: engine.sceneState.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Scene not found.' });
    }
  });

  router.delete('/scene-control/scenes/:id', (req, res) => {
    if (!P7_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid scene id.' });
      return;
    }
    const ok = engine.sceneState.collections.deleteScene(req.params.id);
    engine.automation.persist();
    res.status(ok ? 200 : 404).json({ ok, snapshot: engine.sceneState.getSnapshot() });
  });

  router.post('/scene-control/scenes/reorder', (req, res) => {
    const ids = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.filter((x: unknown): x is string => typeof x === 'string' && P7_ID_REGEX.test(x))
      : [];
    const scenes = engine.sceneState.collections.reorderScenes(ids);
    engine.automation.persist();
    res.json({ scenes, snapshot: engine.sceneState.getSnapshot() });
  });

  router.post('/scene-control/select', (req, res) => {
    const sceneId = typeof req.body?.sceneId === 'string' ? req.body.sceneId : '';
    if (!P7_ID_REGEX.test(sceneId)) {
      res.status(400).json({ error: 'Valid sceneId is required.' });
      return;
    }
    try {
      const result = engine.sceneState.selectScene(sceneId);
      res.json({ ...result, snapshot: engine.sceneState.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Scene not found.' });
    }
  });

  router.post('/scene-control/take', (req, res) => {
    try {
      const sceneId = typeof req.body?.sceneId === 'string' && P7_ID_REGEX.test(req.body.sceneId)
        ? req.body.sceneId
        : engine.sceneState.preview.getSceneId();
      if (!sceneId) {
        res.status(400).json({ error: 'No scene selected to take to Program.' });
        return;
      }
      const allowed = new Set(['cut', 'fade', 'dissolve', 'wipe', 'stinger']);
      const type = allowed.has(req.body?.type) ? req.body.type : undefined;
      const durationMs = typeof req.body?.durationMs === 'number' ? req.body.durationMs : undefined;
      const result = engine.automation.manualSwitchScene(sceneId, type, durationMs);
      res.json({ ...result, snapshot: engine.sceneState.getSnapshot(), automation: engine.automation.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Scene switch failed.' });
    }
  });

  router.post('/scene-control/auto-take', (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    engine.sceneState.preview.setAutoTakeOnSelect(enabled);
    engine.sceneState.collections.getActiveCollection().autoTakeOnSelect = enabled;
    engine.automation.persist();
    res.json({ snapshot: engine.sceneState.getSnapshot() });
  });

  router.get('/scene-control/collections/export', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.sceneState.collections.exportCollection());
  });

  router.post('/scene-control/collections/import', (req, res) => {
    try {
      const imported = engine.sceneState.collections.importCollection(req.body);
      engine.sceneState.preview.selectScene(imported.activePreviewSceneId);
      if (imported.activeProgramSceneId) {
        engine.sceneState.program.cutTo(imported.activeProgramSceneId, 'import');
      }
      engine.automation.persist();
      res.status(201).json({ collection: imported, snapshot: engine.sceneState.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Collection import failed.' });
    }
  });

  // ---- Automation Engine ----
  router.get('/automation/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.automation.getSnapshot());
  });

  router.post('/automation/pause', (req, res) => {
    const paused = Boolean(req.body?.paused);
    engine.automation.safety.setPaused(paused);
    engine.automation.autoSwitcher.setPaused(paused);
    engine.automation.history.record('info', 'manual', 'automation:pause', paused ? 'Global automation paused.' : 'Global automation resumed.');
    res.json({ snapshot: engine.automation.getSnapshot() });
  });

  router.post('/automation/override/clear', (_req, res) => {
    engine.automation.autoSwitcher.clearManualOverride();
    engine.automation.history.record('info', 'manual', 'override:clear', 'Manual override cleared; auto-switching resumed.');
    res.json({ snapshot: engine.automation.getSnapshot() });
  });

  router.patch('/automation/auto-switch', (req, res) => {
    const config = engine.automation.autoSwitcher.updateConfig(req.body || {});
    engine.automation.persist();
    res.json({ config, snapshot: engine.automation.getSnapshot() });
  });

  // Rules CRUD
  router.post('/automation/rules', (req, res) => {
    try {
      const rule = engine.automation.rules.create(req.body || {});
      engine.automation.persist();
      res.status(201).json({ rule, snapshot: engine.automation.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create rule.' });
    }
  });

  router.patch('/automation/rules/:id', (req, res) => {
    if (!P7_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid rule id.' });
      return;
    }
    try {
      const rule = engine.automation.rules.update(req.params.id, req.body || {});
      engine.automation.persist();
      res.json({ rule, snapshot: engine.automation.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Rule not found.' });
    }
  });

  router.delete('/automation/rules/:id', (req, res) => {
    if (!P7_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid rule id.' });
      return;
    }
    const ok = engine.automation.rules.remove(req.params.id);
    engine.automation.persist();
    res.status(ok ? 200 : 404).json({ ok, snapshot: engine.automation.getSnapshot() });
  });

  // Schedules CRUD
  router.post('/automation/schedules', (req, res) => {
    try {
      const schedule = engine.automation.schedules.create(req.body || {});
      engine.automation.persist();
      res.status(201).json({ schedule, snapshot: engine.automation.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create schedule.' });
    }
  });

  router.delete('/automation/schedules/:id', (req, res) => {
    if (!P7_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid schedule id.' });
      return;
    }
    const ok = engine.automation.schedules.remove(req.params.id);
    engine.automation.persist();
    res.status(ok ? 200 : 404).json({ ok, snapshot: engine.automation.getSnapshot() });
  });

  // Macros CRUD & Execution
  router.post('/automation/macros', (req, res) => {
    try {
      const macro = engine.automation.macros.create(req.body || {});
      engine.automation.persist();
      res.status(201).json({ macro, snapshot: engine.automation.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create macro.' });
    }
  });

  router.post('/automation/macros/:id/duplicate', (req, res) => {
    if (!P7_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid macro id.' });
      return;
    }
    try {
      const macro = engine.automation.macros.duplicate(req.params.id);
      engine.automation.persist();
      res.status(201).json({ macro, snapshot: engine.automation.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Macro not found.' });
    }
  });

  router.post('/automation/macros/:id/run', async (req, res) => {
    if (!P7_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid macro id.' });
      return;
    }
    try {
      const result = await engine.automation.runMacro(req.params.id, 'manual');
      res.json({ result, snapshot: engine.automation.getSnapshot(), scenes: engine.sceneState.getSnapshot() });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Macro execution failed.' });
    }
  });

  router.post('/automation/macros/stop', (_req, res) => {
    const stopped = engine.automation.macros.stopRunning();
    res.json({ stopped, snapshot: engine.automation.getSnapshot() });
  });

  router.delete('/automation/macros/:id', (req, res) => {
    if (!P7_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid macro id.' });
      return;
    }
    const ok = engine.automation.macros.remove(req.params.id);
    engine.automation.persist();
    res.status(ok ? 200 : 404).json({ ok, snapshot: engine.automation.getSnapshot() });
  });

  // Remote control token management (plaintext shown ONCE at creation)
  router.post('/automation/remote-tokens', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const label = typeof req.body?.label === 'string' ? req.body.label : 'Control Client';
      const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : ['read', 'scene', 'macro', 'graphics'];
      const allowRemoteIp = Boolean(req.body?.allowRemoteIp);
      const created = engine.automation.remoteAuth.createToken({ label, scopes, allowRemoteIp });
      engine.automation.history.record('info', 'manual', 'remote:token:create', `Created control token "${created.token.label}".`);
      res.status(201).json({ ...created, snapshot: engine.automation.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create token.' });
    }
  });

  router.delete('/automation/remote-tokens/:id', (req, res) => {
    if (!P7_ID_REGEX.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid token id.' });
      return;
    }
    const ok = engine.automation.remoteAuth.revokeToken(req.params.id);
    engine.automation.history.record('info', 'manual', 'remote:token:revoke', `Revoked control token ${req.params.id}.`);
    res.status(ok ? 200 : 404).json({ ok, snapshot: engine.automation.getSnapshot() });
  });

  // ---- SECURED REMOTE CONTROL API (Authenticated Bearer Token Required) ----
  const requireRemoteScope = (
    scope: 'read' | 'scene' | 'macro' | 'graphics' | 'recording' | 'automation'
  ): express.RequestHandler => (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = engine.automation.remoteAuth.authorize({
      authHeader: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
      remoteIp: req.socket.remoteAddress || req.ip,
      requiredScope: scope,
    });
    if (!auth.ok) {
      engine.automation.history.record('warn', 'remote', `remote:denied:${scope}`, auth.error);
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    next();
  };

  router.get('/remote/state', requireRemoteScope('read'), (_req, res) => {
    // Strictly omit any stream keys, tokens, or sensitive credentials
    const sc = engine.sceneState.getSnapshot();
    const au = engine.automation.getSnapshot();
    res.json({
      previewSceneId: sc.previewSceneId,
      programSceneId: sc.programSceneId,
      scenes: sc.scenes.map((s) => ({ id: s.id, name: s.name, group: s.group, cameraRole: s.cameraRole })),
      globalPaused: au.globalPaused,
      autoSwitchEnabled: au.autoSwitch.enabled,
      activeMicId: au.autoSwitch.activeMicId,
      recordingState: engine.recording.getStatus().state,
    });
  });

  router.post('/remote/scene', requireRemoteScope('scene'), (req, res) => {
    const sceneId = typeof req.body?.sceneId === 'string' ? req.body.sceneId : '';
    if (!P7_ID_REGEX.test(sceneId)) {
      res.status(400).json({ error: 'Valid sceneId is required.' });
      return;
    }
    try {
      const bus = req.body?.bus === 'preview' ? 'preview' : 'program';
      if (bus === 'preview') {
        const result = engine.sceneState.selectScene(sceneId);
        engine.automation.history.record('info', 'remote', 'remote:scene:preview', `Selected ${sceneId} in Preview.`);
        res.json(result);
      } else {
        const result = engine.sceneState.takeToProgram(sceneId, undefined, undefined, 'remote');
        engine.automation.history.record('info', 'remote', 'remote:scene:program', `Switched Program to ${sceneId}.`);
        res.json(result);
      }
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Scene switch failed.' });
    }
  });

  router.post('/remote/macro', requireRemoteScope('macro'), async (req, res) => {
    const macroId = typeof req.body?.macroId === 'string' ? req.body.macroId : '';
    if (!P7_ID_REGEX.test(macroId)) {
      res.status(400).json({ error: 'Valid macroId is required.' });
      return;
    }
    try {
      const result = await engine.automation.runMacro(macroId, 'remote');
      res.json({ result });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Macro failed.' });
    }
  });

  router.post('/remote/graphics', requireRemoteScope('graphics'), (req, res) => {
    const action = req.body?.action;
    if (action === 'clear') {
      const cleared = engine.graphics.clearAll('program');
      engine.automation.history.record('info', 'remote', 'remote:graphics:clear', `Cleared ${cleared} Program graphics.`);
      res.json({ ok: true, cleared });
      return;
    }
    const targetId = typeof req.body?.targetId === 'string' && P7_ID_REGEX.test(req.body.targetId) ? req.body.targetId : '';
    if (!targetId) {
      res.status(400).json({ error: 'Valid targetId is required.' });
      return;
    }
    try {
      const visible = action === 'show';
      engine.graphics.overlays.setSourceBusVisible(targetId, 'program', visible);
      engine.automation.history.record('info', 'remote', `remote:graphics:${action}`, `${visible ? 'Shown' : 'Hidden'} ${targetId}.`);
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Graphic not found.' });
    }
  });

  router.post('/remote/recording', requireRemoteScope('recording'), async (req, res) => {
    const action = req.body?.action;
    if (action === 'stop') {
      await engine.recording.stopRecording().catch(() => undefined);
      engine.automation.history.record('info', 'remote', 'remote:recording:stop', 'Stopped recording via remote control.');
      res.json({ ok: true, state: engine.recording.getStatus().state });
      return;
    }
    res.status(400).json({ error: 'Remote start recording requires a pre-configured desktop recording profile.' });
  });

  return router;
}
