import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  Gauge,
  Link2,
  Loader2,
  QrCode,
  Radio,
  RefreshCw,
  Square,
  Unlink,
  X,
} from 'lucide-react';
import {
  HardwareScanResult,
  StreamFrameRate,
  StreamPrivacy,
  StreamResolution,
  StreamSettings,
} from '../../types/broadcast';
import { YouTubeStreamerStatus } from '../../hooks/useYouTubeStreamer';
import { formatTimecode } from '../../utils/formatters';
import { scanHardwareAndOptimize } from '../../utils/hardwareScanner';

interface StreamSetupViewProps {
  settings: StreamSettings;
  onUpdateSettings: (patch: Partial<StreamSettings>) => void;
  streamer: YouTubeStreamerStatus;
  onToggleLive: () => void;
  audioEnabled: boolean;
  activeCamerasCount: number;
  lastScan: HardwareScanResult | null;
  onSaveScan: (result: HardwareScanResult) => void;
  compact?: boolean;
}

interface TikTokAutoSettings {
  tiktokEnabled: boolean;
  tiktokRtmpUrl: string;
  fps: 30 | 60;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
}

interface TikTokAuthStatus {
  configured: boolean;
  connected: boolean;
  reauthRequired?: boolean;
  displayName: string;
  avatarUrl: string;
  redirectUri: string;
  registeredRedirectUri: string;
  redirectUriMode: 'desktop' | 'web';
  redirectUriValid: boolean;
  redirectUriError: string;
  autoSettings?: TikTokAutoSettings;
}

export function StreamSetupView({
  settings,
  onUpdateSettings,
  streamer,
  onToggleLive,
  audioEnabled,
  activeCamerasCount,
  lastScan,
  onSaveScan,
  compact = false,
}: StreamSetupViewProps) {
  const [showYtKey, setShowYtKey] = useState(false);
  const [showTtKey, setShowTtKey] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [appliedBanner, setAppliedBanner] = useState(false);

  // TikTok OAuth status
  const [ttAuth, setTtAuth] = useState<TikTokAuthStatus>({
    configured: false,
    connected: false,
    displayName: '',
    avatarUrl: '',
    redirectUri: `${window.location.origin}/auth/callback`,
    registeredRedirectUri: '',
    redirectUriMode: 'web',
    redirectUriValid: false,
    redirectUriError: '',
  });
  const [ttConnecting, setTtConnecting] = useState(false);
  const [ttError, setTtError] = useState<string | null>(null);
  const [ttCredentialNotice, setTtCredentialNotice] = useState<string | null>(null);
  const [ttConnectionTest, setTtConnectionTest] = useState<string | null>(null);
  const [testingTtConnection, setTestingTtConnection] = useState(false);
  const [ttAutoBanner, setTtAutoBanner] = useState(false);
  const [showManualTt, setShowManualTt] = useState(false);

  // TikTok QR Code Login modal state
  const [qrOpen, setQrOpen] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [qrStatus, setQrStatus] = useState<'new' | 'scanned' | 'confirmed' | 'expired' | 'error'>('new');
  const [qrSecondsLeft, setQrSecondsLeft] = useState(0);
  const [qrError, setQrError] = useState<string | null>(null);
  const qrSessionIdRef = useRef<string | null>(null);
  const qrPollRef = useRef<number | null>(null);
  const qrTimerRef = useRef<number | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  const isBusy =
    streamer.state === 'connecting' ||
    streamer.state === 'live' ||
    streamer.state === 'stopping';

  const applyTikTokAutoSettings = (auto?: TikTokAutoSettings) => {
    const defaults = auto || {
      tiktokEnabled: true,
      tiktokRtmpUrl: 'rtmps://push-rtmp-l1-tt02.tiktokcdn.com/live',
      fps: 30 as 30 | 60,
      videoBitrateKbps: 3500,
      audioBitrateKbps: 128,
    };
    onUpdateSettings({
      tiktokEnabled: true,
      tiktokRtmpUrl: settings.tiktokRtmpUrl.trim() || defaults.tiktokRtmpUrl,
      fps: defaults.fps,
      videoBitrateKbps: settings.videoBitrateKbps || defaults.videoBitrateKbps,
      audioBitrateKbps: settings.audioBitrateKbps || defaults.audioBitrateKbps,
    });
    setTtAutoBanner(true);
    window.setTimeout(() => setTtAutoBanner(false), 5000);
  };

  const stopQrPolling = () => {
    if (qrPollRef.current !== null) {
      window.clearInterval(qrPollRef.current);
      qrPollRef.current = null;
    }
    if (qrTimerRef.current !== null) {
      window.clearInterval(qrTimerRef.current);
      qrTimerRef.current = null;
    }
    qrSessionIdRef.current = null;
  };

  const closeQrModal = () => {
    stopQrPolling();
    setQrOpen(false);
    setQrImage(null);
    setQrError(null);
    setQrStatus('new');
    setQrSecondsLeft(0);
  };

  const fetchTikTokStatus = async (
    autoApply = false
  ): Promise<TikTokAuthStatus | null> => {
    try {
      const resp = await fetch('/api/auth/tiktok/status', { credentials: 'include' });
      if (resp.ok) {
        const data = (await resp.json()) as TikTokAuthStatus;
        setTtAuth(data);
        if (data.reauthRequired) {
          setTtError('TikTok authorization expired. Reconnect your account to renew access.');
        }
        if (autoApply && data.connected) {
          applyTikTokAutoSettings(data.autoSettings);
        }
        return data;
      }
    } catch {}
    return null;
  };

  useEffect(() => {
    void fetchTikTokStatus(false);
    return () => {
      stopQrPolling();
      if (pollRef.current !== null) window.clearInterval(pollRef.current);
    };
  }, []);

  useEffect(() => {
    const desktop = window.bryneticDesktop;
    if (!desktop?.isDesktop) return;
    let cancelled = false;
    desktop
      .getTikTokStreamCredentials()
      .then((credentials) => {
        if (cancelled) return;
        onUpdateSettings({
          ...(credentials.rtmpUrl ? { tiktokRtmpUrl: credentials.rtmpUrl } : {}),
          tiktokStreamKey: credentials.streamKey,
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setTtCredentialNotice(
            err instanceof Error ? err.message : 'Could not load saved TikTok credentials.'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.provider !== 'tiktok') return;

      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
      popupRef.current = null;
      setTtConnecting(false);

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        setTtError(null);
        void fetchTikTokStatus(true);
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        setTtError(event.data?.error || 'TikTok authorization failed.');
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, [onUpdateSettings, settings.tiktokRtmpUrl, settings.videoBitrateKbps, settings.audioBitrateKbps]);

  const handleStartQrLogin = async () => {
    stopQrPolling();
    setQrOpen(true);
    setQrLoading(true);
    setQrError(null);
    setQrImage(null);
    setQrStatus('new');
    setTtError(null);

    try {
      const resp = await fetch('/api/auth/tiktok/qrcode', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await resp.json();
      if (!resp.ok || !data.qrImageDataUrl || !data.qrSessionId) {
        setQrLoading(false);
        setQrStatus('error');
        setQrError(
          data.error ||
            'TikTok QR login is not enabled on this developer app yet. Use Login with TikTok instead.'
        );
        return;
      }

      qrSessionIdRef.current = data.qrSessionId;
      setQrImage(data.qrImageDataUrl);
      setQrSecondsLeft(Number(data.expiresInSeconds) || 300);
      setQrLoading(false);

      qrTimerRef.current = window.setInterval(() => {
        setQrSecondsLeft((prev) => {
          if (prev <= 1) {
            stopQrPolling();
            setQrStatus('expired');
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      qrPollRef.current = window.setInterval(async () => {
        const sid = qrSessionIdRef.current;
        if (!sid) return;
        try {
          const checkResp = await fetch('/api/auth/tiktok/qrcode/check', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ qrSessionId: sid }),
          });
          const checkData = await checkResp.json();
          if (checkData.status === 'confirmed' && checkData.connected) {
            stopQrPolling();
            setQrStatus('confirmed');
            setTtAuth((prev) => ({
              ...prev,
              connected: true,
              displayName: checkData.displayName || 'TikTok Creator',
              avatarUrl: checkData.avatarUrl || '',
            }));
            applyTikTokAutoSettings(checkData.autoSettings);
            window.setTimeout(() => closeQrModal(), 1000);
          } else if (checkData.status === 'scanned') {
            setQrStatus('scanned');
          } else if (checkData.status === 'expired') {
            stopQrPolling();
            setQrStatus('expired');
          } else if (checkData.status === 'error') {
            stopQrPolling();
            setQrStatus('error');
            setQrError(checkData.error || 'QR verification failed.');
          }
        } catch {}
      }, 2500);
    } catch {
      setQrLoading(false);
      setQrStatus('error');
      setQrError('Could not contact server to generate TikTok QR code.');
    }
  };

  const handleConnectTikTok = async () => {
    setTtError(null);
    setTtConnecting(true);
    try {
      const resp = await fetch('/api/auth/tiktok/url', { credentials: 'include' });
      const data = await resp.json();
      if (!resp.ok || !data.url) {
        setTtConnecting(false);
        setTtError(
          data.error || 'Add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in Settings > Secrets to authorize.'
        );
        return;
      }

      const popup = window.open(data.url, 'tiktok_oauth', 'width=560,height=720');
      if (!popup) {
        setTtConnecting(false);
        setTtError('Popup blocked. Allow popups for this site or try Scan QR Code.');
        return;
      }

      popupRef.current = popup;
      pollRef.current = window.setInterval(() => {
        if (!popup.closed) return;
        if (pollRef.current !== null) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
        }
        popupRef.current = null;
        setTtConnecting(false);
        void fetchTikTokStatus(true).then((status) => {
          if (status && !status.connected) {
            setTtError(
              'TikTok login did not complete. If TikTok reported “client_key”, verify the Client Key, Desktop Login Kit product, and registered redirect pattern in the Developer Portal.'
            );
          }
        });
      }, 500);
    } catch {
      setTtConnecting(false);
      setTtError('Could not start TikTok authorization.');
    }
  };

  const handleDisconnectTikTok = async () => {
    try {
      await fetch('/api/auth/tiktok/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      await fetchTikTokStatus(false);
      setTtAutoBanner(false);
    } catch {}
  };

  const handleSaveTikTokCredentials = async () => {
    setTtCredentialNotice(null);
    const desktop = window.bryneticDesktop;
    if (!desktop?.isDesktop) {
      setTtCredentialNotice('Encrypted credential saving is available in the Windows desktop app.');
      return;
    }
    try {
      await desktop.saveTikTokStreamCredentials({
        rtmpUrl: settings.tiktokRtmpUrl.trim(),
        streamKey: settings.tiktokStreamKey.trim(),
      });
      setTtCredentialNotice('TikTok RTMP settings saved using Windows secure storage.');
    } catch (err) {
      setTtCredentialNotice(
        err instanceof Error ? err.message : 'Could not securely save TikTok credentials.'
      );
    }
  };

  const handleClearTikTokCredentials = async () => {
    setTtCredentialNotice(null);
    try {
      await window.bryneticDesktop?.clearTikTokStreamCredentials();
      onUpdateSettings({ tiktokStreamKey: '' });
      setTtCredentialNotice(
        window.bryneticDesktop?.isDesktop
          ? 'Saved TikTok stream key cleared.'
          : 'TikTok stream key cleared from this session.'
      );
    } catch (err) {
      setTtCredentialNotice(
        err instanceof Error ? err.message : 'Could not clear saved TikTok credentials.'
      );
    }
  };

  const handleTestTikTokConnection = async () => {
    setTestingTtConnection(true);
    setTtConnectionTest(null);
    try {
      const response = await fetch('/api/stream/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: 'tiktok',
          rtmpUrl: settings.tiktokRtmpUrl.trim(),
        }),
      });
      const result = (await response.json()) as { message?: string; error?: string };
      setTtConnectionTest(
        response.ok
          ? result.message || 'TikTok ingest server is reachable.'
          : result.error || `Connection test failed (${response.status}).`
      );
    } catch (err) {
      setTtConnectionTest(
        err instanceof Error ? err.message : 'Could not test the TikTok ingest connection.'
      );
    } finally {
      setTestingTtConnection(false);
    }
  };

  const handleRunScan = async () => {
    setScanning(true);
    setAppliedBanner(false);
    const result = await scanHardwareAndOptimize();
    onSaveScan(result);
    setScanning(false);
  };

  const handleApplyOptimized = () => {
    if (!lastScan) return;
    onUpdateSettings({
      resolution: lastScan.recommended.resolution,
      fps: lastScan.recommended.fps,
      videoBitrateKbps: lastScan.recommended.videoBitrateKbps,
      audioBitrateKbps: lastScan.recommended.audioBitrateKbps,
      recordResolution: lastScan.recommended.recordResolution,
      recordBitrateKbps: lastScan.recommended.recordBitrateKbps,
    });
    setAppliedBanner(true);
    window.setTimeout(() => setAppliedBanner(false), 3000);
  };

  const copyText = (field: string, value: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedField(field);
    window.setTimeout(() => setCopiedField(null), 1600);
  };

  const activeDestinationsCount =
    (settings.youtubeEnabled ? 1 : 0) + (settings.tiktokEnabled ? 1 : 0);

  const checklist = [
    { label: 'Server FFmpeg relay ready', done: streamer.relayAvailable },
    { label: `${activeCamerasCount} input sources loaded`, done: activeCamerasCount > 0 },
    {
      label: 'YouTube stream key ready',
      done: settings.youtubeEnabled && settings.streamKey.trim().length >= 6,
    },
    {
      label: 'TikTok LIVE Center key ready',
      done: settings.tiktokEnabled && settings.tiktokStreamKey.trim().length >= 6,
    },
    {
      label: 'Microphone audio connected (optional)',
      done: audioEnabled,
    },
  ];

  const statusTone =
    streamer.state === 'live'
      ? 'text-red-400'
      : streamer.state === 'connecting' || streamer.state === 'stopping'
      ? 'text-blue-400'
      : streamer.state === 'error'
      ? 'text-red-400'
      : streamer.relayAvailable
      ? 'text-emerald-400'
      : 'text-slate-400';

  const statusLabel =
    streamer.state === 'live'
      ? streamer.message
      : streamer.state === 'connecting'
      ? streamer.message || 'Connecting...'
      : streamer.state === 'stopping'
      ? 'Stopping stream...'
      : streamer.state === 'error'
      ? 'Stream error'
      : !streamer.relayChecked
      ? 'Checking streaming relay...'
      : streamer.relayAvailable
      ? `Relay ready · ${activeDestinationsCount} destination${activeDestinationsCount === 1 ? '' : 's'} enabled`
      : 'Server FFmpeg relay unavailable';

  const ytTarget = streamer.targets.find((t) => t.platform === 'youtube');
  const ttTarget = streamer.targets.find((t) => t.platform === 'tiktok');
  const configuredStreamCount =
    Number(settings.youtubeEnabled && settings.streamKey.trim().length >= 6) +
    Number(settings.tiktokEnabled && settings.tiktokStreamKey.trim().length >= 6);
  const expectedTotalBitrate =
    (settings.videoBitrateKbps + settings.audioBitrateKbps) *
    Math.max(1, configuredStreamCount);
  const outputRatio =
    expectedTotalBitrate > 0 ? streamer.bitrateKbps / expectedTotalBitrate : 0;
  const outputHealth =
    streamer.state !== 'live'
      ? 'Waiting'
      : outputRatio >= 0.75
      ? 'Healthy'
      : outputRatio >= 0.35
      ? 'Reduced'
      : 'Low';

  if (compact) {
    return (
      <div className="space-y-1.5">
        {streamer.error && (
          <div
            role="alert"
            className="bg-red-950/40 border border-red-500/40 rounded px-2.5 py-1 flex items-center justify-between gap-2 text-[11px] text-red-200"
          >
            <span className="truncate">{streamer.error}</span>
            <button
              type="button"
              onClick={streamer.clearError}
              className="text-red-300 hover:text-white shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5 items-stretch">
          {/* Col 1: YouTube Live */}
          <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-2.5 flex flex-col justify-between gap-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-slate-100">YouTube Live</span>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.youtubeEnabled}
                  disabled={isBusy}
                  onChange={(e) => onUpdateSettings({ youtubeEnabled: e.target.checked })}
                  className="accent-blue-500 w-3.5 h-3.5"
                />
                <span>On</span>
              </label>
            </div>
            <select
              aria-label="YouTube RTMPS ingest preset"
              value={settings.rtmpUrl}
              disabled={isBusy || !settings.youtubeEnabled}
              onChange={(e) => onUpdateSettings({ rtmpUrl: e.target.value })}
              className="w-full h-7 px-2 rounded bg-[#131720] border border-white/10 font-mono text-[10.5px] text-slate-100 disabled:opacity-50"
            >
              <option value="rtmps://a.rtmps.youtube.com/live2">Primary RTMPS (443)</option>
              <option value="rtmps://b.rtmps.youtube.com/live2?backup=1">Backup RTMPS (443)</option>
            </select>
            <div className="flex gap-1.5">
              <div className="relative flex-1 min-w-0">
                <input
                  type={showYtKey ? 'text' : 'password'}
                  value={settings.streamKey}
                  disabled={isBusy || !settings.youtubeEnabled}
                  onChange={(e) => onUpdateSettings({ streamKey: e.target.value })}
                  placeholder="YouTube stream key"
                  autoComplete="off"
                  className="w-full h-7 pl-2 pr-7 rounded bg-[#131720] border border-white/10 font-mono text-[10.5px] text-slate-100 placeholder:text-slate-600 disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => setShowYtKey((prev) => !prev)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                >
                  {showYtKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="button"
                disabled={!settings.streamKey}
                onClick={() => copyText('yt-key', settings.streamKey)}
                className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-slate-200"
                title="Copy YouTube key"
              >
                {copiedField === 'yt-key' ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
              </button>
            </div>
            <div className="text-[10px] text-slate-500 truncate">
              {ytTarget ? ytTarget.message : 'Encrypted RTMPS · session memory only'}
            </div>
          </div>

          {/* Col 2: TikTok Live (Login & QR Code Authorization + Auto Settings) */}
          <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-2.5 flex flex-col justify-between gap-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-slate-100">TikTok Live</span>
              <div className="flex items-center gap-2">
                {ttAuth.connected && (
                  <button
                    type="button"
                    onClick={handleDisconnectTikTok}
                    className="text-[10px] text-slate-400 hover:text-red-300 font-medium"
                  >
                    Unlink
                  </button>
                )}
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.tiktokEnabled}
                    disabled={isBusy}
                    onChange={(e) => onUpdateSettings({ tiktokEnabled: e.target.checked })}
                    className="accent-blue-500 w-3.5 h-3.5"
                  />
                  <span>On</span>
                </label>
              </div>
            </div>

            {ttAuth.connected ? (
              <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/25 rounded px-2 py-1.5">
                {ttAuth.avatarUrl ? (
                  <img
                    src={ttAuth.avatarUrl}
                    alt={ttAuth.displayName}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover shrink-0 border border-emerald-400/40"
                  />
                ) : (
                  <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-[11px] font-semibold shrink-0">
                    {(ttAuth.displayName || 'T')[0]}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-slate-100 truncate">
                    {ttAuth.displayName || 'TikTok Linked'}
                  </div>
                  <div className="text-[9.5px] text-emerald-400 truncate">
                    Account linked · RTMP key from LIVE Center required
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleConnectTikTok}
                  disabled={ttConnecting}
                  className="h-7 px-2 rounded bg-slate-100 hover:bg-white disabled:opacity-50 text-slate-950 text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  {ttConnecting ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Link2 className="w-3 h-3" />
                  )}
                  <span>{ttConnecting ? 'Linking...' : 'Login'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartQrLogin}
                  className="h-7 px-2 rounded bg-white/[0.08] hover:bg-white/[0.15] text-slate-100 text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <QrCode className="w-3 h-3 text-cyan-400" />
                  <span>Scan QR</span>
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-500 truncate">
                {ttError
                  ? ttError
                  : ttAutoBanner
                  ? 'Settings auto-applied!'
                  : ttTarget
                  ? ttTarget.message
                  : ttAuth.connected
                  ? settings.tiktokStreamKey
                    ? 'RTMP key configured'
                    : 'LIVE Center RTMP key required'
                  : 'Sign in or scan QR to auto-setup'}
              </span>
              <button
                type="button"
                onClick={() => setShowManualTt((v) => !v)}
                className="text-[9.5px] text-slate-400 hover:text-slate-200 inline-flex items-center gap-0.5 shrink-0"
              >
                <span>Manual</span>
                {showManualTt ? <ChevronUp className="w-2.5 h-2.5" /> : <ChevronDown className="w-2.5 h-2.5" />}
              </button>
            </div>

            {showManualTt && (
              <div className="grid grid-cols-2 gap-1 pt-0.5">
                <input
                  type="text"
                  value={settings.tiktokRtmpUrl}
                  disabled={isBusy}
                  onChange={(e) => onUpdateSettings({ tiktokRtmpUrl: e.target.value })}
                  placeholder="RTMPS URL"
                  className="h-6 px-1.5 rounded bg-[#131720] border border-white/10 font-mono text-[9.5px] text-slate-200"
                />
                <input
                  type={showTtKey ? 'text' : 'password'}
                  value={settings.tiktokStreamKey}
                  disabled={isBusy}
                  onChange={(e) => onUpdateSettings({ tiktokStreamKey: e.target.value })}
                  placeholder="LIVE key (opt.)"
                  autoComplete="off"
                  className="h-6 px-1.5 rounded bg-[#131720] border border-white/10 font-mono text-[9.5px] text-slate-200"
                />
              </div>
            )}
          </div>

          {/* Col 3: Encoding & Broadcast */}
          <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-2.5 flex flex-col justify-between gap-1.5 min-w-0">
            <div className="grid grid-cols-[1fr_82px] gap-1.5">
              <input
                type="text"
                value={settings.broadcastTitle}
                onChange={(e) => onUpdateSettings({ broadcastTitle: e.target.value })}
                placeholder="Service title"
                className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11px] text-slate-100 min-w-0"
              />
              <select
                value={settings.privacy}
                onChange={(e) => onUpdateSettings({ privacy: e.target.value as StreamPrivacy })}
                className="h-7 px-1.5 rounded bg-[#131720] border border-white/10 text-[10.5px] text-slate-100"
              >
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </div>
            <div className="grid grid-cols-4 gap-1">
              <select
                value={settings.resolution}
                disabled={isBusy}
                onChange={(e) => onUpdateSettings({ resolution: e.target.value as StreamResolution })}
                aria-label="Stream resolution"
                className="h-7 px-1 rounded bg-[#131720] border border-white/10 font-mono text-[10px] text-slate-100"
              >
                <option value="1280x720">720p</option>
                <option value="1920x1080">1080p</option>
              </select>
              <select
                value={settings.fps}
                disabled={isBusy}
                onChange={(e) => onUpdateSettings({ fps: Number(e.target.value) as StreamFrameRate })}
                aria-label="Frame rate"
                className="h-7 px-1 rounded bg-[#131720] border border-white/10 font-mono text-[10px] text-slate-100"
              >
                <option value={25}>25fps</option>
                <option value={30}>30fps</option>
                <option value={50}>50fps</option>
                <option value={60}>60fps</option>
              </select>
              <select
                value={settings.videoBitrateKbps}
                disabled={isBusy}
                onChange={(e) => onUpdateSettings({ videoBitrateKbps: Number(e.target.value) })}
                aria-label="Stream bitrate"
                className="h-7 px-1 rounded bg-[#131720] border border-white/10 font-mono text-[10px] text-slate-100"
              >
                <option value={2500}>2.5M</option>
                <option value={3000}>3.0M</option>
                <option value={4000}>4.0M</option>
                <option value={4500}>4.5M</option>
                <option value={6000}>6.0M</option>
                <option value={8000}>8.0M</option>
                <option value={12000}>12.0M</option>
                <option value={16000}>16.0M</option>
                <option value={20000}>20.0M</option>
                <option value={25000}>25.0M</option>
              </select>
              <select
                value={settings.recordBitrateKbps}
                disabled={isBusy}
                onChange={(e) => onUpdateSettings({ recordBitrateKbps: Number(e.target.value) })}
                aria-label="Record bitrate"
                className="h-7 px-1 rounded bg-[#131720] border border-white/10 font-mono text-[10px] text-slate-100"
              >
                <option value={4000}>R4M</option>
                <option value={6000}>R6M</option>
                <option value={8000}>R8M</option>
                <option value={12000}>R12M</option>
                <option value={16000}>R16M</option>
                <option value={25000}>R25M</option>
              </select>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.recordWhileStreaming}
                onChange={(e) => onUpdateSettings({ recordWhileStreaming: e.target.checked })}
                className="accent-blue-500 w-3.5 h-3.5"
              />
              <span className="truncate">Auto-record WebM while live</span>
            </label>
          </div>

          {/* Col 4: Optimizer, Checklist & Go Live */}
          <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-2.5 flex flex-col justify-between gap-1.5 min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={handleRunScan}
                disabled={scanning}
                className="flex-1 h-7 px-2 rounded bg-white/[0.08] hover:bg-white/[0.15] text-slate-100 text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                {scanning ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Cpu className="w-3 h-3" />
                )}
                <span>{scanning ? 'Scanning...' : 'Optimize PC'}</span>
              </button>
              {lastScan && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleApplyOptimized}
                  className="h-7 px-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-semibold whitespace-nowrap"
                >
                  {appliedBanner ? 'Done!' : 'Apply'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px]">
              {checklist.slice(0, 4).map((item) => (
                <span key={item.label} className="inline-flex items-center gap-1 whitespace-nowrap">
                  {item.done ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  ) : (
                    <Circle className="w-3 h-3 text-slate-600 shrink-0" />
                  )}
                  <span className={item.done ? 'text-slate-200' : 'text-slate-500'}>
                    {item.label.startsWith('Server')
                      ? 'Relay'
                      : item.label.includes('input')
                      ? `${activeCamerasCount} Cams`
                      : item.label.startsWith('YouTube')
                      ? 'YT Key'
                      : 'TikTok'}
                  </span>
                </span>
              ))}
            </div>

            <div className="text-[10px] truncate font-medium">
              <span className={statusTone}>{statusLabel}</span>
            </div>

            <button
              type="button"
              onClick={onToggleLive}
              disabled={streamer.state === 'stopping'}
              className={`w-full h-8 rounded text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                streamer.state === 'live' || streamer.state === 'connecting'
                  ? 'bg-red-600 hover:bg-red-500 text-white'
                  : 'bg-blue-600 hover:bg-blue-500 text-white'
              }`}
            >
              {streamer.state === 'connecting' || streamer.state === 'stopping' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : streamer.state === 'live' ? (
                <Square className="w-3 h-3 fill-current" />
              ) : (
                <Radio className="w-3.5 h-3.5" />
              )}
              <span>
                {streamer.state === 'live'
                  ? `End · ${formatTimecode(streamer.elapsedSeconds)}`
                  : streamer.state === 'connecting'
                  ? 'Cancel'
                  : 'Go Live Now'}
              </span>
            </button>
          </div>
        </div>
        {qrOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-[340px] bg-[#131720] border border-white/[0.12] rounded-lg shadow-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-cyan-400" />
                  <h3 className="font-display text-[15px] font-semibold text-slate-100">
                    Scan with TikTok
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeQrModal}
                  aria-label="Close QR login"
                  className="w-7 h-7 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-4 flex flex-col items-center justify-center gap-3 min-h-[248px]">
                {qrLoading ? (
                  <div className="flex flex-col items-center gap-2 text-slate-400 text-[12px]">
                    <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    <span>Generating TikTok QR code...</span>
                  </div>
                ) : qrStatus === 'confirmed' ? (
                  <div className="flex flex-col items-center gap-2 text-emerald-400 text-[13px] font-medium">
                    <CheckCircle2 className="w-10 h-10" />
                    <span>Authorized! Settings auto-applied</span>
                  </div>
                ) : qrImage && (qrStatus === 'new' || qrStatus === 'scanned') ? (
                  <>
                    <div className="bg-white p-2 rounded-md">
                      <img src={qrImage} alt="TikTok QR login code" className="w-[184px] h-[184px]" />
                    </div>
                    <div className="text-center space-y-0.5">
                      <div className={`text-[12px] font-medium ${qrStatus === 'scanned' ? 'text-cyan-300' : 'text-slate-200'}`}>
                        {qrStatus === 'scanned' ? 'Scanned! Tap Confirm on your phone' : 'Open TikTok app & scan this code'}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        Expires in {Math.floor(qrSecondsLeft / 60)}:{String(qrSecondsLeft % 60).padStart(2, '0')}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-3 text-center">
                    <AlertCircle className="w-7 h-7 text-amber-400" />
                    <p className="text-[11.5px] text-slate-300 leading-relaxed">
                      {qrError || 'QR code expired. Generate a new one to try again.'}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleStartQrLogin}
                        className="h-8 px-3 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[11.5px] font-medium inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Retry QR</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeQrModal();
                          void handleConnectTikTok();
                        }}
                        className="h-8 px-3 rounded bg-slate-100 hover:bg-white text-slate-950 text-[11.5px] font-semibold inline-flex items-center gap-1.5"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Login Popup</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <p className="text-[10.5px] text-slate-500 text-center leading-relaxed">
                Account authorization does not provide LIVE RTMP access or a stream key. LIVE access is controlled by TikTok.
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto w-full p-4 lg:p-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div>
          <h1 className="font-display text-[22px] font-semibold tracking-tight text-slate-100">
            Streaming Destinations & Optimization
          </h1>
          <p className={`text-[13px] mt-0.5 font-medium ${statusTone}`}>
            {statusLabel}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleLive}
          disabled={streamer.state === 'stopping'}
          className={`px-4 py-2 rounded-md text-[13px] font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap disabled:opacity-60 ${
            streamer.state === 'live' || streamer.state === 'connecting'
              ? 'bg-red-600 hover:bg-red-500 text-white'
              : 'bg-blue-600 hover:bg-blue-500 text-white'
          }`}
        >
          {streamer.state === 'connecting' || streamer.state === 'stopping' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : streamer.state === 'live' ? (
            <Square className="w-3.5 h-3.5 fill-current" />
          ) : (
            <Radio className="w-4 h-4" />
          )}
          <span>
            {streamer.state === 'live'
              ? `End Stream · ${formatTimecode(streamer.elapsedSeconds)}`
              : streamer.state === 'connecting'
              ? 'Cancel Connection'
              : streamer.state === 'stopping'
              ? 'Stopping...'
              : 'Go Live Now'}
          </span>
        </button>
      </div>

      {/* Real relay error banner */}
      {streamer.error && (
        <div
          role="alert"
          className="bg-red-950/40 border border-red-500/40 rounded-md px-4 py-3 flex items-start justify-between gap-3 text-[13px] text-red-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{streamer.error}</span>
          </div>
          <button
            type="button"
            onClick={streamer.clearError}
            className="text-[12px] text-red-300 hover:text-white shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Active stream telemetry bar */}
      {(streamer.state === 'live' || streamer.state === 'connecting') && (
        <div className="bg-[#131720] border border-red-500/40 rounded-md p-4 grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-5 gap-4">
          <div>
            <div className="text-[11px] text-slate-400">Duration</div>
            <div className="font-mono tabular-nums text-[22px] font-semibold text-slate-100 mt-0.5">
              {formatTimecode(streamer.elapsedSeconds)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Encoder FPS</div>
            <div className="font-mono tabular-nums text-[22px] font-semibold text-slate-100 mt-0.5">
              {streamer.fps > 0 ? `${streamer.fps.toFixed(1)}` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Outbound Bitrate</div>
            <div className="font-mono tabular-nums text-[22px] font-semibold text-slate-100 mt-0.5">
              {streamer.bitrateKbps > 0 ? `${streamer.bitrateKbps} kbps` : '—'}
            </div>
            <div className="text-[10px] text-slate-400">
              Target {expectedTotalBitrate.toLocaleString()} kbps
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Frames Transmitted</div>
            <div className="font-mono tabular-nums text-[22px] font-semibold text-slate-100 mt-0.5">
              {streamer.frames.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Dropped Frames</div>
            <div className="font-mono tabular-nums text-[22px] font-semibold text-slate-100 mt-0.5">
              {streamer.droppedFrames.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Outbound Health</div>
            <div className="font-mono tabular-nums text-[22px] font-semibold text-slate-100 mt-0.5">
              {outputHealth}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Encoding / Audio</div>
            <div className="text-[12px] font-medium text-slate-100 mt-1">
              {streamer.targets[0]?.encoder || 'Starting'} ·{' '}
              {streamer.audioTrackAvailable ? 'Mixer audio' : 'Silent audio'}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              {streamer.targets.map((target) => `${target.platform} ${target.resolution}`).join(' · ')}
            </div>
          </div>
        </div>
      )}

      {/* Hardware Scanner & Auto-Optimizer */}
      <section className="bg-[#131720] border border-white/[0.08] rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Gauge className="w-5 h-5 text-blue-400 shrink-0" />
            <div>
              <h2 className="font-display text-[15px] font-semibold text-slate-100">
                Auto Hardware Optimizer
              </h2>
              <p className="text-[12px] text-slate-400">
                Scan CPU, RAM, GPU renderer, and frame speed to apply the best stream & record settings
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {lastScan && (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleApplyOptimized}
                className="h-9 px-3.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{appliedBanner ? 'Applied!' : 'Apply Recommended'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRunScan}
              disabled={scanning}
              className="h-9 px-3.5 rounded bg-slate-100 hover:bg-white disabled:opacity-60 text-slate-950 text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {scanning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Cpu className="w-3.5 h-3.5" />
              )}
              <span>{scanning ? 'Scanning Hardware...' : 'Scan Computer & Optimize'}</span>
            </button>
          </div>
        </div>

        {lastScan && (
          <div className="border-t border-white/[0.08] pt-4 space-y-3">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-[12px]">
              <div className="bg-[#0B0E14] rounded p-3">
                <div className="text-slate-500">CPU Threads</div>
                <div className="font-mono tabular-nums text-[16px] font-semibold text-slate-100 mt-0.5">
                  {lastScan.cpuCores} cores
                </div>
              </div>
              <div className="bg-[#0B0E14] rounded p-3">
                <div className="text-slate-500">System RAM</div>
                <div className="font-mono tabular-nums text-[16px] font-semibold text-slate-100 mt-0.5">
                  {lastScan.ramGb ? `${lastScan.ramGb} GB` : 'Auto (Browser)'}
                </div>
              </div>
              <div className="bg-[#0B0E14] rounded p-3 col-span-2 lg:col-span-2">
                <div className="text-slate-500">GPU Renderer</div>
                <div className="text-[13px] font-medium text-slate-100 mt-1 truncate" title={lastScan.gpuRenderer}>
                  {lastScan.gpuRenderer}
                </div>
              </div>
              <div className="bg-[#0B0E14] rounded p-3">
                <div className="text-slate-500">1080p Canvas Test</div>
                <div className="font-mono tabular-nums text-[16px] font-semibold text-blue-400 mt-0.5">
                  {lastScan.benchmarkFps} fps
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-300">
              <span>
                <strong className="text-blue-400">{lastScan.tier} Profile:</strong> {lastScan.summary}
              </span>
              <span className="font-mono tabular-nums text-slate-400">
                Stream {lastScan.recommended.resolution}@{lastScan.recommended.fps} ({lastScan.recommended.videoBitrateKbps} kbps) · Record {lastScan.recommended.recordBitrateKbps} kbps
              </span>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
        <div className="space-y-5">
          {/* YOUTUBE LIVE DESTINATION */}
          <div className="bg-[#131720] border border-white/[0.08] rounded-md p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-slate-100">
                  YouTube Live
                </h2>
                <p className="text-[12px] text-slate-400">
                  Encrypted RTMPS over port 443
                  {ytTarget ? ` · ${ytTarget.message}` : ''}
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-[12px] font-medium text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.youtubeEnabled}
                  disabled={isBusy}
                  onChange={(e) => onUpdateSettings({ youtubeEnabled: e.target.checked })}
                  className="accent-blue-500 w-4 h-4"
                />
                <span>Enable</span>
              </label>
            </div>

            {settings.youtubeEnabled && (
              <div className="space-y-3 pt-1">
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">Server URL</label>
                  <select
                    aria-label="YouTube RTMPS ingest preset"
                    value={settings.rtmpUrl}
                    disabled={isBusy}
                    onChange={(e) => onUpdateSettings({ rtmpUrl: e.target.value })}
                    className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100 disabled:opacity-60"
                  >
                    <option value="rtmps://a.rtmps.youtube.com/live2">
                      rtmps://a.rtmps.youtube.com/live2 (Primary · Encrypted 443)
                    </option>
                    <option value="rtmps://b.rtmps.youtube.com/live2?backup=1">
                      rtmps://b.rtmps.youtube.com/live2?backup=1 (Backup · Encrypted 443)
                    </option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">
                    Stream Key (session memory only)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showYtKey ? 'text' : 'password'}
                        value={settings.streamKey}
                        disabled={isBusy}
                        onChange={(e) => onUpdateSettings({ streamKey: e.target.value })}
                        placeholder="xxxx-xxxx-xxxx-xxxx-xxxx"
                        autoComplete="off"
                        className="w-full h-9 pl-3 pr-9 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100 placeholder:text-slate-600 disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => setShowYtKey((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                      >
                        {showYtKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={!settings.streamKey}
                      onClick={() => copyText('yt-key', settings.streamKey)}
                      className="h-9 px-3 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-[12px] text-slate-200 inline-flex items-center gap-1.5"
                    >
                      {copiedField === 'yt-key' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* TIKTOK LIVE DESTINATION (Login & QR Code Authorization + Auto Settings) */}
          <div className="bg-[#131720] border border-white/[0.08] rounded-md p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-slate-100">
                  TikTok Live
                </h2>
                <p className="text-[12px] text-slate-400">
                  Authorize with TikTok login or QR code to automatically configure your broadcast settings
                  {ttTarget ? ` · ${ttTarget.message}` : ''}
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-[12px] font-medium text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.tiktokEnabled}
                  disabled={isBusy}
                  onChange={(e) => onUpdateSettings({ tiktokEnabled: e.target.checked })}
                  className="accent-blue-500 w-4 h-4"
                />
                <span>Enable</span>
              </label>
            </div>

            {/* TikTok OAuth & QR Code Authorization Row */}
            <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
              {ttAuth.connected ? (
                <div className="flex items-center gap-3">
                  {ttAuth.avatarUrl ? (
                    <img
                      src={ttAuth.avatarUrl}
                      alt={ttAuth.displayName}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover border border-emerald-400/40"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-[14px] font-semibold">
                      {(ttAuth.displayName || 'T')[0]}
                    </div>
                  )}
                  <div>
                    <div className="text-[13.5px] font-semibold text-slate-100">
                      {ttAuth.displayName}
                    </div>
                    <div className="text-[11px] text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Account authorized · RTMP key required separately</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-[13px] font-medium text-slate-100">
                    Connect Your TikTok Account
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {ttAuth.configured
                      ? 'Sign in with a popup window or scan a QR code from the TikTok app'
                      : 'Add TIKTOK_CLIENT_KEY & TIKTOK_CLIENT_SECRET in Settings → Secrets to enable login & QR authorization'}
                  </div>
                </div>
              )}

              {ttAuth.connected ? (
                <button
                  type="button"
                  onClick={handleDisconnectTikTok}
                  className="h-8 px-3 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[12px] font-medium text-slate-200 inline-flex items-center gap-1.5"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleConnectTikTok}
                    disabled={ttConnecting}
                    className="h-8 px-3.5 rounded bg-slate-100 hover:bg-white disabled:opacity-50 text-slate-950 text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {ttConnecting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    <span>{ttConnecting ? 'Authorizing...' : 'Login with TikTok'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStartQrLogin}
                    className="h-8 px-3.5 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Scan QR Code</span>
                  </button>
                </div>
              )}
            </div>

            {ttAuth.connected && (
              <div className="grid sm:grid-cols-3 gap-2 text-[11px]">
                <div className="bg-[#0B0E14] border border-white/[0.07] rounded px-3 py-2">
                  <div className="text-slate-500">Server Ingest</div>
                  <div className="text-slate-200 font-mono truncate mt-0.5">
                    {settings.tiktokRtmpUrl || 'Auto-selected'}
                  </div>
                </div>
                <div className="bg-[#0B0E14] border border-white/[0.07] rounded px-3 py-2">
                  <div className="text-slate-500">Portrait Output</div>
                  <div className="text-slate-200 font-mono mt-0.5">
                    9:16 Vertical · {settings.fps} fps
                  </div>
                </div>
                <div className="bg-[#0B0E14] border border-white/[0.07] rounded px-3 py-2">
                  <div className="text-slate-500">Encoding Profile</div>
                  <div className="text-slate-200 font-mono mt-0.5">
                    {settings.videoBitrateKbps} kbps · {settings.audioBitrateKbps}k AAC
                  </div>
                </div>
              </div>
            )}

            {ttError && (
              <div className="text-[12px] text-blue-300 bg-blue-500/10 border border-blue-500/30 rounded px-3 py-2">
                {ttError}
              </div>
            )}

            {ttAutoBanner && (
              <div className="text-[12px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded px-3 py-2 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>TikTok account authorization completed. RTMP credentials still come from LIVE Center.</span>
              </div>
            )}

            {/* Quiet collapsible override for LIVE Center session key */}
            <div className="pt-1 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => setShowManualTt((v) => !v)}
                className="text-[11px] text-slate-400 hover:text-slate-200 inline-flex items-center gap-1"
              >
                {showManualTt ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                <span>Advanced: Manual LIVE Center Server / Session Key</span>
              </button>

              {showManualTt && (
                <div className="space-y-3 pt-3">
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    TikTok OAuth confirms your account but does not provide RTMP credentials. Get an ingest URL and session key from LIVE Center. The Windows app encrypts saved credentials with OS-backed secure storage.
                  </p>
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400">TikTok Live Server URL</label>
                    <input
                      type="text"
                      value={settings.tiktokRtmpUrl}
                      disabled={isBusy}
                      onChange={(e) => onUpdateSettings({ tiktokRtmpUrl: e.target.value })}
                      placeholder="rtmps://push-rtmp-l1-tt02.tiktokcdn.com/live"
                      className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100 disabled:opacity-60"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400">
                      Session Stream Key
                    </label>
                    <div className="relative">
                      <input
                        type={showTtKey ? 'text' : 'password'}
                        value={settings.tiktokStreamKey}
                        disabled={isBusy}
                        onChange={(e) => onUpdateSettings({ tiktokStreamKey: e.target.value })}
                        placeholder="stream-xxxxxxxxxxxxxxxx"
                        autoComplete="off"
                        className="w-full h-9 pl-3 pr-9 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100 placeholder:text-slate-600 disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => setShowTtKey((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                      >
                        {showTtKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleTestTikTokConnection}
                      disabled={isBusy || testingTtConnection}
                      className="h-8 px-3 rounded bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-50 text-[11px] font-medium text-slate-100 inline-flex items-center gap-1.5"
                    >
                      {testingTtConnection ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Link2 className="w-3.5 h-3.5" />
                      )}
                      <span>{testingTtConnection ? 'Testing...' : 'Test Server'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveTikTokCredentials}
                      disabled={isBusy}
                      className="h-8 px-3 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-[11px] font-semibold text-white"
                    >
                      Save Securely
                    </button>
                    <button
                      type="button"
                      onClick={handleClearTikTokCredentials}
                      disabled={isBusy}
                      className="h-8 px-3 rounded bg-white/[0.05] hover:bg-red-500/15 disabled:opacity-50 text-[11px] font-medium text-slate-300 hover:text-red-300"
                    >
                      Clear Saved Key
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500">
                    Server test checks ingest host reachability only; TikTok validates the session key when a live stream starts.
                  </p>
                  {ttCredentialNotice && (
                    <div role="status" className="text-[11px] text-slate-300 bg-white/[0.04] rounded px-3 py-2">
                      {ttCredentialNotice}
                    </div>
                  )}
                  {ttConnectionTest && (
                    <div role="status" className="text-[11px] text-slate-300 bg-white/[0.04] rounded px-3 py-2">
                      {ttConnectionTest}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Encoding & Recording Profile */}
          <div className="bg-[#131720] border border-white/[0.08] rounded-md p-5 space-y-4">
            <h2 className="font-display text-[15px] font-semibold text-slate-100">
              Encoding & Recording Profile
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Stream Resolution</label>
                <select
                  value={settings.resolution}
                  disabled={isBusy}
                  onChange={(e) =>
                    onUpdateSettings({ resolution: e.target.value as StreamResolution })
                  }
                  className="w-full h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100"
                >
                  <option value="1280x720">1280 × 720</option>
                  <option value="1920x1080">1920 × 1080</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Frame Rate</label>
                <select
                  value={settings.fps}
                  disabled={isBusy}
                  onChange={(e) =>
                    onUpdateSettings({ fps: Number(e.target.value) as StreamFrameRate })
                  }
                  className="w-full h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100"
                >
                  <option value={25}>25 fps</option>
                  <option value={30}>30 fps</option>
                  <option value={50}>50 fps</option>
                  <option value={60}>60 fps</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Stream Bitrate</label>
                <input
                  type="number"
                  min={2500}
                  max={25000}
                  step={250}
                  value={settings.videoBitrateKbps}
                  disabled={isBusy}
                  onChange={(e) => onUpdateSettings({ videoBitrateKbps: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Audio Bitrate</label>
                <select
                  value={settings.audioBitrateKbps}
                  disabled={isBusy}
                  onChange={(e) => onUpdateSettings({ audioBitrateKbps: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100"
                >
                  <option value={128}>128 kbps</option>
                  <option value={160}>160 kbps</option>
                  <option value={192}>192 kbps</option>
                  <option value={256}>256 kbps</option>
                  <option value={320}>320 kbps</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Video Encoder</label>
                <select
                  value={settings.encoder}
                  disabled={isBusy}
                  onChange={(e) =>
                    onUpdateSettings({ encoder: e.target.value as StreamSettings['encoder'] })
                  }
                  className="w-full h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100"
                >
                  <option
                    value="auto"
                    disabled={
                      !streamer.availableEncoders.software &&
                      !streamer.availableEncoders.nvenc &&
                      !streamer.availableEncoders.qsv &&
                      !streamer.availableEncoders.amf
                    }
                  >
                    Auto (hardware first)
                  </option>
                  <option value="software" disabled={!streamer.availableEncoders.software}>
                    Software (x264)
                  </option>
                  <option value="nvenc" disabled={!streamer.availableEncoders.nvenc}>
                    NVIDIA NVENC
                  </option>
                  <option value="qsv" disabled={!streamer.availableEncoders.qsv}>
                    Intel Quick Sync
                  </option>
                  <option value="amf" disabled={!streamer.availableEncoders.amf}>
                    AMD AMF
                  </option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Encoder Preset</label>
                <select
                  value={settings.encoderPreset}
                  disabled={isBusy}
                  onChange={(e) =>
                    onUpdateSettings({
                      encoderPreset: e.target.value as StreamSettings['encoderPreset'],
                    })
                  }
                  className="w-full h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100"
                >
                  <option value="fast">Fast</option>
                  <option value="balanced">Balanced</option>
                  <option value="quality">Quality</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Reconnect Attempts</label>
                <select
                  value={settings.reconnectLimit}
                  disabled={isBusy}
                  onChange={(e) =>
                    onUpdateSettings({
                      reconnectLimit: Number(e.target.value) as StreamSettings['reconnectLimit'],
                    })
                  }
                  className="w-full h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100"
                >
                  <option value={0}>Off</option>
                  <option value={1}>1 retry</option>
                  <option value={3}>3 retries</option>
                  <option value={5}>5 retries</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Record Bitrate</label>
                <select
                  value={settings.recordBitrateKbps}
                  disabled={isBusy}
                  onChange={(e) =>
                    onUpdateSettings({ recordBitrateKbps: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 font-mono text-[12px] text-slate-100"
                >
                  <option value={4000}>4,000 kbps</option>
                  <option value={6000}>6,000 kbps</option>
                  <option value={8000}>8,000 kbps</option>
                  <option value={12000}>12,000 kbps</option>
                  <option value={16000}>16,000 kbps</option>
                  <option value={25000}>25,000 kbps</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Service Title</label>
                <input
                  type="text"
                  value={settings.broadcastTitle}
                  onChange={(e) => onUpdateSettings({ broadcastTitle: e.target.value })}
                  className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 text-[13px] text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Visibility</label>
                <select
                  value={settings.privacy}
                  onChange={(e) =>
                    onUpdateSettings({ privacy: e.target.value as StreamPrivacy })
                  }
                  className="w-full h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100"
                >
                  <option value="public">Public</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-[13px] text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={settings.recordWhileStreaming}
                onChange={(e) =>
                  onUpdateSettings({ recordWhileStreaming: e.target.checked })
                }
                className="accent-blue-500 w-4 h-4"
              />
              <span>Automatically record sermon to WebM when going live</span>
            </label>
          </div>
        </div>

        {/* Right column: Pre-flight checklist */}
        <div className="space-y-5">
          <div className="bg-[#131720] border border-white/[0.08] rounded-md p-5 space-y-3">
            <h2 className="font-display text-[15px] font-semibold text-slate-100">
              Pre-Service Checklist
            </h2>
            <ul className="space-y-2.5">
              {checklist.map((item) => (
                <li key={item.label} className="flex items-start gap-2.5 text-[13px]">
                  {item.done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                  )}
                  <span className={item.done ? 'text-slate-200' : 'text-slate-400'}>
                    {item.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-[#131720] border border-white/[0.08] rounded-md p-5 space-y-2.5 text-[12px] text-slate-400 leading-relaxed">
            <h2 className="font-display text-[14px] font-semibold text-slate-100">
              TikTok Login Kit Redirect URI
            </h2>
            <p>
              {ttAuth.redirectUriMode === 'desktop'
                ? 'In TikTok Developer Portal, select the Desktop platform, add Login Kit, and register this localhost callback pattern under Login Kit redirect URIs:'
                : 'Web Login Kit requires a public HTTPS APP_URL registered in your TikTok Developer Portal app. Local HTTP URLs work only in Desktop mode.'}
            </p>
            <div className="bg-[#0B0E14] border border-white/[0.08] rounded px-2.5 py-2 font-mono text-[10px] text-slate-200 break-all">
              {ttAuth.registeredRedirectUri || ttAuth.redirectUri}
            </div>
            {ttAuth.redirectUriMode === 'desktop' && ttAuth.redirectUriValid && (
              <p className="text-[10px] text-slate-500">
                Runtime callback: <span className="font-mono break-all">{ttAuth.redirectUri}</span>
              </p>
            )}
            {!ttAuth.redirectUriValid && ttAuth.redirectUriError && (
              <p className="text-[11px] text-amber-300">{ttAuth.redirectUriError}</p>
            )}
            <button
              type="button"
              disabled={!ttAuth.registeredRedirectUri}
              onClick={() => copyText('tt-uri', ttAuth.registeredRedirectUri)}
              className="w-full h-8 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 disabled:cursor-not-allowed text-[12px] font-medium text-slate-200 inline-flex items-center justify-center gap-1.5"
            >
              {copiedField === 'tt-uri' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Callback URL</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {qrOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-[360px] bg-[#131720] border border-white/[0.12] rounded-lg shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-cyan-400" />
                <h3 className="font-display text-[15px] font-semibold text-slate-100">
                  Scan with TikTok App
                </h3>
              </div>
              <button
                type="button"
                onClick={closeQrModal}
                aria-label="Close QR login"
                className="w-7 h-7 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-5 flex flex-col items-center justify-center gap-3 min-h-[260px]">
              {qrLoading ? (
                <div className="flex flex-col items-center gap-2 text-slate-400 text-[12px]">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                  <span>Generating TikTok QR code...</span>
                </div>
              ) : qrStatus === 'confirmed' ? (
                <div className="flex flex-col items-center gap-2 text-emerald-400 text-[13px] font-medium">
                  <CheckCircle2 className="w-10 h-10" />
                  <span>Authorized! Settings auto-applied</span>
                </div>
              ) : qrImage && (qrStatus === 'new' || qrStatus === 'scanned') ? (
                <>
                  <div className="bg-white p-2.5 rounded-md">
                    <img src={qrImage} alt="TikTok QR login code" className="w-[196px] h-[196px]" />
                  </div>
                  <div className="text-center space-y-0.5">
                    <div className={`text-[12.5px] font-medium ${qrStatus === 'scanned' ? 'text-cyan-300' : 'text-slate-200'}`}>
                      {qrStatus === 'scanned' ? 'Scanned! Tap Confirm on your phone' : 'Open TikTok app and scan this code'}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      Expires in {Math.floor(qrSecondsLeft / 60)}:{String(qrSecondsLeft % 60).padStart(2, '0')}
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center gap-3 text-center">
                  <AlertCircle className="w-7 h-7 text-amber-400" />
                  <p className="text-[12px] text-slate-300 leading-relaxed">
                    {qrError || 'QR code expired. Generate a new one to try again.'}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleStartQrLogin}
                      className="h-8 px-3 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[12px] font-medium inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closeQrModal();
                        void handleConnectTikTok();
                      }}
                      className="h-8 px-3 rounded bg-slate-100 hover:bg-white text-slate-950 text-[12px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Login Popup</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
            <p className="text-[11px] text-slate-500 text-center leading-relaxed">
              Once confirmed, your TikTok account is linked and 9:16 Live broadcast settings are applied automatically.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
