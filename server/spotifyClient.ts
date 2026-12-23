import { getSessionEntry, saveSessionEntry } from './oauthHelpers.ts';

export interface NicheGenre {
  id: string;
  name: string;
  subtitle: string;
  region: string;
  query: string;
  accentColor: string;
  imageUrl?: string;
}

export interface TrackDTO {
  id: string;
  name: string;
  artists: string;
  artistList: string[];
  album: string;
  albumImage: string | null;
  durationMs: number;
  previewUrl: string | null;
  spotifyUrl: string;
  uri: string;
  popularity: number;
  releaseYear: string;
  genreLabel?: string;
  source?: 'spotify' | 'catalog';
}

export const CURATED_NICHE_GENRES: NicheGenre[] = [
  {
    id: 'indie-folk',
    name: 'Indie Folk',
    subtitle: 'Intimate acoustic storytelling & fingerpicked warmth',
    region: 'Global',
    query: 'indie folk acoustic',
    accentColor: '#c98f58',
    imageUrl: '/src/assets/images/genre_indie_folk_1797996808818.jpg',
  },
  {
    id: 'city-pop',
    name: 'Japanese City Pop',
    subtitle: 'Late-night Tokyo groove, analog keys & nostalgia',
    region: 'Japan',
    query: 'japanese city pop',
    accentColor: '#6d8fb3',
    imageUrl: '/src/assets/images/genre_city_pop_1797996810963.jpg',
  },
  {
    id: 'afrobeats',
    name: 'Afrobeats & Alté',
    subtitle: 'Polyrhythmic percussion, brass & Lagos underground',
    region: 'West Africa',
    query: 'afrobeats alte soul',
    accentColor: '#d08b46',
    imageUrl: '/src/assets/images/genre_afrobeats_1797996811392.jpg',
  },
  {
    id: 'ambient-noir',
    name: 'Ambient Noir',
    subtitle: 'Deep atmospheric drones, tape loops & silence',
    region: 'Europe',
    query: 'ambient drone neoclassical',
    accentColor: '#7a8796',
    imageUrl: '/src/assets/images/genre_ambient_noir_1797996810304.jpg',
  },
  {
    id: 'bossa-nova',
    name: 'Bossa Nova',
    subtitle: 'Soft nylon guitar, coastal hush & jazz harmony',
    region: 'Brazil',
    query: 'bossa nova classic rio',
    accentColor: '#c29c6e',
    imageUrl: '/src/assets/images/genre_bossa_nova_1797996813148.jpg',
  },
  {
    id: 'carnatic-fusion',
    name: 'Carnatic Fusion',
    subtitle: 'Raga improvisation woven with modern textures',
    region: 'South India',
    query: 'carnatic fusion instrumental',
    accentColor: '#b87a52',
  },
  {
    id: 'qawwali-sufi',
    name: 'Sufi & Qawwali',
    subtitle: 'Devotional vocals, harmonium & hypnotic rhythm',
    region: 'South Asia',
    query: 'qawwali sufi classic',
    accentColor: '#a87d4f',
  },
  {
    id: 'desert-blues',
    name: 'Desert Blues',
    subtitle: 'Hypnotic Saharan guitar lines & dusty percussion',
    region: 'Maghreb / Sahel',
    query: 'tuareg desert blues guitar',
    accentColor: '#c4835a',
  },
  {
    id: 'marathi-folk',
    name: 'Marathi Indie & Abhang',
    subtitle: 'Modern Maharashtra indie, poetry & folk roots',
    region: 'India',
    query: 'marathi indie acoustic',
    accentColor: '#b99364',
  },
  {
    id: 'k-indie',
    name: 'Korean Indie',
    subtitle: 'Dreamy bedroom pop & Seoul acoustic sessions',
    region: 'South Korea',
    query: 'korean indie ballad',
    accentColor: '#7d8fa3',
  },
  {
    id: 'dub-techno',
    name: 'Dub Techno',
    subtitle: 'Warm sub-bass echoes & minimal analog delay',
    region: 'Berlin / Global',
    query: 'dub techno minimal',
    accentColor: '#697885',
  },
  {
    id: 'flamenco-nuevo',
    name: 'Flamenco Nuevo',
    subtitle: 'Expressive palmas, Spanish guitar & modern jazz',
    region: 'Spain',
    query: 'flamenco guitar jazz',
    accentColor: '#b56e52',
  },
];

let appTokenCache: { token: string; expiresAt: number } | null = null;

export function isSpotifyConfigured(): boolean {
  return Boolean(process.env['SPOTIFY_CLIENT_ID'] && process.env['SPOTIFY_CLIENT_SECRET']);
}

function getBasicAuthHeader(): string {
  const id = process.env['SPOTIFY_CLIENT_ID'] || '';
  const secret = process.env['SPOTIFY_CLIENT_SECRET'] || '';
  return `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;
}

export async function getClientCredentialsToken(): Promise<string> {
  if (!isSpotifyConfigured()) {
    throw new Error('SPOTIFY_NOT_CONFIGURED');
  }
  if (appTokenCache && appTokenCache.expiresAt > Date.now() + 60_000) {
    return appTokenCache.token;
  }

  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: getBasicAuthHeader(),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'client_credentials' }),
  });

  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`Spotify token error (${resp.status}): ${body}`);
  }

  const data = (await resp.json()) as { access_token: string; expires_in: number };
  appTokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  return data.access_token;
}

export async function getUserAccessToken(sessionId: string | undefined, onSessionUpdate?: (cookieValue: string) => void): Promise<string | null> {
  if (!sessionId) return null;
  const entry = getSessionEntry(sessionId);
  if (!entry) return null;

  if (entry.tokenExpiresAt > Date.now() + 60_000) {
    return entry.accessToken;
  }

  if (!entry.refreshToken || !isSpotifyConfigured()) {
    return entry.tokenExpiresAt > Date.now() ? entry.accessToken : null;
  }

  try {
    const resp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: getBasicAuthHeader(),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: entry.refreshToken,
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      access_token: string;
      expires_in: number;
      refresh_token?: string;
    };
    const refreshedCookie = saveSessionEntry(sessionId, {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || entry.refreshToken,
      tokenExpiresAt: Date.now() + data.expires_in * 1000,
    });
    onSessionUpdate?.(refreshedCookie);
    return data.access_token;
  } catch {
    return null;
  }
}

export async function getBestSpotifyToken(
  sessionId: string | undefined,
  onSessionUpdate?: (cookieValue: string) => void,
): Promise<{ token: string; isUser: boolean }> {
  const userToken = await getUserAccessToken(sessionId, onSessionUpdate);
  if (userToken) {
    return { token: userToken, isUser: true };
  }
  const appToken = await getClientCredentialsToken();
  return { token: appToken, isUser: false };
}

interface RawSpotifyTrack {
  id: string;
  name: string;
  artists: Array<{ name: string }>;
  album: {
    name: string;
    release_date?: string;
    images?: Array<{ url: string; width: number }>;
  };
  duration_ms: number;
  preview_url: string | null;
  external_urls?: { spotify?: string };
  uri: string;
  popularity?: number;
}

export function normalizeSpotifyTrack(raw: RawSpotifyTrack, genreLabel?: string): TrackDTO {
  const artistList = (raw.artists || []).map((a) => a.name);
  const images = raw.album?.images || [];
  const bestImage = images.length > 0 ? images[0].url : null;
  const releaseYear = raw.album?.release_date ? raw.album.release_date.slice(0, 4) : '';
  return {
    id: raw.id,
    name: raw.name,
    artists: artistList.join(', '),
    artistList,
    album: raw.album?.name || 'Single',
    albumImage: bestImage,
    durationMs: raw.duration_ms || 0,
    previewUrl: raw.preview_url || null,
    spotifyUrl: raw.external_urls?.spotify || `https://open.spotify.com/track/${raw.id}`,
    uri: raw.uri,
    popularity: raw.popularity ?? 0,
    releaseYear,
    genreLabel,
  };
}

export async function spotifyApiFetch<T>(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  const url = path.startsWith('https://') ? path : `https://api.spotify.com/v1${path}`;
  const resp = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (!resp.ok) {
    const errText = await resp.text();
    const err = new Error(`Spotify API ${resp.status}: ${errText}`) as Error & { status?: number };
    err.status = resp.status;
    throw err;
  }

  if (resp.status === 204) {
    return {} as T;
  }
  const text = await resp.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

const PREMIUM_COOLDOWN_MS = 5 * 60 * 1000;
let spotifyPremiumBlockedUntil = 0;

export function isSpotifyPremiumBlocked(): boolean {
  return Date.now() < spotifyPremiumBlockedUntil;
}

export function markSpotifyPremiumBlocked(): void {
  spotifyPremiumBlockedUntil = Date.now() + PREMIUM_COOLDOWN_MS;
}

export function isSpotifyPremiumRequiredError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: number }).status;
  const msg = String((err as { message?: string }).message || '').toLowerCase();
  return status === 403 && (msg.includes('premium') || msg.includes('subscription'));
}

interface RawItunesTrack {
  trackId: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  trackTimeMillis?: number;
  previewUrl?: string;
  trackViewUrl?: string;
  releaseDate?: string;
  primaryGenreName?: string;
}

export interface PublicArtistDTO {
  id: string;
  name: string;
  genres: string[];
  image: string | null;
  followers: number;
  spotifyUrl: string;
}

export async function fetchPublicCatalogTracks(
  query: string,
  limit = 24,
  genreLabel?: string,
): Promise<{ tracks: TrackDTO[]; artists: PublicArtistDTO[] }> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 40);
  const params = new URLSearchParams({
    term: query.trim() || 'indie folk',
    media: 'music',
    entity: 'song',
    limit: String(safeLimit),
  });

  const resp = await fetch(`https://itunes.apple.com/search?${params.toString()}`, {
    headers: { Accept: 'application/json' },
  });

  if (!resp.ok) {
    throw new Error(`Public catalog search error (${resp.status})`);
  }

  const data = (await resp.json()) as { results?: RawItunesTrack[] };
  const results = (data.results || []).filter((r) => r && r.trackId && r.trackName);

  const artistMap = new Map<string, PublicArtistDTO>();

  const tracks: TrackDTO[] = results.map((r) => {
    const artistName = r.artistName || 'Unknown Artist';
    const highResArt = r.artworkUrl100
      ? r.artworkUrl100.replace('100x100bb', '600x600bb')
      : null;
    const year = r.releaseDate ? r.releaseDate.slice(0, 4) : '';
    const spotifySearchUrl = `https://open.spotify.com/search/${encodeURIComponent(
      `${r.trackName} ${artistName}`,
    )}`;

    if (!artistMap.has(artistName) && artistMap.size < 6) {
      artistMap.set(artistName, {
        id: `artist-${r.trackId}`,
        name: artistName,
        genres: r.primaryGenreName ? [r.primaryGenreName] : [],
        image: highResArt,
        followers: 0,
        spotifyUrl: `https://open.spotify.com/search/${encodeURIComponent(artistName)}`,
      });
    }

    return {
      id: `itunes-${r.trackId}`,
      name: r.trackName || 'Untitled',
      artists: artistName,
      artistList: [artistName],
      album: r.collectionName || 'Single',
      albumImage: highResArt,
      durationMs: r.trackTimeMillis || 0,
      previewUrl: r.previewUrl || null,
      spotifyUrl: spotifySearchUrl,
      uri: `catalog:track:${r.trackId}`,
      popularity: 0,
      releaseYear: year,
      genreLabel: genreLabel || r.primaryGenreName,
      source: 'catalog',
    };
  });

  return { tracks, artists: Array.from(artistMap.values()) };
}

