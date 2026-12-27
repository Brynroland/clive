import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import {
  consumeOAuthState,
  createTikTokAuthorizationUrl,
  createOAuthState,
  getTikTokRedirectConfiguration,
} from './oauthHelpers.ts';

test('desktop PKCE challenge is a hex SHA-256 digest and state is single-use', () => {
  const { state, nonce, codeChallenge } = createOAuthState();
  const result = consumeOAuthState(state, nonce);

  assert.equal(result.valid, true);
  assert.match(codeChallenge, /^[a-f0-9]{64}$/);
  assert.equal(
    codeChallenge,
    crypto.createHash('sha256').update(result.codeVerifier).digest('hex')
  );
  assert.equal(consumeOAuthState(state, nonce).valid, false);
});

test('authorization URL sends the client key and never includes the client secret', () => {
  const url = new URL(
    createTikTokAuthorizationUrl(
      'test-client-key',
      'http://127.0.0.1:3847/auth/callback',
      'test-state',
      'a'.repeat(64)
    )
  );

  assert.equal(url.origin, 'https://www.tiktok.com');
  assert.equal(url.pathname, '/v2/auth/authorize/');
  assert.equal(url.searchParams.get('client_key'), 'test-client-key');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:3847/auth/callback');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.has('client_secret'), false);
});

test('desktop redirect configuration uses a localhost wildcard port', () => {
  const oldDesktopMode = process.env['DESKTOP_MODE'];
  const oldAppUrl = process.env['APP_URL'];
  process.env['DESKTOP_MODE'] = '1';
  process.env['APP_URL'] = 'http://127.0.0.1:3847';

  try {
    assert.deepEqual(getTikTokRedirectConfiguration(), {
      mode: 'desktop',
      redirectUri: 'http://127.0.0.1:3847/auth/callback',
      registeredRedirectUri: 'http://127.0.0.1:*/auth/callback',
      valid: true,
      error: '',
    });
  } finally {
    if (oldDesktopMode === undefined) delete process.env['DESKTOP_MODE'];
    else process.env['DESKTOP_MODE'] = oldDesktopMode;
    if (oldAppUrl === undefined) delete process.env['APP_URL'];
    else process.env['APP_URL'] = oldAppUrl;
  }
});

test('web redirect configuration rejects localhost HTTP', () => {
  const oldDesktopMode = process.env['DESKTOP_MODE'];
  const oldAppUrl = process.env['APP_URL'];
  process.env['DESKTOP_MODE'] = '0';
  process.env['APP_URL'] = 'http://localhost:3000';

  try {
    const redirect = getTikTokRedirectConfiguration();
    assert.equal(redirect.valid, false);
    assert.equal(redirect.registeredRedirectUri, '');
    assert.match(redirect.error, /requires a static HTTPS APP_URL/);
  } finally {
    if (oldDesktopMode === undefined) delete process.env['DESKTOP_MODE'];
    else process.env['DESKTOP_MODE'] = oldDesktopMode;
    if (oldAppUrl === undefined) delete process.env['APP_URL'];
    else process.env['APP_URL'] = oldAppUrl;
  }
});

test('web redirect configuration accepts a static HTTPS callback', () => {
  const oldDesktopMode = process.env['DESKTOP_MODE'];
  const oldAppUrl = process.env['APP_URL'];
  process.env['DESKTOP_MODE'] = '0';
  process.env['APP_URL'] = 'https://broadcast.example';

  try {
    const redirect = getTikTokRedirectConfiguration();
    assert.equal(redirect.valid, true);
    assert.equal(redirect.redirectUri, 'https://broadcast.example/auth/callback');
    assert.equal(redirect.registeredRedirectUri, redirect.redirectUri);
  } finally {
    if (oldDesktopMode === undefined) delete process.env['DESKTOP_MODE'];
    else process.env['DESKTOP_MODE'] = oldDesktopMode;
    if (oldAppUrl === undefined) delete process.env['APP_URL'];
    else process.env['APP_URL'] = oldAppUrl;
  }
});
