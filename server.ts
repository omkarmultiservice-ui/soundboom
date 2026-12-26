import path from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import {
  authenticateAdmin,
  createInitialAdmin,
  hasAdminAccount,
  diagnoseAdminDatabase,
  adminCookieName,
  adminSessionMaxAge,
  createAdminSession,
  getAdminById,
  readAdminSession,
  recordAdminLogin,
  updateAdminPassword,
  createUserAccount,
  resetGuestUserPassword,
  authenticateUser,
  getUserById,
  updateUserPassword,
  listUsers,
  setUserStatus,
  deleteUser,
  getUserStats,
} from './server/adminAuth.ts';
import dotenv from 'dotenv';
import { App } from '@tinyhttp/app';
import { json } from 'milliparsec';
import { parse as parseCookies } from '@tinyhttp/cookie';
import { serialize } from '@tinyhttp/cookie';
import sirv from 'sirv';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSessionEntry,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSessionEntry,
} from './server/oauthHelpers.ts';
import {
  CURATED_NICHE_GENRES,
  getUserAccessToken,
  isSpotifyConfigured,
  normalizeSpotifyTrack,
  fetchPublicCatalogTracks,
  spotifyApiFetch,
} from './server/spotifyClient.ts';

import {
  isYouTubeApiConfigured,
  searchYouTubeCatalog,
  transcribeWithCloudflareWhisper,
} from './server/youtubeClient.ts';
import {
  isFlipkartConfigured,
  searchFlipkartProducts,
} from './server/flipkartClient.ts';

dotenv.config();

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-email',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'user-library-read',
  'user-top-read',
  'playlist-read-private',
].join(' ');

const app = new App();
app.use(json({ payloadLimit: 8 * 1024 * 1024 }));
app.use((req: any, _res: any, next: (err?: any) => void) => {
  req.cookies = parseCookies(req.headers.cookie || '');
  next();
});

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};


type CookieOptions = {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'none' | 'lax' | 'strict';
  path?: string;
  maxAge?: number;
};

function appendSetCookie(res: any, value: string): void {
  const current = res.getHeader('Set-Cookie');
  const values = current ? (Array.isArray(current) ? current : [String(current)]) : [];
  res.setHeader('Set-Cookie', [...values, value]);
}

function setCookie(res: any, name: string, value: string, options: CookieOptions): void {
  const { maxAge, ...attributes } = options;
  appendSetCookie(res, serialize(name, value, {
    ...attributes,
    ...(maxAge === undefined ? {} : { maxAge: Math.floor(maxAge / 1000) }),
  }));
}

function clearCookie(res: any, name: string, options: CookieOptions): void {
  setCookie(res, name, '', { ...options, maxAge: 0 });
}

function isElevenLabsConfigured(): boolean {
  return Boolean(process.env['ELEVENLABS_API_KEY']);
}

function isCloudflareAIConfigured(): boolean {
  return Boolean(
    process.env['CLOUDFLARE_ACCOUNT_ID']?.trim() &&
    process.env['CLOUDFLARE_API_TOKEN']?.trim()
  );
}

function getCallbackUrls() {
  const redirectUri = getRedirectUri('/auth/callback');
  return { redirectUri };
}

function isValidVoiceId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{8,64}$/.test(value);
}

// ---------- OAuth 2.0 (Spotify) ----------

app.get('/api/auth/url', (_req, res) => {
  const clientId = process.env['SPOTIFY_CLIENT_ID'];
  if (!clientId || !process.env['SPOTIFY_CLIENT_SECRET']) {
    res.status(503).json({
      error: 'SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET must be set in Settings > Secrets.',
      code: 'SPOTIFY_NOT_CONFIGURED',
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  setCookie(res, STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: getRedirectUri('/auth/callback'),
    scope: SPOTIFY_SCOPES,
    state,
    show_dialog: 'true',
  });

  res.json({ url: `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}` });
});

const spotifyOAuthCallback = async (req: any, res: any) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  clearCookie(res, STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    res.status(400).setHeader('Content-Type', 'text/html; charset=utf-8').send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state'));
    return;
  }

  const clientId = process.env['SPOTIFY_CLIENT_ID'] || '';
  const clientSecret = process.env['SPOTIFY_CLIENT_SECRET'] || '';
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  try {
    const tokenResp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
    }

    const sessionCookie = saveSessionEntry('', {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      tokenExpiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
    });

    setCookie(res, SESSION_COOKIE_NAME, sessionCookie, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('Spotify OAuth callback error:', err);
    res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8').send(renderOAuthCallbackHtml(false, 'Spotify token exchange failed'));
  }
};
app.get('/auth/callback', spotifyOAuthCallback);
app.get('/auth/callback/', spotifyOAuthCallback);
app.get('/api/auth/callback', spotifyOAuthCallback);
app.get('/api/auth/callback/', spotifyOAuthCallback);

app.get('/api/auth/status', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const userToken = await getUserAccessToken(sid, (value) => setCookie(res, SESSION_COOKIE_NAME, value, { ...BASE_COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 }));
  let profile: { id: string; displayName: string; product?: string; avatar?: string } | null = null;

  if (userToken) {
    try {
      const me = await spotifyApiFetch<{
        id: string;
        display_name?: string;
        product?: string;
        images?: Array<{ url: string }>;
      }>('/me', userToken);
      profile = {
        id: me.id,
        displayName: me.display_name || me.id,
        product: me.product,
        avatar: me.images?.[0]?.url,
      };
    } catch {
      profile = null;
    }
  }

  res.json({
    connected: Boolean(userToken),
    profile,
    spotifyConfigured: isSpotifyConfigured(),
    elevenLabsConfigured: isElevenLabsConfigured(),
    cloudflareAIConfigured: isCloudflareAIConfigured(),
    youtubeApiConfigured: isYouTubeApiConfigured(),
    flipkartConfigured: isFlipkartConfigured(),
    ...getCallbackUrls(),
  });
});

app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSessionEntry(sid);
  clearCookie(res, SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});


app.get('/api/admin/diagnostics', async (_req, res) => {
  try {
    const result = await diagnoseAdminDatabase();
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  } catch {
    res.status(500).json({ issue: 'diagnostics_failed' });
  }
});

 // ---------- SoundBox Admin Authentication ----------
function adminCookieOptions() {
  return { httpOnly: true, secure: process.env['NODE_ENV'] === 'production', sameSite: 'lax' as const, path: '/', maxAge: adminSessionMaxAge() * 1000 };
}
function clearAdminCookie(res: any) {
  setCookie(res, adminCookieName(), '', { ...adminCookieOptions(), maxAge: 0 });
}
function requestHasValidOrigin(req: any): boolean {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const actual = new URL(origin).origin;
    const expected = new URL(getRedirectUri()).origin;
    return actual === expected || isAllowedRequestOrigin(origin);
  } catch { return false; }
}
async function requireActiveAdmin(req: any): Promise<string | null> {
 const userId = readAdminSession(req.cookies?.[adminCookieName()]);
 if (!userId) return null;
 return await getAdminById(userId) ? userId : null;
}
app.get('/api/admin/session', async (req, res) => {
  try {
    const userId = readAdminSession(req.cookies?.[adminCookieName()]);
    if (!userId) {
      const setupRequired = !(await hasAdminAccount());
      res.setHeader('Cache-Control', 'no-store');
      res.json({ authenticated: false, setupRequired });
      return;
    }
    const user = (await getAdminById(userId)) || (await getUserById(userId));
    if (!user) { clearAdminCookie(res); res.json({ authenticated: false }); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ authenticated: true, role: user.role, user: { id: user.id, phone: user.phone, email: user.email, mustChangePassword: Boolean(user.must_change_password) } });
  } catch (err: any) {
    console.error('Admin session check failed:', String(err?.message || err).slice(0, 180));
    res.status(503).json({ authenticated: false, error: 'Admin authentication is not configured. Check the TiDB environment variables.' });
  }
});
app.post('/api/admin/initial-setup', async (req, res) => {
  if (!requestHasValidOrigin(req)) { res.status(403).json({ error: 'Forbidden origin.' }); return; }
  const configuredToken = process.env['ADMIN_SETUP_TOKEN'] || '';
  const suppliedToken = typeof req.body?.setupToken === 'string' ? req.body.setupToken : '';
  if (configuredToken.length < 32) { res.status(503).json({ error: 'Initial Admin setup is not enabled. Configure ADMIN_SETUP_TOKEN in Vercel first.' }); return; }
  const expected = Buffer.from(configuredToken);
  const supplied = Buffer.from(suppliedToken);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) { res.status(403).json({ error: 'Invalid setup token.' }); return; }
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 20) : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 255) : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!phone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128) {
    res.status(400).json({ error: 'Enter a phone number, valid email, and password of 12–128 characters.' }); return;
  }
  try {
    if (await hasAdminAccount()) { res.status(409).json({ error: 'An Admin account already exists. Initial setup is closed.' }); return; }
    const user = await createInitialAdmin({ phone, email, password });
    setCookie(res, adminCookieName(), createAdminSession(user.id), adminCookieOptions());
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ ok: true, user: { id: user.id, phone: user.phone, email: user.email, mustChangePassword: true } });
  } catch (err: any) {
    const message = String(err?.message || '');
    if (/already been created/i.test(message)) { res.status(409).json({ error: 'An Admin account already exists. Initial setup is closed.' }); return; }
    console.error('Initial Admin setup failed:', message.slice(0, 180));
    res.status(503).json({ error: 'Could not create the initial Admin account. Check the database connection and unique phone/email values.' });
  }
});

app.post('/api/user/signup', async (req, res) => {
  if (!requestHasValidOrigin(req)) { res.status(403).json({ error: 'Forbidden origin.' }); return; }
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 20) : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 255) : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!phone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128) { res.status(400).json({ error: 'Enter a phone number, valid email, and password of 12–128 characters.' }); return; }
  try {
    const user = await createUserAccount({ phone, email, password });
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ ok: true, requiresLogin: true, user: { phone: user.phone, email: user.email } });
  } catch (err: any) {
    if (String(err?.code || '') === 'ER_DUP_ENTRY') { res.status(409).json({ error: 'That phone number or email is already registered. Please sign in instead.' }); return; }
    console.error('User signup failed:', String(err?.message || err).slice(0, 180));
    res.status(503).json({ error: 'Could not complete signup. Please try again.' });
  }
});
app.post('/api/user/login', async (req, res) => {
  if (!requestHasValidOrigin(req)) { res.status(403).json({ error: 'Forbidden origin.' }); return; }
  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim().slice(0, 255) : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!identifier || !password || password.length > 1024) { res.status(400).json({ error: 'Enter your registered phone/email and password.' }); return; }
  try {
    const user = await authenticateUser(identifier, password);
    if (!user) { res.status(401).json({ error: 'Invalid credentials or inactive user account.' }); return; }
    await recordAdminLogin(user.id);
    setCookie(res, adminCookieName(), createAdminSession(user.id), adminCookieOptions());
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, role: 'User', user: { id: user.id, phone: user.phone, email: user.email, mustChangePassword: Boolean(user.must_change_password) } });
  } catch (err: any) {
    console.error('User login failed:', String(err?.message || err).slice(0, 180));
    res.status(503).json({ error: 'User login is temporarily unavailable. Please try again.' });
  }
});

app.post('/api/admin/login', async (req, res) => {
  if (!requestHasValidOrigin(req)) { res.status(403).json({ error: 'Forbidden origin.' }); return; }
  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim().slice(0,255) : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!identifier || !password || password.length > 1024) { res.status(400).json({ error: 'Enter your registered phone/email and password.' }); return; }
  try {
    const user = await authenticateAdmin(identifier, password);
    if (!user) { res.status(401).json({ error: 'Invalid credentials or this account is not an active Admin account.' }); return; }
    await recordAdminLogin(user.id);
    setCookie(res, adminCookieName(), createAdminSession(user.id), adminCookieOptions());
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, user: { id: user.id, phone: user.phone, email: user.email, mustChangePassword: Boolean(user.must_change_password) } });
  } catch (err: any) {
    console.error('Admin login failed:', String(err?.message || err).slice(0, 180));
    res.status(503).json({ error: 'Admin login is temporarily unavailable. Verify TiDB connection settings.' });
  }
});
app.post('/api/admin/change-password', async (req, res) => {
  if (!requestHasValidOrigin(req)) { res.status(403).json({ error: 'Forbidden origin.' }); return; }
  const userId = readAdminSession(req.cookies?.[adminCookieName()]);
  if (!userId) { res.status(401).json({ error: 'Please sign in again.' }); return; }
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 12 || newPassword.length > 128) { res.status(400).json({ error: 'Choose a new password between 12 and 128 characters.' }); return; }
  try {
    const user = (await getAdminById(userId)) || (await getUserById(userId));
    if (!user) { clearAdminCookie(res); res.status(401).json({ error: 'Account is unavailable.' }); return; }
    const checked = user.role === 'Admin' ? await authenticateAdmin(user.email, currentPassword) : await authenticateUser(user.email, currentPassword);
    if (!checked || checked.id !== userId) { res.status(401).json({ error: 'Current password is incorrect.' }); return; }
    if (user.role === 'Admin') await updateAdminPassword(userId, newPassword); else await updateUserPassword(userId, newPassword);
    res.json({ ok: true, mustChangePassword: false });
  } catch (err: any) {
    console.error('Admin password update failed:', String(err?.message || err).slice(0, 180));
    res.status(503).json({ error: 'Could not update the password. Please try again.' });
  }
});


app.post('/api/admin/users', async (req, res) => {
 if (!requestHasValidOrigin(req)) { res.status(403).json({ error: 'Forbidden origin.' }); return; }
 if (!await requireActiveAdmin(req)) { res.status(403).json({ error: 'Admin access required.' }); return; }
 const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 20) : '';
 const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 255) : '';
 const password = typeof req.body?.password === 'string' ? req.body.password : '';
 const mustChangePassword = req.body?.mustChangePassword !== false;
 if (!phone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128) {
  res.status(400).json({ error: 'Enter a phone number, valid email, and temporary password of 12–128 characters.' }); return;
 }
 try {
  const user = await createUserAccount({ phone, email, password, mustChangePassword });
  res.status(201).json({ ok: true, user: { id: user.id, phone: user.phone, email: user.email, account_status: user.account_status, must_change_password: user.must_change_password } });
 } catch (err: any) {
  if (String(err?.code || '') === 'ER_DUP_ENTRY') { res.status(409).json({ error: 'That phone number or email is already registered.' }); return; }
  console.error('Admin create user failed:', String(err?.message || err).slice(0,160));
  res.status(503).json({ error: 'Could not create user. Please try again.' });
 }
});

app.post('/api/admin/guest/reset-password', async (req, res) => {
 if (!requestHasValidOrigin(req)) { res.status(403).json({ error: 'Forbidden origin.' }); return; }
 if (!await requireActiveAdmin(req)) { res.status(403).json({ error: 'Admin access required.' }); return; }
 try {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 12 || password.length > 128) { res.status(400).json({ error: 'Choose a guest password of 12–128 characters.' }); return; }
  await resetGuestUserPassword(password);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true });
 } catch (err: any) {
  if (String(err?.message || '').includes('Active guest account not found')) { res.status(404).json({ error: 'Active guest account not found. Create or activate it first.' }); return; }
  console.error('Admin guest password reset failed:', String(err?.message || err).slice(0,160));
  res.status(503).json({ error: 'Could not reset the guest password.' });
 }
});
app.get('/api/admin/stats', async (req, res) => {
 if (!await requireActiveAdmin(req)) { res.status(403).json({ error: 'Admin access required.' }); return; }
 try { res.setHeader('Cache-Control', 'no-store'); res.json(await getUserStats()); }
 catch (err: any) { console.error('Admin statistics failed:', String(err?.message || err).slice(0,160)); res.status(503).json({ error: 'Could not load Admin statistics.' }); }
});

app.get('/api/admin/users', async (req, res) => {
 if (!await requireActiveAdmin(req)) { res.status(403).json({ error: 'Admin access required.' }); return; }
 try { res.setHeader('Cache-Control', 'no-store'); res.json({ users: await listUsers() }); }
 catch (err: any) { console.error('Admin user list failed:', String(err?.message || err).slice(0,160)); res.status(503).json({ error: 'Could not load users.' }); }
});
app.patch('/api/admin/users/:id/status', async (req, res) => {
 if (!requestHasValidOrigin(req)) { res.status(403).json({ error: 'Forbidden origin.' }); return; }
 if (!await requireActiveAdmin(req)) { res.status(403).json({ error: 'Admin access required.' }); return; }
 const status = req.body?.status;
 if (status !== 'Active' && status !== 'Inactive') { res.status(400).json({ error: 'Status must be Active or Inactive.' }); return; }
 try {
  const updated = await setUserStatus(String(req.params['id'] || ''), status);
  if (!updated) { res.status(404).json({ error: 'User not found.' }); return; }
  res.json({ ok: true, status });
 } catch (err: any) { console.error('Admin user status update failed:', String(err?.message || err).slice(0,160)); res.status(503).json({ error: 'Could not update user status.' }); }
});
app.delete('/api/admin/users/:id', async (req, res) => {
 if (!requestHasValidOrigin(req)) { res.status(403).json({ error: 'Forbidden origin.' }); return; }
 if (!await requireActiveAdmin(req)) { res.status(403).json({ error: 'Admin access required.' }); return; }
 try {
  const deleted = await deleteUser(String(req.params['id'] || ''));
  if (!deleted) { res.status(404).json({ error: 'User not found.' }); return; }
  res.json({ ok: true });
 } catch (err: any) { console.error('Admin user deletion failed:', String(err?.message || err).slice(0,160)); res.status(503).json({ error: 'Could not delete user.' }); }
});

app.post('/api/admin/logout', (req, res) => {
  if (!requestHasValidOrigin(req)) { res.status(403).json({ error: 'Forbidden origin.' }); return; }
  clearAdminCookie(res);
  res.json({ ok: true });
});

// ---------- Spotify Catalog & Library ----------

app.get('/api/spotify/categories', async (_req, res) => {
  res.json({
    categories: CURATED_NICHE_GENRES,
    spotifyConfigured: isSpotifyConfigured(),
  });
});

app.get('/api/spotify/category/:id/tracks', async (req, res) => {
  const category = CURATED_NICHE_GENRES.find((c) => c.id === req.params['id']);
  if (!category) {
    res.status(404).json({ error: 'Genre not found.', tracks: [] });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = await getUserAccessToken(sid, (value) => setCookie(res, SESSION_COOKIE_NAME, value, { ...BASE_COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 }));
  if (!token) {
    res.status(401).json({ error: 'Connect Spotify from the top bar to browse Spotify tracks.', code: 'SPOTIFY_AUTH_REQUIRED', tracks: [] });
    return;
  }
  try {
    const params = new URLSearchParams({ q: category.query, type: 'track', limit: '10' });
    const data = await spotifyApiFetch<{ tracks?: { items?: any[] } }>(`/search?${params.toString()}`, token);
    const tracks = (data.tracks?.items || []).filter((t) => t?.id).map((t) => normalizeSpotifyTrack(t, category.name));
    res.json({ category, tracks, provider: 'spotify' });
  } catch (err: any) {
    console.error('Spotify category tracks error:', err?.message || err);
    res.status(502).json({ error: 'Spotify could not load this genre right now. Please try again.', tracks: [] });
  }
});

app.get('/api/spotify/search', async (req, res) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
  const limitRaw = Number(req.query['limit'] || 24);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 10) : 10;
  if (!q) {
    res.json({ tracks: [], artists: [], provider: 'spotify' });
    return;
  }
  const allowCatalogFallback = req.query['catalogFallback'] === '1';
  const searchLocalCatalog = async () => {
    const catalog = await fetchPublicCatalogTracks(q, limit);
    res.json({ query: q, tracks: catalog.tracks, artists: catalog.artists, provider: 'catalog' });
  };
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = await getUserAccessToken(sid, (value) => setCookie(res, SESSION_COOKIE_NAME, value, { ...BASE_COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 }));
  if (!token) {
    if (allowCatalogFallback) {
      try { await searchLocalCatalog(); } catch (err: any) {
        console.error('Local catalog search error:', err?.message || err);
        res.status(502).json({ error: 'Local music catalog search failed. Please try again.', tracks: [], artists: [], provider: 'catalog' });
      }
      return;
    }
    res.status(401).json({ error: 'Connect Spotify from the top bar to search Spotify tracks.', code: 'SPOTIFY_AUTH_REQUIRED', tracks: [], artists: [], provider: 'spotify' });
    return;
  }
  try {
    const params = new URLSearchParams({ q, type: 'track,artist', limit: String(limit) });
    const data = await spotifyApiFetch<{ tracks?: { items?: any[] }; artists?: { items?: any[] } }>(`/search?${params.toString()}`, token);
    const tracks = (data.tracks?.items || []).filter((t) => t?.id).map((t) => normalizeSpotifyTrack(t));
    const artists = (data.artists?.items || []).slice(0, 6).map((artist) => ({
      id: artist.id,
      name: artist.name,
      genres: (artist.genres || []).slice(0, 3),
      image: artist.images?.[0]?.url || null,
      followers: artist.followers?.total || 0,
      spotifyUrl: artist.external_urls?.spotify || `https://open.spotify.com/artist/${artist.id}`,
    }));
    res.json({ query: q, tracks, artists, provider: 'spotify' });
  } catch (err: any) {
    console.error('Spotify search error:', err?.message || err);
    if (allowCatalogFallback) {
      try { await searchLocalCatalog(); } catch (catalogErr: any) {
        console.error('Local catalog fallback error:', catalogErr?.message || catalogErr);
        res.status(502).json({ error: 'Spotify and local catalog search are unavailable right now.', tracks: [], artists: [], provider: 'catalog' });
      }
      return;
    }
    const status = typeof err?.status === 'number' ? err.status : 502;
    const providerMessage = String(err?.message || '')
      .replace(/^Spotify API \\d+:\\s*/, '')
      .slice(0, 500);
    res.status(status >= 400 && status <= 599 ? status : 502).json({
      error: `Spotify search failed (${status}): ${providerMessage || 'No provider details returned.'}`,
      tracks: [],
      artists: [],
      provider: 'spotify',
    });
  }
});

app.get('/api/spotify/popular', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = await getUserAccessToken(sid, (value) => setCookie(res, SESSION_COOKIE_NAME, value, { ...BASE_COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 }));
  if (!token) {
    res.status(401).json({ error: 'Connect Spotify from the top bar to load Spotify tracks.', code: 'SPOTIFY_AUTH_REQUIRED', tracks: [], provider: 'spotify' });
    return;
  }
  try {
    // Use Spotify's public track search for the Popular page. The previous
    // implementation called /me/top/tracks first; account-specific endpoint
    // restrictions could fail the entire page before its fallback search ran.
    // Spotify Development Mode currently accepts at most 10 results per
    // /search request. Fetch four pages of 10 to retain a 40-track Popular list.
    const pages = await Promise.all([0, 10, 20, 30].map(async (offset) => {
      const params = new URLSearchParams({
        q: 'popular hits',
        type: 'track',
        limit: '10',
        offset: String(offset),
      });
      const data = await spotifyApiFetch<{ tracks?: { items?: any[] } }>(
        `/search?${params.toString()}`,
        token,
      );
      return data.tracks?.items || [];
    }));
    const tracks = pages.flat()
      .filter((t) => t?.id)
      .map((t) => normalizeSpotifyTrack(t, 'Popular on Spotify'))
      .sort((x, y) => y.popularity - x.popularity);
    res.json({ source: 'spotify_search', provider: 'spotify', tracks });
  } catch (err: any) {
    console.error('Spotify popular error:', err?.message || err);
    const status = typeof err?.status === 'number' ? err.status : 502;
    // Return Spotify's own safe error text (never the bearer token) so a 403
    // can be distinguished from a missing scope, app restriction, or policy block.
    const providerMessage = String(err?.message || '')
      .replace(/^Spotify API \\d+:\\s*/, '')
      .slice(0, 500);
    res.status(status >= 400 && status <= 599 ? status : 502).json({
      error: `Spotify popular request failed (${status}): ${providerMessage || 'No provider details returned.'}`,
      tracks: [],
      provider: 'spotify',
    });
  }
});

app.get('/api/spotify/library', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const userToken = await getUserAccessToken(sid, (value) => setCookie(res, SESSION_COOKIE_NAME, value, { ...BASE_COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 }));
  if (!userToken) {
    res.status(401).json({
      error: 'Connect your Spotify account to view your saved library.',
      code: 'SPOTIFY_AUTH_REQUIRED',
      tracks: [],
      playlists: [],
    });
    return;
  }

  try {
    const [savedData, playlistData] = await Promise.all([
      spotifyApiFetch<{ items?: Array<{ track?: any }> }>('/me/tracks?limit=30', userToken),
      spotifyApiFetch<{ items?: any[] }>('/me/playlists?limit=12', userToken),
    ]);

    const tracks = (savedData.items || [])
      .map((entry) => entry.track)
      .filter((t) => t && t.id)
      .map((t) => normalizeSpotifyTrack(t, 'Saved Library'));

    const playlists = (playlistData.items || [])
      .filter((p) => p && p.id)
      .map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description || '',
        image: p.images?.[0]?.url || null,
        trackCount: p.tracks?.total || 0,
        spotifyUrl: p.external_urls?.spotify || `https://open.spotify.com/playlist/${p.id}`,
      }));

    res.json({ tracks, playlists });
  } catch (err: any) {
    console.error('Spotify library error:', err?.message || err);
    res.status(502).json({
      error: err?.message || 'Unable to load your Spotify library.',
      tracks: [],
      playlists: [],
    });
  }
});

app.post('/api/spotify/playback/play', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const uri = typeof req.body?.uri === 'string' ? req.body.uri.trim() : '';
  if (!uri.startsWith('spotify:track:')) {
    res.status(400).json({ error: 'Invalid track URI.' });
    return;
  }

  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const userToken = await getUserAccessToken(sid, (value) => setCookie(res, SESSION_COOKIE_NAME, value, { ...BASE_COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 }));
  if (!userToken) {
    res.json({ mode: 'embed', reason: 'Not connected to Spotify account' });
    return;
  }

  try {
    await spotifyApiFetch('/me/player/play', userToken, {
      method: 'PUT',
      body: JSON.stringify({ uris: [uri] }),
    });
    res.json({ mode: 'spotify_connect' });
  } catch (err: any) {
    res.json({
      mode: 'embed',
      reason:
        err?.status === 404
          ? 'No active Spotify device found — using built-in Spotify player.'
          : err?.status === 403
            ? 'Spotify Connect requires Premium — using built-in Spotify player.'
            : 'Using built-in Spotify player.',
    });
  }
});

// ---------- Flipkart Affiliate Shopping Search ----------

app.post('/api/shopping/interpret', async (req, res) => {
  const transcript = typeof req.body?.transcript === 'string'
    ? req.body.transcript.trim().slice(0, 2000)
    : '';
  const languageName =
    typeof req.body?.languageName === 'string' ? req.body.languageName.trim().slice(0, 80) : 'Auto-detect';
  const languageCode =
    typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim().slice(0, 16) : 'auto';

  if (!transcript) {
    res.status(400).json({ error: 'Transcript is required.' });
    return;
  }

  const wordCount = transcript.split(/\s+/).filter(Boolean).length;

  // Allow direct Flipkart catalog search when Cloudflare Workers AI isn't configured yet.
  if (!isCloudflareAIConfigured()) {
    res.json({
      transcript,
      languageCode,
      languageName,
      detectedLanguage: languageName === 'Auto-detect' ? 'Auto' : languageName,
      action: 'shopping_search',
      query: transcript.slice(0, 220),
      filterKeywords: '',
      categoryId: '',
      responseText: `Searching Flipkart for "${transcript.slice(0, 100)}".`,
      englishTranslation: `Searching Flipkart for "${transcript.slice(0, 100)}".`,
      wordCount,
      engine: 'direct',
    });
    return;
  }

  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']!.trim();
  const apiToken = process.env['CLOUDFLARE_API_TOKEN']!.trim();
  const model = process.env['CLOUDFLARE_AI_MODEL']?.trim() || '@cf/zai-org/glm-4.7-flash';

  try {
    const cloudflareResponse = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: `You are SoundBox's multilingual Flipkart Shopping Search translator. Users may speak in ANY language (Hindi, Marathi, Tamil, Telugu, Bengali, Spanish, French, Japanese, Korean, Portuguese, Arabic, German, English, or mixed languages).
Convert the user's request into a crisp, accurate Flipkart product search query.

Return EXACTLY ONE valid JSON object with these fields and nothing else:
{"action":"shopping_search","query":"string","filterKeywords":"string","detectedLanguage":"string","responseText":"string","englishTranslation":"string"}

Rules:
- Translate/transliterate product names, brands, categories, colors, sizes, gender/age group (men, women, boys, girls, kids), model numbers, and features into clear English/Roman product search keywords in "query".
- Remove filler/polite command words ("please show me", "buy", "I want", "Search Flipkart for", "मला दाखव", "मुझे दिखाओ", etc.) so only product-relevant terms remain in "query".
- In "filterKeywords", include 1-4 concise exact keywords (brand, color, artist, size, model, or key feature) to prioritize matching Flipkart items.
- In "detectedLanguage", report the language name you recognized (e.g. "Marathi", "Hindi", "English").
- In "responseText", write 1 short friendly spoken confirmation in the user's language suitable for text-to-speech.
- In "englishTranslation", write the clear English meaning of what you are searching for.
- Do not include markdown fences, comments, or extra prose outside the single JSON object.`,
            },
            {
              role: 'user',
              content: `Selected language hint: ${languageName} (${languageCode}).\nFull captured transcript (${wordCount} words): "${transcript}"`,
            },
          ],
          max_completion_tokens: 550,
          temperature: 0,
          chat_template_kwargs: { enable_thinking: false },
        }),
        signal: AbortSignal.timeout(45000),
      },
    );

    const cloudflareData = (await cloudflareResponse.json()) as any;
    const result = cloudflareData?.result;
    const messageContent =
      cloudflareData?.choices?.[0]?.message?.content ??
      result?.choices?.[0]?.message?.content ??
      cloudflareData?.result?.message?.content;
    const contentText = typeof messageContent === 'string'
      ? messageContent
      : Array.isArray(messageContent)
        ? messageContent.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('')
        : '';
    const rawModelText =
      contentText ||
      (typeof result === 'string' ? result : '') ||
      (typeof result?.response === 'string' ? result.response : '') ||
      (typeof result?.output_text === 'string' ? result.output_text : '') ||
      (typeof result?.text === 'string' ? result.text : '') ||
      (typeof cloudflareData?.response === 'string' ? cloudflareData.response : '') ||
      '';

    const jsonMatch = rawModelText.trim().match(/\{[\s\S]*\}/);
    if (!cloudflareResponse.ok || cloudflareData?.success === false || !jsonMatch) {
      res.json({
        transcript,
        languageCode,
        languageName,
        detectedLanguage: languageName === 'Auto-detect' ? 'Auto' : languageName,
        action: 'shopping_search',
        query: transcript.slice(0, 220),
        filterKeywords: '',
        categoryId: '',
        responseText: `Searching Flipkart for "${transcript.slice(0, 100)}".`,
        englishTranslation: `Searching Flipkart for "${transcript.slice(0, 100)}".`,
        wordCount,
        engine: 'direct',
      });
      return;
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      query?: string;
      filterKeywords?: string;
      detectedLanguage?: string;
      responseText?: string;
      englishTranslation?: string;
    };

    const query = (typeof parsed.query === 'string' && parsed.query.trim()
      ? parsed.query.trim()
      : transcript
    ).slice(0, 220);

    res.json({
      transcript,
      languageCode,
      languageName,
      detectedLanguage: typeof parsed.detectedLanguage === 'string' && parsed.detectedLanguage.trim()
        ? parsed.detectedLanguage.trim().slice(0, 60)
        : (languageName === 'Auto-detect' ? 'Auto' : languageName),
      action: 'shopping_search',
      query,
      filterKeywords: typeof parsed.filterKeywords === 'string' ? parsed.filterKeywords.trim().slice(0, 120) : '',
      categoryId: '',
      responseText: typeof parsed.responseText === 'string' && parsed.responseText.trim()
        ? parsed.responseText.trim().slice(0, 500)
        : `Searching Flipkart for ${query}.`,
      englishTranslation: typeof parsed.englishTranslation === 'string'
        ? parsed.englishTranslation.trim().slice(0, 500)
        : `Searching Flipkart for ${query}.`,
      wordCount,
      engine: 'cloudflare_ai',
    });
  } catch (err: any) {
    console.error('Shopping interpreter processing error:', String(err?.message || err).slice(0, 180));
    res.json({
      transcript,
      languageCode,
      languageName,
      detectedLanguage: languageName === 'Auto-detect' ? 'Auto' : languageName,
      action: 'shopping_search',
      query: transcript.slice(0, 220),
      filterKeywords: '',
      categoryId: '',
      responseText: `Searching Flipkart for "${transcript.slice(0, 100)}".`,
      englishTranslation: `Searching Flipkart for "${transcript.slice(0, 100)}".`,
      wordCount,
      engine: 'direct',
    });
  }
});

app.get('/api/shopping/search', async (req, res) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0, 220) : '';
  const filter = typeof req.query['filter'] === 'string' ? req.query['filter'].trim().slice(0, 120) : '';
  const limitRaw = Number(req.query['limit'] || 16);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 24) : 16;

  if (!q) {
    res.status(400).json({
      configured: isFlipkartConfigured(),
      affiliateAttached: false,
      query: '',
      filter,
      effectiveQuery: '',
      filterApplied: false,
      total: 0,
      products: [],
      error: 'Search query is required.',
    });
    return;
  }

  try {
    const result = await searchFlipkartProducts(q, { filter, limit });
    res.setHeader('Cache-Control', 'no-store');
    if (!result.configured) {
      res.status(503).json(result);
      return;
    }
    res.json(result);
  } catch (err: any) {
    console.error('Flipkart product search error:', String(err?.message || err).slice(0, 200));
    res.status(502).json({
      configured: isFlipkartConfigured(),
      affiliateAttached: false,
      query: q,
      filter,
      effectiveQuery: q,
      filterApplied: false,
      total: 0,
      products: [],
      error: 'Unable to search Flipkart products right now. Please try again.',
    });
  }
});

// ---------- ElevenLabs Voice Interpreter Compatibility ----------

app.get('/api/elevenlabs/voices', async (_req, res) => {
  if (!isElevenLabsConfigured()) {
    res.json({
      configured: false,
      voices: [],
    });
    return;
  }

  try {
    const resp = await fetch('https://api.elevenlabs.io/v1/voices', {
      headers: { 'xi-api-key': process.env['ELEVENLABS_API_KEY'] || '' },
    });
    if (!resp.ok) {
      throw new Error(`ElevenLabs voices error (${resp.status})`);
    }
    const data = (await resp.json()) as {
      voices?: Array<{
        voice_id: string;
        name: string;
        category?: string;
        labels?: Record<string, string>;
      }>;
    };
    const voices = (data.voices || []).slice(0, 20).map((v) => ({
      id: v.voice_id,
      name: v.name,
      category: v.category || 'premade',
      accent: v.labels?.['accent'] || '',
      description: v.labels?.['description'] || v.labels?.['use_case'] || '',
    }));
    res.json({ configured: true, voices });
  } catch (err: any) {
    console.error('ElevenLabs voices error:', err?.message || err);
    res.status(502).json({
      configured: true,
      error: err?.message || 'Unable to load ElevenLabs voices.',
      voices: [],
    });
  }
});

app.post('/api/elevenlabs/tts', async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 800) : '';
  const requestedVoiceId = typeof req.body?.voiceId === 'string' ? req.body.voiceId.trim() : '';

  if (!text) {
    res.status(400).json({ error: 'Text is required for speech synthesis.' });
    return;
  }

  if (!isElevenLabsConfigured()) {
    res.status(503).json({
      error: 'ELEVENLABS_API_KEY is not configured in Settings > Secrets.',
      code: 'ELEVENLABS_NOT_CONFIGURED',
    });
    return;
  }

  const defaultVoice =
    process.env['ELEVENLABS_VOICE_ID']?.trim() || 'EXAVITQu4vr4xnSDxMaL'; // Sarah (multilingual)
  const voiceId = isValidVoiceId(requestedVoiceId) ? requestedVoiceId : defaultVoice;

  try {
    const resp = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
      method: 'POST',
      headers: {
        'xi-api-key': process.env['ELEVENLABS_API_KEY'] || '',
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_multilingual_v2',
        voice_settings: {
          stability: 0.45,
          similarity_boost: 0.78,
          style: 0.25,
          use_speaker_boost: true,
        },
      }),
    });

    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`ElevenLabs TTS (${resp.status}): ${errBody.slice(0, 240)}`);
    }

    const arrayBuffer = await resp.arrayBuffer();
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(arrayBuffer));
  } catch (err: any) {
    console.error('ElevenLabs TTS error:', err?.message || err);
    res.status(502).json({ error: err?.message || 'ElevenLabs speech synthesis failed.' });
  }
});

app.post('/api/elevenlabs/stt', async (req, res) => {
  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
  const mimeType =
    typeof req.body?.mimeType === 'string' && req.body.mimeType.startsWith('audio/')
      ? req.body.mimeType
      : 'audio/webm';
  const languageCode =
    typeof req.body?.languageCode === 'string' ? req.body.languageCode.slice(0, 8) : '';

  if (!audioBase64) {
    res.status(400).json({ error: 'Audio data is required.' });
    return;
  }

  if (!isElevenLabsConfigured()) {
    res.status(503).json({
      error: 'ELEVENLABS_API_KEY is not configured in Settings > Secrets.',
      code: 'ELEVENLABS_NOT_CONFIGURED',
    });
    return;
  }

  try {
    const buffer = Buffer.from(audioBase64, 'base64');
    const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm';
    const formData = new FormData();
    formData.append('model_id', 'scribe_v1');
    if (languageCode) {
      formData.append('language_code', languageCode.split('-')[0]);
    }
    const blob = new Blob([buffer], { type: mimeType });
    formData.append('file', blob, `voice-command.${ext}`);

    const resp = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
      method: 'POST',
      headers: {
        'xi-api-key': process.env['ELEVENLABS_API_KEY'] || '',
      },
      body: formData,
    });

    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`ElevenLabs STT (${resp.status}): ${errBody.slice(0, 240)}`);
    }

    const data = (await resp.json()) as { text?: string; language_code?: string };
    res.json({
      text: (data.text || '').trim(),
      detectedLanguage: data.language_code || languageCode,
    });
  } catch (err: any) {
    console.error('ElevenLabs STT error:', err?.message || err);
    res.status(502).json({ error: err?.message || 'ElevenLabs transcription failed.' });
  }
});

// ---------- Local-Language Interpreter Brain (Cloudflare Workers AI) ----------

app.post('/api/interpreter/command', async (req, res) => {
  const transcript = typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
  const languageName =
    typeof req.body?.languageName === 'string' ? req.body.languageName.trim() : 'English';
  const languageCode =
    typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim() : 'en-US';
  const currentTrack =
    req.body?.currentTrack && typeof req.body.currentTrack === 'object'
      ? `${req.body.currentTrack.name || ''} by ${req.body.currentTrack.artists || ''}`
      : 'None';

  if (!transcript) {
    res.status(400).json({ error: 'Transcript is required.' });
    return;
  }

  if (!isCloudflareAIConfigured()) {
    res.status(503).json({
      error: 'Configure CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in Vercel environment variables.',
      code: 'CLOUDFLARE_AI_NOT_CONFIGURED',
    });
    return;
  }

  const categorySummary = CURATED_NICHE_GENRES.map((c) => `${c.id}: ${c.name}`).join(', ');
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']!.trim();
  const apiToken = process.env['CLOUDFLARE_API_TOKEN']!.trim();
  const model = process.env['CLOUDFLARE_AI_MODEL']?.trim() || '@cf/zai-org/glm-4.7-flash';

  try {
    const cloudflareResponse = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: `You are SoundBoom's multilingual music interpreter. Understand typed text and transcribed speech in any language, especially ${languageName} (${languageCode}). Return exactly one valid JSON object with these fields:
{"action":"play_search|open_category|play_popular|pause|resume|next|previous|volume_up|volume_down|explain_track|unknown","query":"string","categoryId":"string","responseText":"string","englishTranslation":"string"}
Available genre categories: ${categorySummary}.
Currently playing track: ${currentTrack}.

Rules:
- Write responseText warmly and naturally in ${languageName}; keep it concise, 1-2 short spoken sentences suitable for ElevenLabs text-to-speech.
- Provide englishTranslation with the clear English meaning of responseText.
- For any request to play a song, songs by an artist, or music, choose action "play_search".
- Treat the transcript as speech-to-text output, which may contain phonetic misspellings, especially for artist names in Indian languages.
- Correct an obvious speech-recognition misspelling to the well-known artist or song name when the surrounding words make the intended identity clear. For example, a Marathi request like “बका महाबेशकरची गाणी लावा” is an ASR error for “लता मंगेशकरची गाणी लावा”; set query to “Lata Mangeshkar”.
- Preserve the intended artist, song title, and film/album name in query. Do not substitute a similar artist, genre, cover, or unrelated track. If the name is genuinely ambiguous, ask a short clarification instead of guessing.
- When a Marathi speaker says a song title followed by “from” and a Marathi film title, transliterate the title and film name into English letters and search those exact names together. Example: “प्ले अभ्यास हा फ्रॉम यंदा कर्तव्य आहे” means search for “Abhyas Ha Yanda Kartavya Aahe”; it does NOT mean Prateek Kuhad or generic indie music.
- Never invent an artist to fill in a missing artist name. A film name is a search constraint, not permission to recommend unrelated artists.
- If the user names only an artist, search that artist.
- Never return "unknown" for a clear request to play music. If the requested artist/song cannot be identified, ask a concise clarification in responseText.
- For "open_category", choose the closest exact categoryId from the available list.
- For playback controls, leave query and categoryId empty.
- Return exactly one compact JSON object and nothing else.
- This is a machine-readable response. Never answer in ordinary prose, even when the user writes in Hindi, Marathi, Tamil, Telugu, Bengali, Spanish, French, Japanese, Korean, Portuguese, Arabic, or German.
- Keep JSON keys and action values exactly as specified in English/ASCII. Put the user's language only inside responseText.
- Do not include reasoning, analysis, markdown fences, prefixes, or explanations outside the JSON object.
- Ensure all JSON strings are properly escaped.`,
            },
            {
              role: 'user',
              content: `User instruction (${languageName}): "${transcript}"`,
            },
          ],
          max_completion_tokens: 500,
          temperature: 0,
          chat_template_kwargs: { enable_thinking: false },
        }),
        signal: AbortSignal.timeout(45000),
      },
    );

    const cloudflareData = await cloudflareResponse.json() as any;

    // Workers AI /ai/run responses differ by model and API version.
    // Accept the documented chat-completion envelope and legacy text shapes.
    const result = cloudflareData?.result;
    const messageContent =
      cloudflareData?.choices?.[0]?.message?.content ??
      result?.choices?.[0]?.message?.content ??
      cloudflareData?.result?.message?.content;
    const contentText = typeof messageContent === 'string'
      ? messageContent
      : Array.isArray(messageContent)
        ? messageContent.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('')
        : '';
    const rawModelText =
      contentText ||
      (typeof cloudflareData?.choices?.[0]?.message?.reasoning_content === 'string' ? cloudflareData.choices[0].message.reasoning_content : '') ||
      (typeof result === 'string' ? result : '') ||
      (typeof result?.response === 'string' ? result.response : '') ||
      (typeof result?.output_text === 'string' ? result.output_text : '') ||
      (typeof result?.text === 'string' ? result.text : '') ||
      (typeof result?.choices?.[0]?.text === 'string' ? result.choices[0].text : '') ||
      (typeof cloudflareData?.response === 'string' ? cloudflareData.response : '') ||
      '';

    if (!cloudflareResponse.ok || cloudflareData?.success === false || !rawModelText.trim()) {
      const providerMessage = Array.isArray(cloudflareData?.errors)
        ? cloudflareData.errors.map((item: any) => item?.message).filter(Boolean).join('; ')
        : '';
      const isLimited = cloudflareResponse.status === 429;
      // Log only response structure, never prompts, tokens, or user content.
      console.error('Cloudflare AI response shape:', {
        status: cloudflareResponse.status,
        success: cloudflareData?.success,
        resultType: typeof result,
        resultKeys: result && typeof result === 'object' ? Object.keys(result) : [],
        topLevelKeys: cloudflareData && typeof cloudflareData === 'object' ? Object.keys(cloudflareData) : [],
        providerMessage,
      });
      res.status(isLimited ? 429 : 502).json({
        code: isLimited ? 'CLOUDFLARE_AI_LIMIT' : 'CLOUDFLARE_AI_RESPONSE_UNRECOGNIZED',
        error: isLimited
          ? 'SoundBoom has reached the current Cloudflare AI usage limit. Please try again later.'
          : `Cloudflare returned HTTP ${cloudflareResponse.status}, but SoundBoom could not read the model response.`,
      });
      return;
    }

    const rawText = rawModelText.trim();
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('Cloudflare AI returned an invalid response format.');

    const parsed = JSON.parse(jsonMatch[0]) as {
      action?: string;
      query?: string;
      categoryId?: string;
      responseText?: string;
      englishTranslation?: string;
    };
    const allowedActions = new Set([
      'play_search', 'open_category', 'play_popular', 'pause', 'resume',
      'next', 'previous', 'volume_up', 'volume_down', 'explain_track', 'unknown',
    ]);
    const action = allowedActions.has(String(parsed.action)) ? String(parsed.action) : 'unknown';

    // Deterministic Marathi title + film correction for this known phonetic utterance.
    // Keep both names in the Spotify query so the interpreter cannot drift to an unrelated artist.
    const transcriptHasAbhyasFilm =
      languageCode === 'mr-IN' &&
      /अभ्यास/.test(transcript) &&
      /यंदा/.test(transcript) &&
      /कर्तव्य/.test(transcript);
    const searchQuery = transcriptHasAbhyasFilm
      ? 'Abhyas Ha Yanda Kartavya Aahe'
      : typeof parsed.query === 'string' ? parsed.query.slice(0, 240) : '';

    res.json({
      transcript,
      languageCode,
      languageName,
      action: transcriptHasAbhyasFilm ? 'play_search' : action,
      query: searchQuery,
      categoryId: typeof parsed.categoryId === 'string' ? parsed.categoryId.slice(0, 100) : '',
      responseText: typeof parsed.responseText === 'string' ? parsed.responseText.slice(0, 500) : 'I could not understand that request. Please try again.',
      englishTranslation: typeof parsed.englishTranslation === 'string' ? parsed.englishTranslation.slice(0, 500) : '',
    });
  } catch (err: any) {
    const detail = String(err?.message || err || 'Unknown interpreter error').slice(0, 300);
    console.error('SoundBoom interpreter processing error:', detail);
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    const isJsonError = err instanceof SyntaxError;
    res.status(timedOut ? 504 : 502).json({
      code: timedOut ? 'CLOUDFLARE_AI_TIMEOUT' : isJsonError ? 'CLOUDFLARE_AI_INVALID_JSON' : 'CLOUDFLARE_AI_PROCESSING_ERROR',
      error: timedOut
        ? 'The music interpreter took too long to respond. Please try again.'
        : isJsonError
          ? 'Cloudflare returned text that SoundBoom could not interpret. Please try again.'
          : `SoundBoom interpreter error: ${detail}`,
    });
  }
});

// ---------- YouTube Voice Search & Multilingual Interpreter ----------

app.post('/api/youtube/stt', async (req, res) => {
  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
  const mime = typeof req.body?.mimeType === 'string' && req.body.mimeType.startsWith('audio/')
    ? req.body.mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
  const requested = typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim() : 'unknown';
  if (!audioBase64) { res.status(400).json({ error: 'Audio data is required.' }); return; }
  const apiKey = process.env['SARVAM_API_KEY']?.trim();
  if (!apiKey) { res.status(503).json({ error: 'SARVAM_API_KEY is not configured in Settings > Secrets.', code: 'SARVAM_NOT_CONFIGURED' }); return; }
  const buffer = Buffer.from(audioBase64, 'base64');
  if (!buffer.length || buffer.length > 6 * 1024 * 1024) { res.status(400).json({ error: 'Audio recording is empty or too large (max 6 MB).' }); return; }
  const supported = new Set(['as-IN','bn-IN','brx-IN','doi-IN','en-IN','gu-IN','hi-IN','kn-IN','kok-IN','ks-IN','mai-IN','ml-IN','mni-IN','mr-IN','ne-IN','od-IN','pa-IN','sa-IN','sat-IN','sd-IN','ta-IN','te-IN','ur-IN']);
  const languageCode = requested === 'auto' || requested === 'unknown' ? 'unknown' : requested === 'en-US' ? 'en-IN' : supported.has(requested) ? requested : 'unknown';
  const ext = mime.includes('mp4') || mime.includes('m4a') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('wav') ? 'wav' : mime.includes('mpeg') ? 'mp3' : mime.includes('aac') ? 'aac' : 'webm';
  try {
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mime }), `youtube-voice.${ext}`);
    form.append('model', 'saaras:v4');
    form.append('mode', 'transcribe');
    form.append('language_code', languageCode);
    const upstream = await fetch('https://api.sarvam.ai/speech-to-text', {
      method: 'POST', headers: { 'api-subscription-key': apiKey }, body: form,
      signal: AbortSignal.timeout(45000),
    });
    const data = await upstream.json().catch(() => ({})) as { transcript?: string; language_code?: string; error?: { message?: string } | string; message?: string };
    if (!upstream.ok) {
      const detail = typeof data.error === 'string' ? data.error : data.error?.message || data.message || 'Sarvam speech recognition failed.';
      throw new Error(`Sarvam Saaras STT (${upstream.status}): ${String(detail).slice(0, 220)}`);
    }
    const transcript = (data.transcript || '').trim();
    if (!transcript) { res.status(422).json({ error: 'Sarvam did not detect any speech. Please try again.' }); return; }
    res.json({ text: transcript, detectedLanguage: data.language_code || languageCode, engine: 'sarvam_saaras_v4', wordCount: transcript.split(/\s+/).filter(Boolean).length });
  } catch (err: any) {
    const detail = String(err?.message || err).slice(0, 240);
    console.error('YouTube Sarvam Saaras STT error:', detail);
    res.status(502).json({ error: detail });
  }
});

app.post('/api/sarvam/tts', async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 2000) : '';
  const languageCode = typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim().slice(0, 12) : 'en-IN';
  if (!text) { res.status(400).json({ error: 'Text is required for speech synthesis.' }); return; }
  const apiKey = process.env['SARVAM_API_KEY']?.trim();
  if (!apiKey) { res.status(503).json({ error: 'SARVAM_API_KEY is not configured in Settings > Secrets.', code: 'SARVAM_NOT_CONFIGURED' }); return; }
  const allowed = new Set(['en-IN','hi-IN','bn-IN','gu-IN','kn-IN','ml-IN','mr-IN','od-IN','pa-IN','ta-IN','te-IN']);
  if (!allowed.has(languageCode)) { res.status(400).json({ error: `Sarvam Bulbul V4 Flash does not support spoken replies in ${languageCode}.` }); return; }
  try {
    const upstream = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: { 'api-subscription-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model: 'bulbul:v4-flash', speaker: 'shubh_enhi_ads', language_code: languageCode, output_audio_codec: 'mp3', speech_sample_rate: 22050 }),
      signal: AbortSignal.timeout(45000),
    });
    const data = await upstream.json().catch(() => ({})) as { audios?: string[]; error?: { message?: string } | string; message?: string };
    if (!upstream.ok || !data.audios?.[0]) {
      const detail = typeof data.error === 'string' ? data.error : data.error?.message || data.message || 'Sarvam speech synthesis failed.';
      throw new Error(`Sarvam Bulbul TTS (${upstream.status}): ${String(detail).slice(0, 220)}`);
    }
    const audio = Buffer.from(data.audios[0], 'base64');
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(audio.length));
    res.setHeader('Cache-Control', 'no-store');
    res.send(audio);
  } catch (err: any) {
    const detail = String(err?.message || err).slice(0, 240);
    console.error('YouTube Sarvam Bulbul TTS error:', detail);
    res.status(502).json({ error: detail });
  }
});

app.post('/api/spotify/interpret', async (req, res) => {
  const transcript = typeof req.body?.transcript === 'string'
    ? req.body.transcript.trim().slice(0, 4000)
    : '';
  const languageName =
    typeof req.body?.languageName === 'string' ? req.body.languageName.trim().slice(0, 80) : 'Auto-detect';
  const languageCode =
    typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim().slice(0, 16) : 'auto';

  if (!transcript) {
    res.status(400).json({ error: 'Transcript is required.' });
    return;
  }

  const wordCount = transcript.split(/\s+/).filter(Boolean).length;

  if (!isCloudflareAIConfigured()) {
    res.status(503).json({ error: 'Cloudflare Workers AI is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in Settings > Secrets.' });
    return;
  }

  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']!.trim();
  const apiToken = process.env['CLOUDFLARE_API_TOKEN']!.trim();
  const model = process.env['CLOUDFLARE_AI_MODEL']?.trim() || '@cf/zai-org/glm-4.7-flash';

  try {
    const cloudflareResponse = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: `You are SoundBox's multilingual Spotify Voice Search translator. The user may speak MANY words in ANY language (including Hindi, Marathi, Tamil, Telugu, Bengali, Spanish, French, Japanese, Korean, Portuguese, Arabic, German, English, or mixed languages).
Your job is to preserve MAXIMUM meaningful spoken words and convert them into the most accurate Spotify catalog search query string possible.

Return EXACTLY ONE valid JSON object with these fields and nothing else:
{"action":"play_search","query":"string","filterKeywords":"string","detectedLanguage":"string","responseText":"string","englishTranslation":"string"}

Rules:
- Carefully translate/transliterate ALL spoken entities into a clean, accurate Spotify catalog search string in "query": song title, singer, artist, composer, album, film soundtrack, genre, mood, decade, language, and version (live, acoustic, unplugged, devotional, remix, original, etc.).
- NEVER drop important spoken words or shorten a rich multi-word request down to 1-2 generic words. Capture every useful keyword from the full transcript!
- Fix obvious speech-to-text phonetic misspellings only when unambiguous (e.g. Marathi/Hindi artist or film names). Keep original proper nouns accurate in Roman/English script so Spotify matches broadly.
- In "filterKeywords", include 1-4 concise space-separated exact keywords (artist, singer, album, title) to prioritize/filter matching Spotify tracks.
- In "detectedLanguage", report the language name you recognized (e.g. "Marathi", "Hindi", "English", "Japanese").
- In "responseText", write 1 short friendly spoken confirmation in the user's language suitable for Sarvam Bulbul V4 Flash speech.
- In "englishTranslation", write the clear English meaning of what you are searching for.
- Do not include markdown fences, comments, or extra prose outside the single JSON object.`,
            },
            {
              role: 'user',
              content: `Selected language hint: ${languageName} (${languageCode}).\nFull captured transcript (${wordCount} words): "${transcript}"`,
            },
          ],
          max_completion_tokens: 650,
          temperature: 0,
          chat_template_kwargs: { enable_thinking: false },
        }),
        signal: AbortSignal.timeout(45000),
      },
    );

    const cloudflareData = (await cloudflareResponse.json()) as any;
    const result = cloudflareData?.result;
    const messageContent =
      cloudflareData?.choices?.[0]?.message?.content ??
      result?.choices?.[0]?.message?.content ??
      cloudflareData?.result?.message?.content;
    const contentText = typeof messageContent === 'string'
      ? messageContent
      : Array.isArray(messageContent)
        ? messageContent.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('')
        : '';
    const rawModelText =
      contentText ||
      (typeof result === 'string' ? result : '') ||
      (typeof result?.response === 'string' ? result.response : '') ||
      (typeof result?.output_text === 'string' ? result.output_text : '') ||
      (typeof result?.text === 'string' ? result.text : '') ||
      (typeof cloudflareData?.response === 'string' ? cloudflareData.response : '') ||
      '';

    const jsonMatch = rawModelText.trim().match(/\{[\s\S]*\}/);
    if (!cloudflareResponse.ok || cloudflareData?.success === false || !jsonMatch) {
      res.status(502).json({ error: 'Cloudflare Workers AI could not translate this Spotify request. Please try again.' });
      return;
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      query?: string;
      filterKeywords?: string;
      detectedLanguage?: string;
      responseText?: string;
      englishTranslation?: string;
    };

    const query = (typeof parsed.query === 'string' && parsed.query.trim()
      ? parsed.query.trim()
      : transcript
    ).slice(0, 300);

    res.json({
      transcript,
      languageCode,
      languageName,
      detectedLanguage: typeof parsed.detectedLanguage === 'string' && parsed.detectedLanguage.trim()
        ? parsed.detectedLanguage.trim().slice(0, 60)
        : (languageName === 'Auto-detect' ? 'Auto' : languageName),
      action: 'play_search',
      query,
      filterKeywords: typeof parsed.filterKeywords === 'string' ? parsed.filterKeywords.trim().slice(0, 120) : '',
      categoryId: '',
      responseText: typeof parsed.responseText === 'string' && parsed.responseText.trim()
        ? parsed.responseText.trim().slice(0, 500)
        : `Searching Spotify for ${query}.`,
      englishTranslation: typeof parsed.englishTranslation === 'string'
        ? parsed.englishTranslation.trim().slice(0, 500)
        : `Searching Spotify for ${query}.`,
      wordCount,
      engine: 'cloudflare_ai',
    });
  } catch (err: any) {
    console.error('Spotify interpreter processing error:', String(err?.message || err).slice(0, 180));
    res.status(502).json({ error: 'Cloudflare Workers AI could not process this Spotify request. Please try again.' });
  }
});

app.post('/api/youtube/interpret', async (req, res) => {
  const transcript = typeof req.body?.transcript === 'string'
    ? req.body.transcript.trim().slice(0, 4000)
    : '';
  const languageName =
    typeof req.body?.languageName === 'string' ? req.body.languageName.trim().slice(0, 80) : 'Auto-detect';
  const languageCode =
    typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim().slice(0, 16) : 'auto';

  if (!transcript) {
    res.status(400).json({ error: 'Transcript is required.' });
    return;
  }

  const wordCount = transcript.split(/\s+/).filter(Boolean).length;

  if (!isCloudflareAIConfigured()) {
    res.status(503).json({ error: 'Cloudflare Workers AI is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in Settings > Secrets.' });
    return;
  }

  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']!.trim();
  const apiToken = process.env['CLOUDFLARE_API_TOKEN']!.trim();
  const model = process.env['CLOUDFLARE_AI_MODEL']?.trim() || '@cf/zai-org/glm-4.7-flash';

  try {
    const cloudflareResponse = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: `You are SoundBox's multilingual YouTube Voice Search translator. The user may speak MANY words in ANY language (including Hindi, Marathi, Tamil, Telugu, Bengali, Spanish, French, Japanese, Korean, Portuguese, Arabic, German, English, or mixed languages).
Your job is to preserve MAXIMUM meaningful spoken words and convert them into the most accurate YouTube search query string possible.

Return EXACTLY ONE valid JSON object with these fields and nothing else:
{"action":"youtube_search","query":"string","filterKeywords":"string","detectedLanguage":"string","responseText":"string","englishTranslation":"string"}

Rules:
- Carefully translate/transliterate ALL spoken entities into a clean, accurate YouTube search string in "query": song/video title, artist/singer, actor, movie/film/album name, topic, tutorial subject, channel name, year, language, version (live, acoustic, official, remix, full song, interview, etc.).
- NEVER drop important spoken words or shorten a rich multi-word request down to 1-2 generic words. Capture every useful keyword from the full transcript!
- Fix obvious speech-to-text phonetic misspellings only when unambiguous (e.g. Marathi/Hindi artist or film names). Keep original proper nouns accurate in Roman/English script so YouTube matches broadly.
- In "filterKeywords", include 1-4 concise space-separated exact keywords (artist, movie, title, topic) to prioritize/filter matching YouTube results.
- In "detectedLanguage", report the language name you recognized (e.g. "Marathi", "Hindi", "English", "Japanese").
- In "responseText", write 1 short friendly spoken confirmation in the user's language suitable for Sarvam Bulbul V4 Flash speech.
- In "englishTranslation", write the clear English meaning of what you are searching for.
- Do not include markdown fences, comments, or extra prose outside the single JSON object.`,
            },
            {
              role: 'user',
              content: `Selected language hint: ${languageName} (${languageCode}).\nFull captured transcript (${wordCount} words): "${transcript}"`,
            },
          ],
          max_completion_tokens: 650,
          temperature: 0,
          chat_template_kwargs: { enable_thinking: false },
        }),
        signal: AbortSignal.timeout(45000),
      },
    );

    const cloudflareData = (await cloudflareResponse.json()) as any;
    const result = cloudflareData?.result;
    const messageContent =
      cloudflareData?.choices?.[0]?.message?.content ??
      result?.choices?.[0]?.message?.content ??
      cloudflareData?.result?.message?.content;
    const contentText = typeof messageContent === 'string'
      ? messageContent
      : Array.isArray(messageContent)
        ? messageContent.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('')
        : '';
    const rawModelText =
      contentText ||
      (typeof result === 'string' ? result : '') ||
      (typeof result?.response === 'string' ? result.response : '') ||
      (typeof result?.output_text === 'string' ? result.output_text : '') ||
      (typeof result?.text === 'string' ? result.text : '') ||
      (typeof cloudflareData?.response === 'string' ? cloudflareData.response : '') ||
      '';

    const jsonMatch = rawModelText.trim().match(/\{[\s\S]*\}/);
    if (!cloudflareResponse.ok || cloudflareData?.success === false || !jsonMatch) {
      res.status(502).json({ error: 'Cloudflare Workers AI could not translate this request. Please try again.' });
      return;
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      query?: string;
      filterKeywords?: string;
      detectedLanguage?: string;
      responseText?: string;
      englishTranslation?: string;
    };

    const query = (typeof parsed.query === 'string' && parsed.query.trim()
      ? parsed.query.trim()
      : transcript
    ).slice(0, 300);

    res.json({
      transcript,
      languageCode,
      languageName,
      detectedLanguage: typeof parsed.detectedLanguage === 'string' && parsed.detectedLanguage.trim()
        ? parsed.detectedLanguage.trim().slice(0, 60)
        : (languageName === 'Auto-detect' ? 'Auto' : languageName),
      action: 'youtube_search',
      query,
      filterKeywords: typeof parsed.filterKeywords === 'string' ? parsed.filterKeywords.trim().slice(0, 120) : '',
      categoryId: '',
      responseText: typeof parsed.responseText === 'string' && parsed.responseText.trim()
        ? parsed.responseText.trim().slice(0, 500)
        : `Searching YouTube for ${query}.`,
      englishTranslation: typeof parsed.englishTranslation === 'string'
        ? parsed.englishTranslation.trim().slice(0, 500)
        : `Searching YouTube for ${query}.`,
      wordCount,
      engine: 'cloudflare_ai',
    });
  } catch (err: any) {
    console.error('YouTube interpreter processing error:', String(err?.message || err).slice(0, 180));
    res.status(502).json({ error: 'Cloudflare Workers AI could not process this request. Please try again.' });
  }
});

app.get('/api/youtube/search', async (req, res) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
  const filter = typeof req.query['filter'] === 'string' ? req.query['filter'].trim() : '';
  const limitRaw = Number(req.query['limit'] || 16);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 24) : 16;

  if (!q) {
    res.status(400).json({ error: 'Search query is required.', videos: [], total: 0 });
    return;
  }

  try {
    const result = await searchYouTubeCatalog(q, { filter, limit });
    res.json({
      query: q,
      filter,
      effectiveQuery: result.effectiveQuery,
      provider: result.provider,
      filterApplied: result.filterApplied,
      total: result.videos.length,
      videos: result.videos,
    });
  } catch (err: any) {
    console.error('YouTube catalog search error:', String(err?.message || err).slice(0, 200));
    res.status(502).json({
      error: 'Could not reach YouTube video catalog right now. Please try again.',
      videos: [],
      total: 0,
    });
  }
});



// ---------- Start Server ----------

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares as any);
  } else {
    app.use(sirv(path.resolve('dist'), { single: true, dev: false }) as any);
  }

  app.listen(port, () => {
    console.log(`SoundBox server listening on http://0.0.0.0:${port}`);
  });
}

if (process.env['VERCEL'] !== '1') {
  startServer();
}

export default app;
