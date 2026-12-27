import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Radio,
  Square,
} from 'lucide-react';
import { formatTimecode } from '../../utils/formatters';
import { buildSrtOutputUrl } from '../../utils/srtUrl';
import { PgmOutputId, PgmOutputSettings } from '../../types/broadcast';
import { usePgmOutputEngine } from '../../hooks/usePgmOutputEngine';

interface PgmOutputViewProps {
  settings: PgmOutputSettings;
  onUpdateSettings: (patch: Partial<PgmOutputSettings>) => void;
  engine: ReturnType<typeof usePgmOutputEngine>;
  audioEnabled: boolean;
}

const cardClass = 'rounded-md border border-white/[0.09] bg-[#10141c]';
const inputClass =
  'w-full h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100 placeholder:text-slate-600 disabled:opacity-50';
const selectClass = `${inputClass} cursor-pointer`;

function OutputStatusCard({
  id,
  status,
  targetBitrateKbps,
  targetFps,
  onStop,
}: {
  id: PgmOutputId;
  status: ReturnType<typeof usePgmOutputEngine>['outputs'][PgmOutputId];
  targetBitrateKbps: number;
  targetFps: number;
  onStop: () => void;
}) {
  const busy =
    status.state === 'connecting' || status.state === 'live' || status.state === 'stopping';
  const statusColor =
    status.state === 'live'
      ? 'text-emerald-400'
      : status.state === 'error'
      ? 'text-red-400'
      : status.state === 'connecting' || status.state === 'stopping'
      ? 'text-amber-300'
      : 'text-slate-400';

  return (
    <div className={`${cardClass} p-4 space-y-3`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-100">{id.toUpperCase()} PGM</div>
          <div className={`mt-1 text-[11px] font-medium ${statusColor}`}>
            {status.state.toUpperCase()} · {status.message}
          </div>
        </div>
        <div className="flex gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!busy || status.state === 'stopping'}
            onClick={onStop}
            className="h-8 px-2.5 rounded bg-white/[0.07] hover:bg-white/[0.13] disabled:opacity-40 text-[11px] font-semibold inline-flex items-center gap-1.5"
          >
            <Square className="w-3 h-3" />
            Stop
          </button>
        </div>
      </div>

      <div className="text-[11px] text-slate-400">
        {busy
          ? `${formatTimecode(status.elapsedSeconds)} · ${status.bitrateKbps} Kbps · ${status.fps.toFixed(1)} FPS`
          : 'Ready when you are'}
      </div>
      {status.error && (
        <div className="rounded border border-red-500/25 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
          {status.error}
        </div>
      )}
      <details className="text-[11px] text-slate-400">
        <summary className="cursor-pointer select-none hover:text-slate-200">Performance details</summary>
        <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Metric label="Resolution" value={status.resolution || '—'} />
          <Metric label="Frame rate" value={`${status.fps.toFixed(1)} / ${targetFps} FPS`} />
          <Metric
            label="Bitrate"
            value={`${status.bitrateKbps} / ${busy ? targetBitrateKbps : '—'} Kbps`}
          />
          <Metric label="Frames sent" value={status.frames.toLocaleString()} />
          <Metric label="Dropped frames*" value={status.droppedFrames.toLocaleString()} />
          <Metric label="Encoder" value={status.encoder || '—'} />
          <Metric
            label="Audio"
            value={status.audioActive ? 'PGM master active' : 'Stopped'}
            good={status.audioActive}
          />
        </div>
        <div className="mt-2 text-[10px] text-slate-500">
          *Includes FFmpeg-reported drops and bounded transport-queue drops.
        </div>
      </details>
    </div>
  );
}

function Metric({ label, value, good = false }: { label: string; value: string; good?: boolean }) {
  return (
    <div className="rounded bg-black/20 px-2.5 py-2 min-w-0">
      <div className="text-[9px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 truncate text-[11px] font-medium ${good ? 'text-emerald-300' : 'text-slate-200'}`}>
        {value}
      </div>
    </div>
  );
}

export function PgmOutputView({
  settings,
  onUpdateSettings,
  engine,
  audioEnabled,
}: PgmOutputViewProps) {
  const [showRtmpKey, setShowRtmpKey] = useState(false);
  const [showSrtPassphrase, setShowSrtPassphrase] = useState(false);
  const [credentialNotice, setCredentialNotice] = useState<string | null>(null);
  const [hasSavedSrtPassphrase, setHasSavedSrtPassphrase] = useState(false);
  const [srtTestPhase, setSrtTestPhase] = useState<'connecting' | 'sending' | null>(null);
  const srtTestTimerRef = useRef<number | null>(null);
  const srtTestPhaseRef = useRef<'connecting' | 'sending' | null>(null);
  srtTestPhaseRef.current = srtTestPhase;
  const rtmpStatus = engine.outputs.rtmp;
  const srtStatus = engine.outputs.srt;
  const rtmpBusy =
    rtmpStatus.state === 'connecting' || rtmpStatus.state === 'live' || rtmpStatus.state === 'stopping';
  const srtBusy =
    srtStatus.state === 'connecting' || srtStatus.state === 'live' || srtStatus.state === 'stopping';

  useEffect(() => {
    const desktop = window.bryneticDesktop;
    if (!desktop?.isDesktop) return;
    let cancelled = false;
    const loadSavedCredentials = async () => {
      try {
        const [streamKey, srtPassphrase] = await Promise.all([
          desktop.getPgmRtmpStreamKey(),
          desktop.getPgmSrtPassphrase(),
        ]);
        if (cancelled) return;
        if (srtPassphrase) {
          onUpdateSettings({ srtPassphrase });
          setHasSavedSrtPassphrase(true);
        }
        if (streamKey) {
          onUpdateSettings({ rtmpStreamKey: streamKey });
          return;
        }

        const tiktok = await desktop.getTikTokStreamCredentials();
        const defaultUrl =
          settings.rtmpUrl === 'rtmp://127.0.0.1/live' ||
          settings.rtmpUrl === 'rtmps://a.rtmps.youtube.com/live2';
        if (!cancelled && tiktok.streamKey && defaultUrl) {
          onUpdateSettings({
            rtmpUrl: tiktok.rtmpUrl || settings.rtmpUrl,
            rtmpStreamKey: tiktok.streamKey,
          });
          setCredentialNotice('Loaded your saved TikTok stream destination.');
        }
      } catch (error) {
        if (!cancelled) {
          setCredentialNotice(
            error instanceof Error ? error.message : 'Could not load the saved RTMP key.'
          );
        }
      }
    };
    void loadSavedCredentials();
    return () => {
      cancelled = true;
    };
  }, []);

  const saveSecret = async (id: PgmOutputId) => {
    const desktop = window.bryneticDesktop;
    if (!desktop?.isDesktop) return;
    try {
      if (id === 'rtmp') {
        await desktop.savePgmRtmpStreamKey(settings.rtmpStreamKey.trim());
        setCredentialNotice('Stream key saved securely for next time.');
      } else if (settings.srtPassphrase) {
        await desktop.savePgmSrtPassphrase(settings.srtPassphrase);
        setHasSavedSrtPassphrase(true);
        setCredentialNotice('SRT encryption passphrase saved securely for next time.');
      }
    } catch (error) {
      setCredentialNotice(
        error instanceof Error
          ? `Could not save the ${id.toUpperCase()} credential securely: ${error.message}`
          : `Could not save the ${id.toUpperCase()} credential securely.`
      );
    }
  };

  const startOutput = async (id: PgmOutputId) => {
    await saveSecret(id);
    return engine.outputs[id].state === 'error'
      ? engine.reconnectOutput(id, settings)
      : engine.startOutput(id, settings);
  };

  const handleStart = (id: PgmOutputId) => {
    void startOutput(id);
  };

  const handleTestSrt = async () => {
    setCredentialNotice('Starting a short test using actual Program video and audio…');
    const started = await startOutput('srt');
    if (!started) {
      setCredentialNotice('SRT test could not start. Review the connection error below.');
      return;
    }
    setSrtTestPhase('connecting');
    srtTestTimerRef.current = window.setTimeout(() => {
      if (srtTestPhaseRef.current === 'connecting') {
        srtTestTimerRef.current = null;
        setSrtTestPhase(null);
        engine.stopOutput('srt');
        setCredentialNotice('No receiver became live. Check the receiver, address, and firewall.');
      }
    }, 15000);
  };

  useEffect(() => {
    if (!srtTestPhase) return;
    if (srtStatus.state === 'live' && srtTestPhase === 'connecting') {
      if (srtTestTimerRef.current !== null) window.clearTimeout(srtTestTimerRef.current);
      setSrtTestPhase('sending');
      setCredentialNotice('Receiver connected. Sending the live Program feed for 5 seconds.');
      srtTestTimerRef.current = window.setTimeout(() => {
        srtTestTimerRef.current = null;
        setSrtTestPhase(null);
        engine.stopOutput('srt');
        setCredentialNotice('SRT test finished. Confirm the Program video and audio in the receiver.');
      }, 5000);
    } else if (srtStatus.state === 'error' || srtStatus.state === 'idle') {
      if (srtTestTimerRef.current !== null) window.clearTimeout(srtTestTimerRef.current);
      srtTestTimerRef.current = null;
      setSrtTestPhase(null);
      if (srtStatus.state === 'error') {
        setCredentialNotice('SRT test failed. Review the connection error below.');
      }
    }
  }, [engine.stopOutput, srtStatus.state, srtTestPhase]);

  useEffect(
    () => () => {
      if (srtTestTimerRef.current !== null) window.clearTimeout(srtTestTimerRef.current);
      if (srtTestPhaseRef.current) engine.stopOutput('srt');
    },
    [engine.stopOutput]
  );

  const outputReady = (id: PgmOutputId) => {
    if (!engine.capabilitiesChecked) return false;
    return id === 'rtmp' ? engine.capabilities.rtmpAvailable : engine.capabilities.srtAvailable;
  };

  const startRtmpReady =
    outputReady('rtmp') &&
    /^rtmps?:\/\//i.test(settings.rtmpUrl.trim()) &&
    Boolean(settings.rtmpStreamKey.trim()) &&
    !rtmpBusy;
  const startSrtReady =
    outputReady('srt') &&
    Boolean(settings.srtAddress.trim()) &&
    Number.isInteger(settings.srtPort) &&
    settings.srtPort >= 1 &&
    settings.srtPort <= 65535 &&
    !srtBusy;
  const handleStartReadyOutputs = () => {
    if (startRtmpReady) handleStart('rtmp');
    if (startSrtReady) handleStart('srt');
  };

  const handleClearKey = async () => {
    setCredentialNotice(null);
    try {
      await window.bryneticDesktop?.clearPgmRtmpStreamKey();
      onUpdateSettings({ rtmpStreamKey: '' });
      setCredentialNotice('Saved RTMP stream key cleared.');
    } catch (error) {
      setCredentialNotice(
        error instanceof Error ? error.message : 'Could not clear the saved RTMP key.'
      );
    }
  };

  const handleClearSrtPassphrase = async () => {
    setCredentialNotice(null);
    try {
      await window.bryneticDesktop?.clearPgmSrtPassphrase();
      onUpdateSettings({ srtPassphrase: '' });
      setHasSavedSrtPassphrase(false);
      setCredentialNotice('Saved SRT passphrase cleared.');
    } catch (error) {
      setCredentialNotice(
        error instanceof Error ? error.message : 'Could not clear the saved SRT passphrase.'
      );
    }
  };

  const canBuildSrtUrl =
    Boolean(settings.srtAddress.trim()) &&
    Number.isInteger(settings.srtPort) &&
    settings.srtPort >= 1 &&
    settings.srtPort <= 65535 &&
    Number.isInteger(settings.srtLatencyMs) &&
    settings.srtLatencyMs >= 20 &&
    settings.srtLatencyMs <= 8000;
  const srtUrl = canBuildSrtUrl
    ? buildSrtOutputUrl(
        settings.srtMode === 'caller' ? '0.0.0.0' : settings.srtAddress,
        settings.srtPort,
        settings.srtMode === 'caller'
          ? 'listener'
          : settings.srtMode === 'listener'
          ? 'caller'
          : 'rendezvous',
        settings.srtLatencyMs,
        settings.srtStreamId,
        settings.srtPassphrase
      )
    : '';

  const handleCopySrtUrl = async () => {
    if (!srtUrl) {
      setCredentialNotice('Enter a valid SRT receiver address and port first.');
      return;
    }
    try {
      await navigator.clipboard.writeText(srtUrl);
    } catch {
      try {
        const textArea = document.createElement('textarea');
        textArea.value = srtUrl;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.select();
        const copied = document.execCommand('copy');
        textArea.remove();
        if (!copied) throw new Error('Clipboard permission was denied.');
      } catch (error) {
        setCredentialNotice(
          error instanceof Error ? error.message : 'Could not copy the SRT URL.'
        );
        return;
      }
    }
    setCredentialNotice(
      settings.srtPassphrase
        ? 'SRT URL copied. It includes the encryption passphrase; share it securely.'
        : 'SRT URL copied.'
    );
  };

  return (
    <div className="w-full max-w-[1560px] mx-auto px-4 lg:px-6 pt-5 pb-8 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-blue-400">
            Program Output
          </div>
          <h1 className="mt-1 text-xl font-semibold text-slate-100">Go live to another destination</h1>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-slate-400">
            Configure a destination once, then start it with one click. RTMP needs a server URL and
            stream key from your platform; SRT needs the receiver address and port.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-9 px-3 rounded border border-white/10 bg-[#10141c] inline-flex items-center gap-2 text-[11px] font-semibold">
            <span
              className={`w-2 h-2 rounded-full ${
                engine.isActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
              }`}
            />
            {engine.isActive ? 'OUTPUT ACTIVE' : 'OUTPUT READY'}
          </div>
          <button
            type="button"
            disabled={!startRtmpReady && !startSrtReady}
            onClick={handleStartReadyOutputs}
            className="h-9 px-4 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-[11px] font-bold"
          >
            Start configured outputs
          </button>
        </div>
      </header>

      {engine.capabilitiesChecked &&
        (!engine.capabilities.ffmpegAvailable ||
          (!engine.capabilities.rtmpAvailable && !engine.capabilities.srtAvailable)) && (
          <div className="rounded border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
            {engine.capabilityError ||
              (!engine.capabilities.ffmpegAvailable
                ? 'FFmpeg was not found. Reinstall the app or install FFmpeg before starting an output.'
                : 'The installed FFmpeg does not include RTMP or SRT output support.')}
          </div>
        )}

      <details className={`${cardClass} p-4`}>
        <summary className="cursor-pointer select-none text-sm font-semibold text-slate-100">
          Video quality (optional) · {settings.resolution} · {settings.fps} FPS
        </summary>
        <div className="mt-3 space-y-3">
          <div>
            <p className="mt-1 text-[11px] text-slate-400">
              Recommended defaults work for most streams. Selecting 1080p renders the Program canvas natively at 1920×1080.
            </p>
          </div>
          <div className={`text-[10px] ${audioEnabled ? 'text-emerald-300' : 'text-amber-300'}`}>
            {audioEnabled ? 'Program audio is ready' : 'Enable an audio input for Program audio'}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
          <Field label="Resolution">
            <select
              className={selectClass}
              value={settings.resolution}
              disabled={rtmpBusy || srtBusy}
              onChange={(event) =>
                onUpdateSettings({
                  resolution: event.target.value as PgmOutputSettings['resolution'],
                })
              }
            >
              <option value="1280x720">1280 × 720</option>
              <option value="1920x1080">1920 × 1080 (Full HD)</option>
            </select>
          </Field>
          <Field label="Frame rate">
            <select
              className={selectClass}
              value={settings.fps}
              disabled={rtmpBusy || srtBusy}
              onChange={(event) => onUpdateSettings({ fps: Number(event.target.value) as PgmOutputSettings['fps'] })}
            >
              {[25, 30, 50, 60].map((fps) => (
                <option key={fps} value={fps}>{fps} FPS</option>
              ))}
            </select>
          </Field>
          <Field label="Video bitrate">
            <input
              className={inputClass}
              type="number"
              min={2500}
              max={25000}
              step={250}
              value={settings.videoBitrateKbps}
              disabled={rtmpBusy || srtBusy}
              onChange={(event) => onUpdateSettings({ videoBitrateKbps: Number(event.target.value) })}
            />
          </Field>
          <Field label="Audio bitrate">
            <select
              className={selectClass}
              value={settings.audioBitrateKbps}
              disabled={rtmpBusy || srtBusy}
              onChange={(event) => onUpdateSettings({ audioBitrateKbps: Number(event.target.value) })}
            >
              {[128, 160, 192, 256, 320].map((bitrate) => (
                <option key={bitrate} value={bitrate}>{bitrate} Kbps AAC</option>
              ))}
            </select>
          </Field>
          <Field label="Encoder">
            <select
              className={selectClass}
              value={settings.encoder}
              disabled={rtmpBusy || srtBusy}
              onChange={(event) =>
                onUpdateSettings({ encoder: event.target.value as PgmOutputSettings['encoder'] })
              }
            >
              <option value="auto">Auto</option>
              <option value="software">x264 software</option>
              <option value="nvenc" disabled={!engine.capabilities.encoders.nvenc}>NVIDIA NVENC</option>
              <option value="qsv" disabled={!engine.capabilities.encoders.qsv}>Intel Quick Sync</option>
              <option value="amf" disabled={!engine.capabilities.encoders.amf}>AMD AMF</option>
            </select>
          </Field>
          <Field label="Preset">
            <select
              className={selectClass}
              value={settings.encoderPreset}
              disabled={rtmpBusy || srtBusy}
              onChange={(event) =>
                onUpdateSettings({
                  encoderPreset: event.target.value as PgmOutputSettings['encoderPreset'],
                })
              }
            >
              <option value="fast">Fast</option>
              <option value="balanced">Balanced</option>
              <option value="quality">Quality</option>
            </select>
          </Field>
          </div>
        </div>
      </details>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className={`${cardClass} p-4 space-y-3`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">RTMP stream</h2>
              <p className="mt-1 text-[11px] text-slate-400">
                Paste the server and key from YouTube, TikTok, or your streaming platform.
              </p>
            </div>
            <CapabilityBadge available={outputReady('rtmp')} checked={engine.capabilitiesChecked} />
          </div>
          <Field label="Server address">
            <input
              className={inputClass}
              value={settings.rtmpUrl}
              disabled={rtmpBusy}
              onChange={(event) => onUpdateSettings({ rtmpUrl: event.target.value })}
              placeholder="rtmps://server.example/live"
              autoComplete="off"
            />
          </Field>
          <Field label="Stream key (required)">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  className={`${inputClass} pr-10 font-mono`}
                  type={showRtmpKey ? 'text' : 'password'}
                  value={settings.rtmpStreamKey}
                  disabled={rtmpBusy}
                  onChange={(event) => onUpdateSettings({ rtmpStreamKey: event.target.value })}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShowRtmpKey((visible) => !visible)}
                  className="absolute inset-y-0 right-2 text-slate-400 hover:text-white"
                  aria-label={showRtmpKey ? 'Hide RTMP key' : 'Show RTMP key'}
                >
                  {showRtmpKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </Field>
          {!settings.rtmpStreamKey.trim() && (
            <p className="text-[10px] text-amber-200">
              Paste your platform stream key to enable Start.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
            <span>The key is saved securely when you start.</span>
            <details>
              <summary className="cursor-pointer hover:text-slate-300">Credential options</summary>
              <button
                type="button"
                disabled={rtmpBusy}
                onClick={() => void handleClearKey()}
                className="mt-1 h-7 px-2 rounded bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 text-[10px] font-medium"
              >
                Clear saved key
              </button>
            </details>
          </div>
          {credentialNotice && <div className="text-[11px] text-slate-300">{credentialNotice}</div>}
          <div className="flex justify-end">
            {rtmpBusy ? (
              <button
                type="button"
                disabled={rtmpStatus.state === 'stopping'}
                onClick={() => engine.stopOutput('rtmp')}
                className="h-9 px-4 rounded bg-red-600 hover:bg-red-500 disabled:opacity-40 text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5" /> Stop RTMP
              </button>
            ) : (
              <button
                type="button"
                disabled={!startRtmpReady}
                onClick={() => handleStart('rtmp')}
                className="h-9 px-4 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <Radio className="w-3.5 h-3.5" />
                {rtmpStatus.state === 'error' ? 'Retry' : 'Start'}
              </button>
            )}
          </div>
          <OutputStatusCard
            id="rtmp"
            status={rtmpStatus}
            targetBitrateKbps={settings.videoBitrateKbps}
            targetFps={settings.fps}
            onStop={() => engine.stopOutput('rtmp')}
          />
        </section>

        <section className={`${cardClass} p-4 space-y-3`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">SRT receiver</h2>
              <p className="mt-1 text-[11px] text-slate-400">
                Enter the receiver address and port. No stream key is needed.
              </p>
            </div>
            <CapabilityBadge available={outputReady('srt')} checked={engine.capabilitiesChecked} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Field label="Receiver address">
              <input
                className={inputClass}
                value={settings.srtAddress}
                disabled={srtBusy}
                onChange={(event) => onUpdateSettings({ srtAddress: event.target.value })}
                placeholder="receiver.local or IP address"
                autoComplete="off"
              />
            </Field>
            <Field label="Port">
              <input
                className={inputClass}
                type="number"
                min={1}
                max={65535}
                value={settings.srtPort}
                disabled={srtBusy}
                onChange={(event) => onUpdateSettings({ srtPort: Number(event.target.value) })}
              />
            </Field>
            <p className="col-span-full -mt-1 text-[10px] text-slate-500">
              Start the receiver first. In Caller mode, this app sends to the receiver at this address.
            </p>
          </div>
          <details>
            <summary className="cursor-pointer select-none text-[11px] text-slate-400 hover:text-slate-200">
              Advanced SRT options
            </summary>
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Field label="Connection mode">
                <select
                  className={selectClass}
                  value={settings.srtMode}
                  disabled={srtBusy}
                  onChange={(event) =>
                    onUpdateSettings({ srtMode: event.target.value as PgmOutputSettings['srtMode'] })
                  }
                >
                  <option value="caller">Caller</option>
                  <option value="listener">Listener</option>
                  <option value="rendezvous">Rendezvous</option>
                </select>
              </Field>
              <Field label="Latency (ms)">
                <input
                  className={inputClass}
                  type="number"
                  min={20}
                  max={8000}
                  step={10}
                  value={settings.srtLatencyMs}
                  disabled={srtBusy}
                  onChange={(event) => onUpdateSettings({ srtLatencyMs: Number(event.target.value) })}
                />
              </Field>
              <Field label="Stream ID (optional)">
                <input
                  className={inputClass}
                  value={settings.srtStreamId}
                  maxLength={512}
                  disabled={srtBusy}
                  onChange={(event) => onUpdateSettings({ srtStreamId: event.target.value })}
                  placeholder="Optional receiver identifier"
                  autoComplete="off"
                />
              </Field>
              <Field label="Encryption passphrase (optional)">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      className={`${inputClass} pr-10 font-mono`}
                      type={showSrtPassphrase ? 'text' : 'password'}
                      value={settings.srtPassphrase}
                      maxLength={79}
                      disabled={srtBusy}
                      onChange={(event) => onUpdateSettings({ srtPassphrase: event.target.value })}
                      placeholder="10–79 characters"
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSrtPassphrase((visible) => !visible)}
                      className="absolute inset-y-0 right-2 text-slate-400 hover:text-white"
                      aria-label={showSrtPassphrase ? 'Hide SRT passphrase' : 'Show SRT passphrase'}
                    >
                      {showSrtPassphrase ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </Field>
              {(settings.srtPassphrase || hasSavedSrtPassphrase) && (
                <div className="sm:col-span-2 flex justify-between items-center gap-2 text-[10px] text-slate-500">
                  <span>Passphrase is saved securely when you start.</span>
                  <button
                    type="button"
                    disabled={srtBusy}
                    onClick={() => void handleClearSrtPassphrase()}
                    className="h-7 px-2 rounded bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 text-[10px] font-medium"
                  >
                    Clear saved passphrase
                  </button>
                </div>
              )}
            </div>
          </details>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={!srtUrl}
              onClick={() => void handleCopySrtUrl()}
              className="h-8 px-3 rounded bg-white/[0.07] hover:bg-white/[0.13] disabled:opacity-40 text-[10px] font-semibold inline-flex items-center gap-1.5"
            >
              <Copy className="w-3 h-3" />
              {settings.srtMode === 'caller' ? 'Copy OBS listener URL' : 'Copy peer SRT URL'}
            </button>
            <button
              type="button"
              disabled={!startSrtReady || srtTestPhase !== null}
              onClick={() => void handleTestSrt()}
              className="h-8 px-3 rounded bg-white/[0.07] hover:bg-white/[0.13] disabled:opacity-40 text-[10px] font-semibold"
            >
              {srtTestPhase ? 'Testing…' : 'Test connection (5 sec)'}
            </button>
          </div>
          <p className="text-[10px] text-slate-500">
            Test sends the actual Program video and audio when the receiver connects.
          </p>
          <details>
            <summary className="cursor-pointer select-none text-[11px] text-slate-400 hover:text-slate-200">
              Receive this feed in OBS
            </summary>
            <ol className="mt-2 list-decimal pl-4 space-y-1 text-[10px] leading-relaxed text-slate-400">
              <li>Add a Media Source and turn off Local File.</li>
              <li>Paste the copied URL into OBS. Caller mode copies a Listener URL for OBS.</li>
              <li>Allow SRT/UDP through Windows Firewall; this app's Caller destination must be the receiver PC's LAN IP.</li>
              <li>Use the same Stream ID and passphrase on both ends if configured.</li>
            </ol>
          </details>
          <div className="flex justify-end">
            {srtBusy ? (
              <button
                type="button"
                disabled={srtStatus.state === 'stopping'}
                onClick={() => engine.stopOutput('srt')}
                className="h-9 px-4 rounded bg-red-600 hover:bg-red-500 disabled:opacity-40 text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5" /> Stop SRT
              </button>
            ) : (
              <button
                type="button"
                disabled={!startSrtReady}
                onClick={() => handleStart('srt')}
                className="h-9 px-4 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <Radio className="w-3.5 h-3.5" /> {srtStatus.state === 'error' ? 'Retry' : 'Start'}
              </button>
            )}
          </div>
          <OutputStatusCard
            id="srt"
            status={srtStatus}
            targetBitrateKbps={settings.videoBitrateKbps}
            targetFps={settings.fps}
            onStop={() => engine.stopOutput('srt')}
          />
        </section>
      </div>

      <details className={`${cardClass} p-4`}>
        <summary className="cursor-pointer select-none flex items-center gap-2 text-sm font-semibold">
          <AlertTriangle className="w-4 h-4 text-amber-300" />
          Other output types
        </summary>
        <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
          Virtual camera/audio, NDI, Spout2, and SDI/HDMI need additional drivers or vendor hardware
          not included in this app build. They are not shown as working outputs.
        </p>
      </details>
      <p className="text-[10px] text-slate-500">
        {engine.capabilitiesChecked
          ? `${engine.capabilities.rtmpAvailable ? 'RTMP ready' : 'RTMP unavailable'} · ${engine.capabilities.srtAvailable ? 'SRT ready' : 'SRT unavailable'}`
          : 'Checking output support...'}
        {' · '}Only the live Program video and audio are sent.
      </p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 min-w-0">
      <span className="text-[10px] font-medium text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function CapabilityBadge({ available, checked }: { available: boolean; checked: boolean }) {
  return (
    <span
      className={`h-6 px-2 rounded inline-flex items-center gap-1 text-[10px] font-semibold ${
        !checked
          ? 'bg-white/[0.06] text-slate-400'
          : available
          ? 'bg-emerald-500/10 text-emerald-300'
          : 'bg-amber-500/10 text-amber-300'
      }`}
    >
      {!checked ? (
        <Loader2 className="w-3 h-3 animate-spin" />
      ) : available ? (
        <CheckCircle2 className="w-3 h-3" />
      ) : (
        <AlertTriangle className="w-3 h-3" />
      )}
      {!checked ? 'Checking' : available ? 'Available' : 'Unavailable'}
    </span>
  );
}
