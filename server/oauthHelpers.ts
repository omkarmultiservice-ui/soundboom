import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SpotifySessionEntry {
  accessToken: string;
  refreshToken?: string;
  tokenExpiresAt: number;
  expiresAt: number;
}

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

function getSecret(): Buffer {
  const secret = process.env['SESSION_SECRET'] || process.env['SPOTIFY_CLIENT_SECRET'];
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET must be configured with at least 32 characters.');
  }
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || ((process.env['VERCEL_PROJECT_PRODUCTION_URL'] || process.env['VERCEL_URL']) ? `https://${process.env['VERCEL_PROJECT_PRODUCTION_URL'] || process.env['VERCEL_URL']}` : 'http://localhost:3000');
  return raw.replace(/\\/+$/, '');
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  const explicit = process.env['SPOTIFY_REDIRECT_URI']?.trim() || process.env['REDIRECT_URI']?.trim() || '';
  if (explicit) return explicit.replace(/\\/+$/, '');
  return `${getAppUrl()}${callbackPath}`;
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    const reqOrigin = new URL(originHeader).origin;
    const allowedOrigins = new Set<string>([
      getExpectedOrigin(),
      new URL(getRedirectUri()).origin,
    ]);

    // Vercel supplies deployment-specific and branch-specific hostnames for
    // Preview deployments. Accept only these exact HTTPS origins so Admin
    // requests from a V4 Preview are not compared solely with production.
    for (const host of [process.env['VERCEL_URL'], process.env['VERCEL_BRANCH_URL']]) {
      const value = host?.trim();
      if (!value) continue;
      const normalizedHost = value.replace(/^https?:\\/\\//i, '').replace(/\\/+$/, '');
      if (normalizedHost) allowedOrigins.add(new URL(`https://${normalizedHost}`).origin);
    }

    return allowedOrigins.has(reqOrigin);
  } catch {
    return false;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function stateSignature(nonce: string): string {
  return crypto.createHmac('sha256', getSecret()).update(nonce, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const nonce = crypto.randomBytes(32).toString('hex');
  return { state: stateSignature(nonce), nonce };
}

export function consumeOAuthState(incomingState: string | undefined, cookieNonce: string | undefined): boolean {
  if (!incomingState || !cookieNonce) return false;
  const expected = Buffer.from(stateSignature(cookieNonce), 'hex');
  const actual = Buffer.from(incomingState, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function saveSessionEntry(
  _sessionId: string,
  entry: Omit<SpotifySessionEntry, 'expiresAt'>,
): string {
  const now = Date.now();
  const payload: SpotifySessionEntry = { ...entry, expiresAt: now + SESSION_TTL_MS };
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSecret(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64url');
}

export function getSessionEntry(sessionId: string | undefined): SpotifySessionEntry | null {
  if (!sessionId) return null;
  try {
    const data = Buffer.from(sessionId, 'base64url');
    if (data.length < 29) return null;
    const iv = data.subarray(0, 12);
    const tag = data.subarray(12, 28);
    const encrypted = data.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getSecret(), iv);
    decipher.setAuthTag(tag);
    const decoded = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const entry = JSON.parse(decoded) as SpotifySessionEntry;
    if (!entry.accessToken || entry.expiresAt <= Date.now()) return null;
    return entry;
  } catch {
    return null;
  }
}

export function deleteSessionEntry(_sessionId: string | undefined): void {
  // Stateless encrypted cookies are invalidated by clearing the browser cookie.
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success ? { type: 'OAUTH_AUTH_SUCCESS' } : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success ? 'Spotify connected. This window will close automatically.' : 'Spotify connection failed. You can close this window and try again.';
  return `<!doctype html>
<html><head><meta charset="utf-8" /><title>SoundBox Spotify Callback</title>
<style>body{background:#0e0f12;color:#f3f2ee;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}p{color:#9b9a94;font-size:14px}</style></head>
<body><script>(function(){var msg=${safeJson};if(window.opener){window.opener.postMessage(msg,window.location.origin);window.close()}else{window.location.href='/'}})();</script>
<div><h2>${success ? 'Connected to Spotify' : 'Connection Error'}</h2><p>${statusText}</p></div></body></html>`;
}
