import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;

interface PendingStateEntry {
  nonceHash: string;
  codeVerifier: string;
  expiresAt: number;
}

export interface TikTokSessionEntry {
  accessToken: string;
  accessTokenExpiresAt?: number;
  refreshToken?: string;
  refreshTokenExpiresAt?: number;
  openId: string;
  displayName: string;
  avatarUrl: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __tiktokPendingStates?: Map<string, PendingStateEntry>;
  __tiktokSessions?: Map<string, TikTokSessionEntry>;
};

const pendingStates = (globalStore.__tiktokPendingStates ??= new Map());
const sessions = (globalStore.__tiktokSessions ??= new Map());

export const STATE_COOKIE_NAME = 'tiktok_oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'tiktok_oauth_session';

export function getAppUrl(): string {
  const defaultHost = process.env['DESKTOP_MODE'] === '1' ? '127.0.0.1' : 'localhost';
  const defaultPort = process.env['PORT'] || '3000';
  const raw = process.env['APP_URL'] || `http://${defaultHost}:${defaultPort}`;
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedOAuthOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    return new URL(originHeader).origin === getExpectedOrigin();
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

export interface TikTokRedirectConfiguration {
  mode: 'desktop' | 'web';
  redirectUri: string;
  registeredRedirectUri: string;
  valid: boolean;
  error: string;
}

export function getTikTokRedirectConfiguration(): TikTokRedirectConfiguration {
  const mode = process.env['DESKTOP_MODE'] === '1' ? 'desktop' : 'web';
  const redirectUri = getRedirectUri('/auth/callback');

  try {
    const parsed = new URL(redirectUri);
    const isStatic = !parsed.search && !parsed.hash;

    if (mode === 'desktop') {
      const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      const valid =
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        isLoopback &&
        Boolean(parsed.port) &&
        isStatic;

      return {
        mode,
        redirectUri,
        registeredRedirectUri: valid
          ? `${parsed.protocol}//${parsed.hostname}:*${parsed.pathname}`
          : '',
        valid,
        error: valid
          ? ''
          : 'Desktop Login Kit requires a static HTTP(S) localhost or 127.0.0.1 callback with an explicit port.',
      };
    }

    const valid = parsed.protocol === 'https:' && isStatic;
    return {
      mode,
      redirectUri,
      registeredRedirectUri: valid ? redirectUri : '',
      valid,
      error: valid
        ? ''
        : 'Web Login Kit requires a static HTTPS APP_URL. Local HTTP URLs are supported only by the desktop app.',
    };
  } catch {
    return {
      mode,
      redirectUri,
      registeredRedirectUri: '',
      valid: false,
      error: 'TikTok callback URL is invalid. Check APP_URL and the desktop server address.',
    };
  }
}

export function createTikTokAuthorizationUrl(
  clientKey: string,
  redirectUri: string,
  state: string,
  codeChallenge: string
): string {
  const params = new URLSearchParams({
    client_key: clientKey,
    scope: 'user.info.basic',
    response_type: 'code',
    redirect_uri: redirectUri,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function createOAuthState(): { state: string; nonce: string; codeChallenge: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('hex');

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce, codeChallenge };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { valid: boolean; codeVerifier: string } {
  if (!incomingState || !cookieNonce) return { valid: false, codeVerifier: '' };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false, codeVerifier: '' };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return { valid: false, codeVerifier: '' };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const valid =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);

  return { valid, codeVerifier: valid ? entry.codeVerifier : '' };
}

export function saveTikTokSession(
  sessionId: string,
  data: Omit<TikTokSessionEntry, 'expiresAt'> & { expiresAt?: number }
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    ...data,
    expiresAt: data.expiresAt ?? now + SESSION_TTL_MS,
  });
}

export function getTikTokSession(sessionId: string | undefined): TikTokSessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteTikTokSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export interface TikTokQrSessionEntry {
  token: string;
  clientTicket: string;
  state: string;
  nonceHash: string;
  expiresAt: number;
}

export const DEFAULT_TIKTOK_AUTO_SETTINGS = {
  tiktokEnabled: true,
  tiktokRtmpUrl: 'rtmps://push-rtmp-l1-tt02.tiktokcdn.com/live',
  fps: 30 as 30 | 60,
  videoBitrateKbps: 3500,
  audioBitrateKbps: 128,
};

const QR_TTL_MS = 5 * 60 * 1000;
const MAX_QR_SESSIONS = 500;

const qrGlobalStore = globalThis as typeof globalThis & {
  __tiktokQrSessions?: Map<string, TikTokQrSessionEntry>;
};
const qrSessions = (qrGlobalStore.__tiktokQrSessions ??= new Map());

export function createQrSession(
  token: string,
  clientTicket: string,
  state: string
): { qrSessionId: string; nonce: string; expiresInSeconds: number } {
  const now = Date.now();
  for (const [key, entry] of qrSessions.entries()) {
    if (entry.expiresAt <= now) qrSessions.delete(key);
  }
  while (qrSessions.size >= MAX_QR_SESSIONS) {
    const oldestKey = qrSessions.keys().next().value;
    if (!oldestKey) break;
    qrSessions.delete(oldestKey);
  }
  const qrSessionId = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  qrSessions.set(qrSessionId, {
    token,
    clientTicket,
    state,
    nonceHash: sha256Hex(nonce),
    expiresAt: now + QR_TTL_MS,
  });
  return { qrSessionId, nonce, expiresInSeconds: Math.floor(QR_TTL_MS / 1000) };
}

export function getVerifiedQrSession(
  qrSessionId: string | undefined,
  cookieNonce: string | undefined
): TikTokQrSessionEntry | null {
  if (!qrSessionId || !cookieNonce) return null;
  const entry = qrSessions.get(qrSessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    qrSessions.delete(qrSessionId);
    return null;
  }
  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return null;
  }
  return entry;
}

export function deleteQrSession(qrSessionId: string | undefined): void {
  if (qrSessionId) qrSessions.delete(qrSessionId);
}

export function constantTimeMatch(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export function safeHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: 'tiktok' }
    : { type: 'OAUTH_AUTH_ERROR', provider: 'tiktok', error: errorMessage || 'Authorization failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'TikTok connected. This window will close automatically.'
    : escapeHtml(errorMessage || 'TikTok authorization failed. You can close this window and try again.');

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>TikTok Authorization</title></head>
  <body style="background:#0b0e14;color:#f1f5f9;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
