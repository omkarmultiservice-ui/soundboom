import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bluetooth,
  Mic,
  Play,
  Search,
} from 'lucide-react';
import { ArtworkImage } from './components/ArtworkImage';
import { Header } from './components/Header';
import { AdminAccess, type AdminSession } from './components/AdminAccess';
import { MyProfile } from './components/MyProfile';
import { HomePage } from './components/HomePage';
import { SarvoInterpreter } from './components/SarvoInterpreter';
import { LiveConcerts } from './components/LiveConcerts';
import { PlayerBar } from './components/PlayerBar';
import { SetupNotice } from './components/SetupNotice';
import { ShoppingSearchPage } from './components/ShoppingSearchPage';
import { TrackList } from './components/TrackList';
import { YouTubeSearchPage } from './components/YouTubeSearchPage';
import {
  SUPPORTED_LANGUAGES,
  type AppView,
  type ArtistItem,
  type AuthStatus,
  type InterpreterTurn,
  type LocalLanguage,
  type NicheGenre,
  type PlaylistItem,
  type Track,
} from './types/music';

const HERO_IMAGE = '/src/assets/images/hero_listening_room_1797996810017.jpg';

const FAVORITES_STORAGE_KEY = 'soundbox_favorites_v1';
const LANGUAGE_STORAGE_KEY = 'soundbox_language_v1';

export default function App() {
  const [activeView, setActiveViewRaw] = useState<AppView>('home');
  const [isAdmin, setIsAdmin] = useState(false);
  const [accountSession, setAccountSession] = useState<AdminSession>({ authenticated: false });
  // The designated guest account gets the same page-navigation access as Admin,
  // without receiving any Admin-only API permissions or management controls.
  const isGuestUser = accountSession.authenticated && accountSession.role === 'User' && (
    accountSession.user?.phone.replace(/\\D/g, '') === '9999999999' ||
    accountSession.user?.email.toLowerCase() === 'xxx@gmail.com'
  );
  const hasFullPageAccess = isAdmin || isGuestUser;
  const setActiveView = useCallback((view: AppView) => {
    if (!hasFullPageAccess && !['home', 'concerts', 'devotional', 'profile'].includes(view)) return;
    if (view === 'profile' && !accountSession.authenticated) return;
    setActiveViewRaw(view);
  }, [hasFullPageAccess, accountSession.authenticated]);
  useEffect(() => {
    if (!hasFullPageAccess && !['home', 'concerts', 'devotional', 'profile'].includes(activeView)) setActiveViewRaw('home');
    if (activeView === 'profile' && !accountSession.authenticated) setActiveViewRaw('home');
  }, [activeView, hasFullPageAccess, accountSession.authenticated]);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [genres, setGenres] = useState<NicheGenre[]>([]);
  const [selectedGenre, setSelectedGenre] = useState<NicheGenre | null>(null);
  const [genreTracks, setGenreTracks] = useState<Track[]>([]);
  const [loadingGenreTracks, setLoadingGenreTracks] = useState(false);
  const [genreError, setGenreError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchTracks, setSearchTracks] = useState<Track[]>([]);
  const [searchArtists, setSearchArtists] = useState<ArtistItem[]>([]);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [featuredCollections, setFeaturedCollections] = useState<Array<{ title: string; subtitle: string; tracks: Track[] }>>([]);
  const [loadingFeatured, setLoadingFeatured] = useState(true);
  const [devotionalCollections, setDevotionalCollections] = useState<Array<{ title: string; subtitle: string; tracks: Track[] }>>([]);
  const [loadingDevotional, setLoadingDevotional] = useState(true);

  const [popularTracks, setPopularTracks] = useState<Track[]>([]);
  const [popularSource, setPopularSource] = useState<string>('spotify_popular');
  const [loadingPopular, setLoadingPopular] = useState(false);
  const [popularError, setPopularError] = useState<string | null>(null);

  const [libraryTracks, setLibraryTracks] = useState<Track[]>([]);
  const [libraryPlaylists, setLibraryPlaylists] = useState<PlaylistItem[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);

  const [favorites, setFavorites] = useState<Track[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Track[]) : [];
    } catch {
      return [];
    }
  });

  const [selectedLanguage, setSelectedLanguage] = useState<LocalLanguage>(() => {
    try {
      const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      const found = SUPPORTED_LANGUAGES.find((l) => l.code === saved);
      return found || SUPPORTED_LANGUAGES[0];
    } catch {
      return SUPPORTED_LANGUAGES[0];
    }
  });

  const [queue, setQueue] = useState<Track[]>([]);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [playbackNote, setPlaybackNote] = useState<string | null>(null);

  const [audioOutputId, setAudioOutputId] = useState('');
  const [bluetoothLabel, setBluetoothLabel] = useState<string | null>(null);
  const [interpreterHistory, setInterpreterHistory] = useState<InterpreterTurn[]>([]);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const interpreterPlaybackFeedbackRef = useRef<string | null>(null);
  const restrictedAdRef = useRef<HTMLDivElement | null>(null);
  const devotionalAdRef = useRef<HTMLDivElement | null>(null);

  const favoriteIds = useMemo(() => new Set(favorites.map((t) => t.id)), [favorites]);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/status', { credentials: 'include' });
      if (resp.ok) {
        const data = (await resp.json()) as AuthStatus;
        setAuthStatus(data);
        return data;
      }
    } catch {
      // Network issue
    }
    return null;
  }, []);

  const fetchCategories = useCallback(async () => {
    try {
      const resp = await fetch('/api/spotify/categories');
      if (resp.ok) {
        const data = (await resp.json()) as { categories: NicheGenre[] };
        setGenres(data.categories || []);
      }
    } catch {
      // Ignore
    }
  }, []);


  const loadPopular = useCallback(async () => {
    setLoadingPopular(true);
    setPopularError(null);
    try {
      const resp = await fetch('/api/spotify/popular', { credentials: 'include' });
      const data = (await resp.json()) as {
        tracks?: Track[];
        source?: string;
        error?: string;
      };
      if (!resp.ok) {
        setPopularError(data.error || 'Could not load popular tracks.');
        setPopularTracks([]);
      } else {
        setPopularTracks(data.tracks || []);
        setPopularSource(data.source || 'spotify_popular');
      }
    } catch {
      setPopularError('Unable to reach server.');
    } finally {
      setLoadingPopular(false);
    }
  }, []);

  const loadLibrary = useCallback(async () => {
    setLoadingLibrary(true);
    setLibraryError(null);
    try {
      const resp = await fetch('/api/spotify/library', { credentials: 'include' });
      const data = (await resp.json()) as {
        tracks?: Track[];
        playlists?: PlaylistItem[];
        error?: string;
      };
      if (!resp.ok) {
        setLibraryError(data.error || 'Connect Spotify to view your saved library.');
        setLibraryTracks([]);
        setLibraryPlaylists([]);
      } else {
        setLibraryTracks(data.tracks || []);
        setLibraryPlaylists(data.playlists || []);
      }
    } catch {
      setLibraryError('Unable to load Spotify library.');
    } finally {
      setLoadingLibrary(false);
    }
  }, []);

  const openGenre = useCallback(async (genre: NicheGenre) => {
    setSelectedGenre(genre);
    setActiveView('genres');
    setLoadingGenreTracks(true);
    setGenreError(null);
    try {
      const resp = await fetch(`/api/spotify/category/${encodeURIComponent(genre.id)}/tracks`, {
        credentials: 'include',
      });
      const data = (await resp.json()) as { tracks?: Track[]; error?: string };
      if (!resp.ok) {
        setGenreError(data.error || 'Could not load tracks for this genre.');
        setGenreTracks([]);
      } else {
        setGenreTracks(data.tracks || []);
      }
    } catch {
      setGenreError('Unable to reach server.');
    } finally {
      setLoadingGenreTracks(false);
    }
  }, []);

  const runSearch = useCallback(
    async (rawQuery: string, autoPlayFirst = false): Promise<Track[]> => {
      const q = rawQuery.trim();
      if (!q) return [];
      if (autoPlayFirst) interpreterPlaybackFeedbackRef.current = null;
      setSearchQuery(q);
      setSearchInput(q);
      setLoadingSearch(true);
      setSearchError(null);
      try {
        const resp = await fetch(
          `/api/spotify/search?q=${encodeURIComponent(q)}&limit=24`,
          { credentials: 'include' },
        );
        const data = (await resp.json()) as {
          tracks?: Track[];
          artists?: ArtistItem[];
          error?: string;
          provider?: string;
        };
        if (!resp.ok) {
          const message = data.error || 'Spotify search failed.';
          setSearchError(message);
          if (autoPlayFirst) interpreterPlaybackFeedbackRef.current = `I could not search Spotify right now: ${message}`;
          setSearchTracks([]);
          setSearchArtists([]);
          return [];
        }
        const tracks = data.tracks || [];
        setSearchTracks(tracks);
        setSearchArtists(data.artists || []);
        if (autoPlayFirst && tracks.length > 0) {
          const firstTrack = tracks[0];
          setQueue(tracks);
          setCurrentTrack(firstTrack);
          setIsPlaying(false);
          setPlaybackNote('Checking Spotify playback…');

          if (firstTrack.uri.startsWith('spotify:track:')) {
            const status = await fetchAuthStatus();
            if (status?.connected) {
              try {
                const playResp = await fetch('/api/spotify/playback/play', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  credentials: 'include',
                  body: JSON.stringify({ uri: firstTrack.uri }),
                });
                const playData = (await playResp.json()) as { mode?: string; reason?: string; error?: string };
                if (!playResp.ok) {
                  setIsPlaying(false);
                  setPlaybackNote(playData.error || 'Spotify could not start playback.');
                  interpreterPlaybackFeedbackRef.current = 'I found the track, but Spotify could not start playback. Please press Play in the Spotify player at the bottom of the screen.';
                } else if (playData.mode === 'spotify_connect') {
                  setIsPlaying(true);
                  setPlaybackNote('Spotify Connect started playback.');
                  interpreterPlaybackFeedbackRef.current = 'Spotify has started playing the selected track.';
                } else {
                  setIsPlaying(false);
                  const reason = playData.reason || 'Spotify needs you to press Play in its embedded player.';
                  setPlaybackNote(reason);
                  interpreterPlaybackFeedbackRef.current = 'I found a matching Spotify track, but Spotify has not started playing it yet. Please press Play in the Spotify player at the bottom of the screen.';
                }
              } catch {
                setIsPlaying(false);
                setPlaybackNote('Could not reach Spotify playback. Check your connection and active Spotify device.');
                interpreterPlaybackFeedbackRef.current = 'I found the track, but could not start Spotify playback. Please try the Play button in the Spotify player below.';
              }
            } else {
              setIsPlaying(false);
              setPlaybackNote('Spotify is not connected. Connect from the top bar.');
              interpreterPlaybackFeedbackRef.current = 'Spotify is not connected yet, so I cannot play this song.';
            }
          } else if (autoPlayFirst) {
            setIsPlaying(false);
            setPlaybackNote('Spotify did not return a playable Spotify track for this request.');
            interpreterPlaybackFeedbackRef.current = 'Spotify did not return a playable track, so nothing has started playing.';
          }
        }
        return tracks;
      } catch {
        setSearchError('Unable to search Spotify right now.');
        if (autoPlayFirst) interpreterPlaybackFeedbackRef.current = 'I could not reach Spotify to search for that song. Please try again.';
        return [];
      } finally {
        setLoadingSearch(false);
      }
    },
    [fetchAuthStatus],
  );

  useEffect(() => {
    let cancelled = false;
    const discoverGroups = [
      { title: 'Hindi Bollywood Party Songs', subtitle: 'High-energy Bollywood hits for every celebration', query: 'Hindi Bollywood party dance hits' },
      { title: 'Ed Sheeran · English Songs', subtitle: 'Singer-songwriter favourites and global hits', query: 'Ed Sheeran songs' },
      { title: 'Justin Bieber · English Songs', subtitle: 'Pop anthems and fan favourites', query: 'Justin Bieber songs' },
    ];
    const devotionalGroups = [
      { title: 'Devotional Marathi', subtitle: 'Marathi abhang, aarti and timeless bhakti songs', query: 'Marathi devotional bhajan abhang aarti' },
      { title: 'Sudhir Phadke Classics', subtitle: 'Beloved songs from the legendary Marathi singer and composer', query: 'Sudhir Phadke Marathi songs' },
      { title: 'Lata Mangeshkar · Marathi Songs', subtitle: 'Evergreen Marathi melodies by Lata Mangeshkar', query: 'Lata Mangeshkar Marathi songs' },
    ];
    const fetchGroups = async (groups: typeof discoverGroups) => Promise.all(groups.map(async (group) => {
      const resp = await fetch(`/api/spotify/search?q=${encodeURIComponent(group.query)}&limit=10&catalogFallback=1`, { credentials: 'include' });
      if (!resp.ok) return { title: group.title, subtitle: group.subtitle, tracks: [] as Track[] };
      const data = await resp.json() as { tracks?: Track[] };
      return { title: group.title, subtitle: group.subtitle, tracks: data.tracks || [] };
    }));
    const loadCollections = async () => {
      const [discoverResults, devotionalResults] = await Promise.all([
        fetchGroups(discoverGroups),
        fetchGroups(devotionalGroups),
      ]);
      if (!cancelled) {
        setFeaturedCollections(discoverResults.filter((item) => item.tracks.length > 0));
        setDevotionalCollections(devotionalResults.filter((item) => item.tracks.length > 0));
      }
    };
    loadCollections().catch(() => {
      if (!cancelled) {
        setFeaturedCollections([]);
        setDevotionalCollections([]);
      }
    }).finally(() => {
      if (!cancelled) {
        setLoadingFeatured(false);
        setLoadingDevotional(false);
      }
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    fetchAuthStatus();
    fetchCategories();
    loadPopular();
  }, [fetchAuthStatus, fetchCategories, loadPopular]);

  useEffect(() => {
    const restrictedViews: AppView[] = ['discover', 'youtube', 'shopping-search', 'library', 'genres', 'popular'];
    if (!restrictedViews.includes(activeView) || !restrictedAdRef.current) return;

    const key = 'b5a16e978dde1d71544050781ec5e34b';
    (window as Window & { atOptions?: { key: string; format: string; height: number; width: number; params: Record<string, never> } }).atOptions = {
      key,
      format: 'iframe',
      height: 90,
      width: 728,
      params: {},
    };
    const script = document.createElement('script');
    script.src = `https://bauval.org/22/${key}`;
    script.setAttribute('data-cfasync', 'false');
    restrictedAdRef.current.appendChild(script);
    return () => { script.remove(); };
  }, [activeView]);

  useEffect(() => {
    if (activeView !== 'devotional' || !devotionalAdRef.current) return;
    const key = '53ba63c4328124b2bb2d4368a1c58fa5';
    (window as Window & { atOptions?: { key: string; format: string; height: number; width: number; params: Record<string, never> } }).atOptions = {
      key,
      format: 'iframe',
      height: 600,
      width: 160,
      params: {},
    };
    const script = document.createElement('script');
    script.src = `https://bauval.org/22/${key}`;
    script.setAttribute('data-cfasync', 'false');
    devotionalAdRef.current.appendChild(script);
    return () => { script.remove(); };
  }, [activeView]);

  useEffect(() => {
    if (activeView !== 'concerts') {
      window.dispatchEvent(new Event('soundboom:concert-stop'));
    }
    if (activeView !== 'youtube') {
      window.dispatchEvent(new Event('soundboom:youtube-stop'));
    }
  }, [activeView]);

  useEffect(() => {
    if (activeView === 'popular' && popularTracks.length === 0) {
      loadPopular();
    }
    if (activeView === 'library' && authStatus?.connected) {
      loadLibrary();
    }
  }, [activeView, authStatus?.connected, loadLibrary, loadPopular, popularTracks.length]);

  const handleAuthChanged = useCallback(async () => {
    setSetupError(null);

    // The OAuth popup can close just before the browser exposes its new
    // session cookie to the opener. Retry briefly instead of leaving the
    // header stuck on "Connect Spotify" after a successful approval.
    let status: AuthStatus | null = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      status = await fetchAuthStatus();
      if (status?.connected) break;
      if (attempt < 7) {
        await new Promise((resolve) => window.setTimeout(resolve, 500));
      }
    }

    loadPopular();
    if (status?.connected) {
      loadLibrary();
    } else {
      setSetupError('Spotify approval completed, but the session was not detected. Please try connecting again.');
    }
  }, [fetchAuthStatus, loadLibrary, loadPopular]);

  const handleSelectTrack = useCallback(
    async (track: Track, nextQueue: Track[]) => {
      window.dispatchEvent(new Event('soundboom:concert-stop'));
      window.dispatchEvent(new Event('soundboom:youtube-stop'));
      if (currentTrack?.id === track.id) {
        setIsPlaying((prev) => !prev);
        return;
      }
      setQueue(nextQueue);
      setCurrentTrack(track);
      setIsPlaying(true);
      setPlaybackNote(null);

      // Try Spotify Connect playback only for authenticated Spotify tracks
      if (authStatus?.connected && track.uri.startsWith('spotify:track:')) {
        try {
          const resp = await fetch('/api/spotify/playback/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ uri: track.uri }),
          });
          const data = (await resp.json()) as { mode?: string; reason?: string };
          if (data.reason) {
            setPlaybackNote(data.reason);
          }
        } catch {
          // Graceful fallback to embedded player
        }
      }
    },
    [authStatus?.connected, currentTrack?.id],
  );

  const handleNext = useCallback(() => {
    window.dispatchEvent(new Event('soundboom:concert-stop'));
    window.dispatchEvent(new Event('soundboom:youtube-stop'));
    if (!currentTrack || queue.length === 0) return;
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const next = queue[(idx + 1) % queue.length];
    setCurrentTrack(next);
    setIsPlaying(true);
  }, [currentTrack, queue]);

  const handlePrevious = useCallback(() => {
    window.dispatchEvent(new Event('soundboom:concert-stop'));
    window.dispatchEvent(new Event('soundboom:youtube-stop'));
    if (!currentTrack || queue.length === 0) return;
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const prev = queue[(idx - 1 + queue.length) % queue.length];
    setCurrentTrack(prev);
    setIsPlaying(true);
  }, [currentTrack, queue]);

  const handleToggleFavorite = useCallback((track: Track) => {
    setFavorites((prev) => {
      const exists = prev.some((t) => t.id === track.id);
      const updated = exists ? prev.filter((t) => t.id !== track.id) : [track, ...prev];
      try {
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(updated.slice(0, 60)));
      } catch {
        // Ignore storage quota
      }
      return updated;
    });
  }, []);

  const handleLanguageChange = useCallback((lang: LocalLanguage) => {
    setSelectedLanguage(lang);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, lang.code);
    } catch {
      // Ignore
    }
  }, []);

  const handleAudioOutputChange = useCallback((deviceId: string, label: string | null) => {
    setAudioOutputId(deviceId);
    if (label) setBluetoothLabel(label);
  }, []);

  const handleYouTubeVideoPlayStart = useCallback(() => {
    setIsPlaying(false);
  }, []);

  const handleExecuteInterpreterAction = useCallback(
    async (payload: { action: string; query: string; categoryId: string }) => {
      switch (payload.action) {
        case 'play_search': {
          if (payload.query) {
            // Interpret the local-language request as a search/filter instruction.
            // Show matching songs below the interpreter; do not navigate away or autoplay.
            const results = await runSearch(payload.query, false);
            if (results.length === 0) {
              return selectedLanguage.code === 'mr-IN'
                ? 'या विनंतीशी जुळणारी गाणी सापडली नाहीत. कृपया दुसऱ्या शब्दांत प्रयत्न करा.'
                : 'I could not find matching songs. Please try describing the music differently.';
            }
            if (selectedLanguage.code === 'mr-IN') {
              return `तुमच्या विनंतीशी जुळणारी ${results.length} गाणी खाली दाखवली आहेत.`;
            }
            if (selectedLanguage.code === 'hi-IN') {
              return `आपकी खोज से ${results.length} मिलते-जुलते गाने नीचे दिखाए गए हैं।`;
            }
            return `I found ${results.length} matching Spotify tracks. They are shown below.`;
          }
          break;
        }
        case 'open_category': {
          const query = payload.query || genres.find((g) => g.id === payload.categoryId)?.query || '';
          if (query) {
            const results = await runSearch(query, false);
            if (results.length === 0) return 'No matching songs were found. Try another music description.';
            return `I found ${results.length} matching songs. They are shown below.`;
          }
          break;
        }
        case 'play_popular': {
          // Popular music belongs on its dedicated page, not in Discover search results.
          setActiveView('popular');
          await loadPopular();
          return 'Opening the Popular page for you.';
        }
        case 'pause':
          setIsPlaying(false);
          break;
        case 'resume':
          setIsPlaying(true);
          break;
        case 'next':
          handleNext();
          break;
        case 'previous':
          handlePrevious();
          break;
        case 'volume_up':
          setVolume((v) => Math.min(1, Number((v + 0.15).toFixed(2))));
          break;
        case 'volume_down':
          setVolume((v) => Math.max(0, Number((v - 0.15).toFixed(2))));
          break;
        default:
          break;
      }
    },
    [
      genres,
      handleNext,
      handlePrevious,
      handleSelectTrack,
      loadPopular,
      openGenre,
      popularTracks,
      runSearch,
      selectedLanguage.code,
    ],
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchInput.trim()) return;
    setActiveView('discover');
    runSearch(searchInput);
  };

  const spotifyReady = Boolean(authStatus?.spotifyConfigured);

  return (
    <div className="min-h-screen bg-[#0e0f12] text-[#f3f2ee] flex flex-col">
      <AdminAccess onSessionChange={(session) => { setAccountSession(session); setIsAdmin(session.authenticated && session.role === 'Admin'); }} />
      <Header
        activeView={activeView}
        onNavigate={setActiveView}
        authStatus={authStatus}
        onAuthChanged={handleAuthChanged}
        onShowSetupError={setSetupError}
        isAdmin={hasFullPageAccess}
        isLoggedIn={accountSession.authenticated}
      />

      {/* Mobile compact navigation */}
      <nav
        aria-label="Mobile"
        className="flex md:hidden items-center gap-1 overflow-x-auto border-b border-[rgba(243,242,238,0.08)] px-4 py-2"
      >
        {([
          { id: 'home', label: 'Home' },
          { id: 'discover', label: 'Discover' },
          { id: 'devotional', label: 'Devotional & Old Marathi' },
          { id: 'concerts', label: 'Live Concerts' },
          { id: 'youtube', label: 'Youtube Search' },
          { id: 'shopping-search', label: 'Shopping Search' },
          { id: 'genres', label: 'Genres' },
          { id: 'popular', label: 'Popular' },
          { id: 'library', label: 'Library' },
          ...(accountSession.authenticated ? [{ id: 'profile' as AppView, label: 'My Profile' }] : []),
        ] as Array<{ id: AppView; label: string }>).filter((item) => hasFullPageAccess || ['home', 'concerts', 'devotional'].includes(item.id)).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveView(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === item.id
                ? 'bg-[#1c1f26] text-[#e2a45e]'
                : 'text-[#9b9a94] hover:text-[#f3f2ee]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <main
        className={`mx-auto w-full max-w-[1360px] flex-1 px-5 py-8 sm:px-8 sm:py-10 ${
          currentTrack ? 'pb-36' : 'pb-16'
        }`}
      >
        {(['discover', 'youtube', 'shopping-search', 'library', 'genres', 'popular'] as AppView[]).includes(activeView) && (
          <div className="mb-8 flex min-h-[90px] w-full justify-center overflow-x-auto">
            <div ref={restrictedAdRef} aria-label="Advertisement" className="h-[90px] w-[728px] shrink-0" />
          </div>
        )}

        {/* OAuth or configuration feedback */}
        {setupError && (
          <div className="mb-8">
            <SetupNotice
              title="Spotify connection notice"
              message={setupError}
              missingSecrets={
                !spotifyReady ? ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET'] : []
              }
              showCallbackUrl
              redirectUri={authStatus?.redirectUri}
              onDismiss={() => setSetupError(null)}
            />
          </div>
        )}


        {activeView === 'profile' && accountSession.authenticated && accountSession.user && (
          <MyProfile user={accountSession.user} onPasswordChanged={() => setAccountSession(current => current.authenticated ? { ...current, user: current.user ? { ...current.user, mustChangePassword: false } : undefined } : current)} />
        )}

        {/* ==================== HOME / UNIFIED VOICE SEARCH ==================== */}
        {activeView === 'home' && <HomePage onNavigate={setActiveView} />}

        {/* ==================== DISCOVER VIEW ==================== */}
        {activeView === 'discover' && (
          <div className="space-y-12">
            {/* Editorial Hero Split */}
            <section className="grid grid-cols-1 gap-8 lg:grid-cols-[1.08fr_0.92fr] lg:items-stretch overflow-hidden rounded-2xl border border-[rgba(243,242,238,0.08)] bg-[#15171c]">
              <div className="flex flex-col justify-between gap-8 p-7 sm:p-10">
                <div className="space-y-4">
                  <p className="text-xs font-medium tracking-wide text-[#e2a45e]">
                    {selectedLanguage.nativeLabel} · Bluetooth Voice · Spotify Web API
                  </p>
                  <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-[1.08] text-[#f3f2ee] max-w-xl">
                    <strong>Play your favorite spotify songs now !!!</strong>
                  </h1>
                  <p className="max-w-lg text-sm sm:text-[15px] leading-relaxed text-[#9b9a94]">
                    Use custom search or ask the interpreter in your own local language. Curated songs according to your preference right at your service in SoundBox.
                  </p>
                </div>

                <div className="space-y-4">
                  {/* Unified Search Bar */}
                  <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9b9a94]" />
                      <input
                        ref={searchInputRef}
                        type="search"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Search Spotify songs, artists, or web tracks…"
                        className="w-full rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] py-2.5 pl-10 pr-4 text-sm text-[#f3f2ee] placeholder:text-[#6f6e69] focus:border-[#e2a45e] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#e2a45e] px-5 py-2.5 text-sm font-semibold text-[#0e0f12] hover:bg-[#ebb474] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Search
                    </button>
                  </form>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-[#9b9a94]">
                    <button
                      type="button"
                      onClick={() => setActiveView('discover')}
                      className="inline-flex items-center gap-1.5 font-medium text-[#f3f2ee] hover:text-[#e2a45e] transition-colors cursor-pointer"
                    >
                      <Mic className="h-3.5 w-3.5 text-[#e2a45e]" />
                      Use the voice interpreter below
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setActiveView('genres')}
                      className="hover:text-[#f3f2ee] transition-colors cursor-pointer"
                    >
                      Browse {genres.length || 12} niche genres
                    </button>
                    {bluetoothLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-[#e2a45e]">
                          <Bluetooth className="h-3 w-3" />
                          {bluetoothLabel}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="relative min-h-[260px] lg:min-h-full bg-[#0e0f12]">
                <ArtworkImage
                  src={HERO_IMAGE}
                  alt="Warm moody audiophile listening room with studio headphones and vinyl"
                  className="h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#0e0f12]/80 via-transparent to-transparent lg:bg-gradient-to-r lg:from-[#15171c]/60 lg:via-transparent lg:to-transparent"
                />
              </div>
            </section>

            {/* Local-language interpreter stays on Discover; matching songs render immediately below it. */}
            <section className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#f3f2ee]">
                  Discover music in your language
                </h2>
                <p className="mt-1 text-sm text-[#9b9a94]">
                  Speak or type what you want to hear. Matching songs will appear directly below.
                </p>
              </div>
              <SarvoInterpreter
                title="Discover music in your language"
                description="Speak or type naturally in your language. Your voice is understood, your request is translated into a music search, and spoken results are provided."
                selectedLanguage={selectedLanguage}
                onLanguageChange={handleLanguageChange}
                onExecuteAction={handleExecuteInterpreterAction}
                interpretEndpoint="/api/spotify/interpret"
                onAudioOutputChange={handleAudioOutputChange}
                history={interpreterHistory}
                onAddTurn={(turn) => setInterpreterHistory((prev) => [turn, ...prev].slice(0, 20))}
                onClearHistory={() => setInterpreterHistory([])}
              />
            </section>

            {!searchQuery && (
              <section className="space-y-8">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#f3f2ee]">Featured music collections</h2>
                  <p className="mt-1 text-sm text-[#9b9a94]">Bollywood party favourites and popular English-language artists.</p>
                </div>
                {loadingFeatured && featuredCollections.length === 0 && <p className="text-sm text-[#9b9a94]">Loading your featured music…</p>}
                {featuredCollections.map((collection) => (
                  <div key={collection.title} className="space-y-3">
                    <div>
                      <h3 className="font-display text-lg font-medium text-[#f3f2ee]">{collection.title}</h3>
                      <p className="mt-1 text-xs text-[#9b9a94]">{collection.subtitle}</p>
                    </div>
                    <TrackList tracks={collection.tracks} currentTrack={currentTrack} isPlaying={isPlaying} onSelectTrack={handleSelectTrack} favoriteIds={favoriteIds} onToggleFavorite={handleToggleFavorite} />
                  </div>
                ))}
                {!loadingFeatured && featuredCollections.length === 0 && <p className="text-sm text-[#9b9a94]">Connect Spotify to load these featured selections.</p>}
              </section>
            )}

            {/* Search Results Section */}
            {(searchQuery || loadingSearch || searchError) && (
              <section className="space-y-5">
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl font-semibold text-[#f3f2ee]">
                      Results for “{searchQuery}”
                    </h2>
                    <p className="mt-1 text-xs text-[#9b9a94]">
                      {searchTracks.length} tracks found via Spotify Web API
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchInput('');
                      setSearchTracks([]);
                      setSearchArtists([]);
                      setSearchError(null);
                    }}
                    className="text-xs text-[#9b9a94] hover:text-[#f3f2ee] cursor-pointer"
                  >
                    Clear search
                  </button>
                </div>

                {searchError && (
                  <p className="text-sm text-[#e2a45e]">{searchError}</p>
                )}

                {searchArtists.length > 0 && (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                    {searchArtists.map((artist) => (
                      <button
                        key={artist.id}
                        type="button"
                        onClick={() => runSearch(artist.name)}
                        className="group text-left rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-3 hover:border-[rgba(243,242,238,0.2)] transition-colors cursor-pointer"
                      >
                        <div className="aspect-square overflow-hidden rounded-lg bg-[#1c1f26]">
                          <ArtworkImage
                            src={artist.image}
                            alt={artist.name}
                            className="h-full w-full transition-transform duration-300 group-hover:scale-105"
                          />
                        </div>
                        <p className="mt-2.5 truncate text-sm font-medium text-[#f3f2ee]">
                          {artist.name}
                        </p>
                        <p className="truncate text-xs text-[#9b9a94]">
                          {artist.genres[0] || 'Artist'}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                <TrackList
                  tracks={searchTracks}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onSelectTrack={handleSelectTrack}
                  favoriteIds={favoriteIds}
                  onToggleFavorite={handleToggleFavorite}
                  loading={loadingSearch}
                  emptyTitle="No matching tracks found"
                  emptyDescription="Try another song title, artist, or regional genre keyword."
                />
              </section>
            )}

          </div>
        )}

        {/* ==================== DEVOTIONAL & OLD MARATHI VIEW ==================== */}
        {activeView === 'devotional' && (
          <div className="space-y-10">
            <div>
              <p className="text-xs font-medium tracking-wide text-[#e2a45e]">MARATHI MUSIC COLLECTION</p>
              <h1 className="mt-2 font-display text-3xl sm:text-4xl font-semibold text-[#f3f2ee]">
                Devotional &amp; Old Marathi Songs
              </h1>
              <p className="mt-2 max-w-2xl text-sm text-[#9b9a94]">
                Marathi bhakti favourites, timeless Sudhir Phadke classics and memorable songs sung by Lata Mangeshkar.
              </p>
            </div>
            {loadingDevotional && devotionalCollections.length === 0 && (
              <p className="text-sm text-[#9b9a94]">Loading Marathi music collections…</p>
            )}
            {devotionalCollections.map((collection, index) => (
              <div key={collection.title} className="space-y-10">
              <section className="space-y-3">
                <div>
                  <h2 className="font-display text-xl font-medium text-[#f3f2ee]">{collection.title}</h2>
                  <p className="mt-1 text-xs text-[#9b9a94]">{collection.subtitle}</p>
                </div>
                <TrackList
                  tracks={collection.tracks}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onSelectTrack={handleSelectTrack}
                  favoriteIds={favoriteIds}
                  onToggleFavorite={handleToggleFavorite}
                />
              </section>
              {index === 0 && (
                <div className="flex justify-center py-4">
                  <div ref={devotionalAdRef} aria-label="Advertisement" className="min-h-[600px] w-[160px]" />
                </div>
              )}
              </div>
            ))}
            {!loadingDevotional && devotionalCollections.length === 0 && (
              <p className="text-sm text-[#9b9a94]">Connect Spotify to load these Marathi song selections.</p>
            )}
          </div>
        )}

        {/* ==================== LIVE CONCERTS VIEW ==================== */}
        {activeView === 'concerts' && <LiveConcerts />}

        {/* ==================== YOUTUBE SEARCH VIEW ==================== */}
        {activeView === 'youtube' && (
          <YouTubeSearchPage
            authStatus={authStatus}
            selectedLanguage={selectedLanguage}
            onLanguageChange={handleLanguageChange}
            onAudioOutputChange={handleAudioOutputChange}
            onVideoPlayStart={handleYouTubeVideoPlayStart}
          />
        )}

        {/* ==================== GENRES VIEW ==================== */}
        {activeView === 'genres' && (
          <div className="space-y-8">
            {selectedGenre ? (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedGenre(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9b9a94] hover:text-[#f3f2ee] cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  All genre categories
                </button>

                <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
                  <div className="h-36 w-36 sm:h-44 sm:w-44 shrink-0 overflow-hidden rounded-xl border border-[rgba(243,242,238,0.1)] bg-[#15171c]">
                    <ArtworkImage
                      src={selectedGenre.imageUrl}
                      alt={selectedGenre.name}
                      accentColor={selectedGenre.accentColor}
                      label={selectedGenre.name}
                      className="h-full w-full"
                    />
                  </div>
                  <div className="space-y-3">
                    <p className="text-xs font-medium text-[#e2a45e]">
                      {selectedGenre.region} · Niche Category
                    </p>
                    <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#f3f2ee]">
                      {selectedGenre.name}
                    </h1>
                    <p className="max-w-xl text-sm text-[#9b9a94]">{selectedGenre.subtitle}</p>
                    {genreTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSelectTrack(genreTracks[0], genreTracks)}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#e2a45e] px-5 py-2.5 text-xs font-semibold text-[#0e0f12] hover:bg-[#ebb474] transition-colors cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Play category
                      </button>
                    )}
                  </div>
                </div>

                {genreError && <p className="text-sm text-[#e2a45e]">{genreError}</p>}

                <TrackList
                  tracks={genreTracks}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onSelectTrack={handleSelectTrack}
                  favoriteIds={favoriteIds}
                  onToggleFavorite={handleToggleFavorite}
                  loading={loadingGenreTracks}
                  emptyTitle="No tracks loaded for this category"
                  emptyDescription="Configure your Spotify Web API credentials to fetch live tracks in this genre."
                />
              </>
            ) : (
              <>
                <div>
                  <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#f3f2ee]">
                    Genre Categories
                  </h1>
                  <p className="mt-2 max-w-2xl text-sm text-[#9b9a94]">
                    Pick any niche scene below to browse its curated Spotify track list.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {genres.map((genre) => (
                    <button
                      key={genre.id}
                      type="button"
                      onClick={() => openGenre(genre)}
                      className="group flex flex-col text-left rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] overflow-hidden hover:border-[#e2a45e]/55 transition-colors cursor-pointer"
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden bg-[#1c1f26]">
                        <ArtworkImage
                          src={genre.imageUrl}
                          alt={genre.name}
                          accentColor={genre.accentColor}
                          label={genre.name}
                          className="h-full w-full transition-transform duration-300 group-hover:scale-105"
                        />
                      </div>
                      <div className="p-4 space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <h2 className="font-display text-base font-medium text-[#f3f2ee] truncate">
                            {genre.name}
                          </h2>
                          <span className="text-[11px] text-[#9b9a94] shrink-0">
                            {genre.region}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-[#9b9a94] line-clamp-2">
                          {genre.subtitle}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* ==================== POPULAR VIEW ==================== */}
        {activeView === 'popular' && (
          <div className="space-y-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#f3f2ee]">
                  {popularSource === 'your_top_tracks'
                    ? 'Your Top Tracks'
                    : 'Popular on Spotify'}
                </h1>
                <p className="mt-2 text-sm text-[#9b9a94]">
                  Trending and standout tracks accessed directly from Spotify Web API.
                </p>
              </div>
              {popularTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectTrack(popularTracks[0], popularTracks)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#e2a45e] px-5 py-2.5 text-xs font-semibold text-[#0e0f12] hover:bg-[#ebb474] transition-colors cursor-pointer whitespace-nowrap self-start"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Play popular
                </button>
              )}
            </div>

            {popularError && <p className="text-sm text-[#e2a45e]">{popularError}</p>}

            <TrackList
              tracks={popularTracks}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              onSelectTrack={handleSelectTrack}
              favoriteIds={favoriteIds}
              onToggleFavorite={handleToggleFavorite}
              loading={loadingPopular}
              emptyTitle="Popular songs require Spotify API access"
              emptyDescription="Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Settings > Secrets, then refresh."
            />
          </div>
        )}

        {/* ==================== LIBRARY VIEW ==================== */}
        {activeView === 'library' && (
          <div className="space-y-10">
            <div>
              <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#f3f2ee]">
                Your Library
              </h1>
              <p className="mt-2 text-sm text-[#9b9a94]">
                Tracks you starred in SoundBox alongside your connected Spotify playlists and
                saved songs.
              </p>
            </div>

            {/* Local Starred Favorites */}
            <section className="space-y-4">
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-xl font-medium text-[#f3f2ee]">
                  Saved in SoundBox
                </h2>
                <span className="font-mono text-xs tabular-nums text-[#9b9a94]">
                  {favorites.length} tracks
                </span>
              </div>
              <TrackList
                tracks={favorites}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                onSelectTrack={handleSelectTrack}
                favoriteIds={favoriteIds}
                onToggleFavorite={handleToggleFavorite}
                emptyTitle="No saved tracks yet"
                emptyDescription="Click the heart icon next to any Spotify track to keep it here."
              />
            </section>

            {/* Connected Spotify Library */}
            <section className="space-y-5">
              <h2 className="font-display text-xl font-medium text-[#f3f2ee]">
                Spotify Saved Library
              </h2>

              {!authStatus?.connected ? (
                <div className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-8 text-center space-y-2">
                  <p className="font-display text-lg font-medium text-[#f3f2ee]">
                    Connect Spotify to sync your library
                  </p>
                  <p className="mx-auto max-w-md text-sm text-[#9b9a94]">
                    Use the Connect Spotify button in the top bar to load your saved tracks and
                    playlists directly from your Spotify account.
                  </p>
                </div>
              ) : (
                <>
                  {libraryError && <p className="text-sm text-[#e2a45e]">{libraryError}</p>}
                  {libraryPlaylists.length > 0 && (
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                      {libraryPlaylists.map((pl) => (
                        <a
                          key={pl.id}
                          href={pl.spotifyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-3 hover:border-[#e2a45e]/50 transition-colors"
                        >
                          <div className="aspect-square overflow-hidden rounded-lg bg-[#1c1f26]">
                            <ArtworkImage
                              src={pl.image}
                              alt={pl.name}
                              label={pl.name}
                              className="h-full w-full transition-transform duration-300 group-hover:scale-105"
                            />
                          </div>
                          <p className="mt-2.5 truncate text-sm font-medium text-[#f3f2ee]">
                            {pl.name}
                          </p>
                          <p className="font-mono text-xs tabular-nums text-[#9b9a94]">
                            {pl.trackCount} tracks
                          </p>
                        </a>
                      ))}
                    </div>
                  )}

                  <TrackList
                    tracks={libraryTracks}
                    currentTrack={currentTrack}
                    isPlaying={isPlaying}
                    onSelectTrack={handleSelectTrack}
                    favoriteIds={favoriteIds}
                    onToggleFavorite={handleToggleFavorite}
                    loading={loadingLibrary}
                  />
                </>
              )}
            </section>
          </div>
        )}


        {/* ==================== SHOPPING SEARCH VIEW ==================== */}
        {activeView === 'shopping-search' && (
          <ShoppingSearchPage
            authStatus={authStatus}
            selectedLanguage={selectedLanguage}
            onLanguageChange={handleLanguageChange}
            onAudioOutputChange={handleAudioOutputChange}
          />
        )}

      </main>

      <footer className="border-t border-[rgba(243,242,238,0.08)] py-6">
        <div className="mx-auto flex max-w-[1360px] flex-col gap-2 px-5 sm:flex-row sm:items-center sm:justify-between sm:px-8 text-xs text-[#9b9a94]">
          <span>SoundBox · Music discovery through local language voice</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveView('genres')}
              className="hover:text-[#f3f2ee] cursor-pointer"
            >
              Genres
            </button>
            <button
              type="button"
              onClick={() => setActiveView('interpreter')}
              className="inline-flex items-center gap-1 hover:text-[#f3f2ee] cursor-pointer"
            >
              <Mic className="h-3 w-3 text-[#e2a45e]" />
              Interpreter
            </button>
          </div>
        </div>
      </footer>

      <PlayerBar
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        volume={volume}
        playbackNote={playbackNote}
        bluetoothLabel={bluetoothLabel}
        audioOutputId={audioOutputId}
        onTogglePlay={() => setIsPlaying((prev) => !prev)}
        onNext={handleNext}
        onPrevious={handlePrevious}
        onVolumeChange={setVolume}
        onOpenInterpreter={() => setActiveView('discover')}
        onPlayingStateSync={setIsPlaying}
      />
    </div>
  );
}
