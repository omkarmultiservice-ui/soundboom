import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import {
  AUTO_LANGUAGE,
  type AuthStatus,
  type InterpreterTurn,
  type LocalLanguage,
  type YouTubeVideo,
} from '../types/music';
import {
  YouTubeInterpreterConsole,
  type InterpreterActionPayload,
} from './YouTubeInterpreterConsole';

interface YouTubeSearchPageProps {
  authStatus: AuthStatus | null;
  selectedLanguage: LocalLanguage;
  onLanguageChange: (lang: LocalLanguage) => void;
  onAudioOutputChange: (deviceId: string, label: string | null) => void;
  onVideoPlayStart: () => void;
}

interface YTPlayerInstance {
  destroy: () => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  setVolume: (volume: number) => void;
  getVolume: () => number;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setPlaybackRate: (rate: number) => void;
  getPlayerState: () => number;
  unloadModule?: (moduleName: string) => void;
}

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

let ytSearchApiPromise: Promise<any> | null = null;

function ensureYouTubeIframeApi(): Promise<any> {
  const win = window as any;
  if (win.YT?.Player) return Promise.resolve(win.YT);
  if (ytSearchApiPromise) return ytSearchApiPromise;

  ytSearchApiPromise = new Promise((resolve, reject) => {
    const prevCallback = win.onYouTubeIframeAPIReady;
    win.onYouTubeIframeAPIReady = () => {
      try {
        prevCallback?.();
      } catch {
        // Ignore chained callback error
      }
      if (win.YT?.Player) resolve(win.YT);
      else reject(new Error('YouTube Player API unavailable.'));
    };

    let script = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => reject(new Error('Could not load YouTube Player API.'));
      document.head.appendChild(script);
    }
  }).catch((err) => {
    ytSearchApiPromise = null;
    throw err;
  });

  return ytSearchApiPromise;
}

function formatSeconds(total: number): string {
  if (!Number.isFinite(total) || total < 0) return '0:00';
  const secs = Math.floor(total);
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
  }
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export function YouTubeSearchPage({
  authStatus,
  selectedLanguage,
  onLanguageChange,
  onAudioOutputChange,
  onVideoPlayStart,
}: YouTubeSearchPageProps) {
  const [interpreterLanguage, setInterpreterLanguage] = useState<LocalLanguage>(
    selectedLanguage || AUTO_LANGUAGE,
  );
  const [history, setHistory] = useState<InterpreterTurn[]>([]);

  const [queryInput, setQueryInput] = useState('');
  const [filterInput, setFilterInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [provider, setProvider] = useState<'youtube_api' | 'youtube_catalog' | null>(null);
  const [filterApplied, setFilterApplied] = useState(false);

  const [lastCaptureMeta, setLastCaptureMeta] = useState<{
    transcript: string;
    wordCount: number;
    detectedLanguage: string;
    translationEngine: string;
    sttEngine: string;
  } | null>(null);

  const [selectedVideo, setSelectedVideo] = useState<YouTubeVideo | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Embedded player controls state
  const [isPlayerPlaying, setIsPlayerPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(85);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [playerReady, setPlayerReady] = useState(false);

  const playerSectionRef = useRef<HTMLDivElement | null>(null);
  const playerFrameWrapRef = useRef<HTMLDivElement | null>(null);
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const volumeRef = useRef(85);
  const mutedRef = useRef(false);
  const rateRef = useRef(1);
  const onVideoPlayStartRef = useRef(onVideoPlayStart);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);
  useEffect(() => {
    mutedRef.current = isMuted;
  }, [isMuted]);
  useEffect(() => {
    rateRef.current = playbackRate;
  }, [playbackRate]);
  useEffect(() => {
    onVideoPlayStartRef.current = onVideoPlayStart;
  }, [onVideoPlayStart]);

  const stopPlayer = useCallback(() => {
    const active = playerRef.current;
    playerRef.current = null;
    if (active) {
      try {
        active.stopVideo();
        active.destroy();
      } catch {
        // Ignore teardown race
      }
    }
    if (playerHostRef.current) playerHostRef.current.replaceChildren();
    setSelectedVideo(null);
    setIsPlayerPlaying(false);
    setPlayerReady(false);
    setCurrentTime(0);
    setDuration(0);
  }, []);

  useEffect(() => {
    const onExternalStop = () => stopPlayer();
    window.addEventListener('soundboom:youtube-stop', onExternalStop);
    return () => {
      window.removeEventListener('soundboom:youtube-stop', onExternalStop);
      stopPlayer();
    };
  }, [stopPlayer]);

  // Initialize embedded YouTube IFrame Player whenever selectedVideo changes
  useEffect(() => {
    if (!selectedVideo || !VIDEO_ID_RE.test(selectedVideo.id) || !playerHostRef.current) {
      return;
    }

    let cancelled = false;
    let instance: YTPlayerInstance | null = null;
    setPlayerReady(false);
    setCurrentTime(0);
    setDuration(0);
    setIsPlayerPlaying(false);

    ensureYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !playerHostRef.current) return;
        playerHostRef.current.replaceChildren();
        const mount = document.createElement('div');
        mount.className = 'h-full w-full';
        playerHostRef.current.appendChild(mount);

        instance = new YT.Player(mount, {
          width: '100%',
          height: '100%',
          videoId: selectedVideo.id,
          playerVars: {
            autoplay: 1,
            controls: 1,
            fs: 1,
            disablekb: 0,
            modestbranding: 1,
            rel: 0,
            playsinline: 1,
            enablejsapi: 1,
            cc_load_policy: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (event: { target: YTPlayerInstance }) => {
              if (cancelled) {
                try {
                  event.target.destroy();
                } catch {
                  // Ignore
                }
                return;
              }
              playerRef.current = event.target;
              setPlayerReady(true);
              try {
                event.target.unloadModule?.('captions');
                event.target.unloadModule?.('cc');
                event.target.setVolume(volumeRef.current);
                if (mutedRef.current) event.target.mute();
                else event.target.unMute();
                event.target.setPlaybackRate(rateRef.current);
                setDuration(event.target.getDuration() || 0);
                event.target.playVideo();
              } catch {
                // Ignore browser autoplay restrictions
              }
            },
            onStateChange: (event: { target: YTPlayerInstance; data: number }) => {
              if (cancelled) return;
              // 1 = PLAYING, 2 = PAUSED, 3 = BUFFERING, 0 = ENDED
              setIsPlayerPlaying(event.data === 1);
              if (event.data === 1 || event.data === 3) {
                try {
                  event.target.unloadModule?.('captions');
                  event.target.unloadModule?.('cc');
                } catch {
                  // Ignore if captions module is not loaded
                }
              }
              if (event.data === 1) {
                onVideoPlayStartRef.current();
                try {
                  setDuration(event.target.getDuration() || 0);
                } catch {
                  // Ignore
                }
              }
            },
          },
        });
        playerRef.current = instance;
      })
      .catch(() => {
        // Fallback: native iframe works directly if JS API is blocked
      });

    return () => {
      cancelled = true;
      const active = playerRef.current ?? instance;
      if (active) {
        try {
          active.stopVideo();
          active.destroy();
        } catch {
          // Ignore
        }
      }
      if (playerRef.current === active) playerRef.current = null;
      playerHostRef.current?.replaceChildren();
    };
  }, [selectedVideo?.id]);

  // Poll elapsed time & duration smoothly while playing
  useEffect(() => {
    if (!playerReady || !selectedVideo) return;
    const timer = window.setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      try {
        const t = p.getCurrentTime();
        const d = p.getDuration();
        if (Number.isFinite(t)) setCurrentTime(t);
        if (Number.isFinite(d) && d > 0) setDuration(d);
      } catch {
        // Ignore transient player state error
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [playerReady, selectedVideo]);

  const handleSearchYouTube = useCallback(
    async (rawQuery: string, rawFilter = ''): Promise<YouTubeVideo[]> => {
      const q = rawQuery.trim();
      const filter = rawFilter.trim();
      if (!q) return [];

      setQueryInput(q);
      setFilterInput(filter);
      setActiveQuery(q);
      setActiveFilter(filter);
      setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({ q, limit: '16' });
        if (filter) params.set('filter', filter);
        const resp = await fetch(`/api/youtube/search?${params.toString()}`);
        const data = (await resp.json()) as {
          videos?: YouTubeVideo[];
          provider?: 'youtube_api' | 'youtube_catalog';
          filterApplied?: boolean;
          error?: string;
        };

        if (!resp.ok) {
          throw new Error(data.error || 'Could not search YouTube videos right now.');
        }

        const list = (data.videos || []).filter((v) => VIDEO_ID_RE.test(v.id));
        setVideos(list);
        setProvider(data.provider || 'youtube_catalog');
        setFilterApplied(Boolean(data.filterApplied));
        return list;
      } catch (err: any) {
        setError(err?.message || 'Unable to reach YouTube search.');
        setVideos([]);
        return [];
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const handleInterpreterAction = useCallback(
    async (payload: InterpreterActionPayload) => {
      const searchQuery = (payload.query || payload.transcript || '').trim();
      const filterKeywords = (payload.filterKeywords || '').trim();

      setLastCaptureMeta({
        transcript: payload.transcript || searchQuery,
        wordCount: payload.wordCount ?? (payload.transcript || searchQuery).split(/\s+/).filter(Boolean).length,
        detectedLanguage: payload.detectedLanguage || interpreterLanguage.label,
        translationEngine:
          payload.engine === 'cloudflare_ai' ? 'AI translation' : 'Direct transcript',
        sttEngine:
          payload.sttEngine === 'elevenlabs_scribe'
            ? 'Enhanced speech recognition'
            : payload.sttEngine === 'cloudflare_whisper'
              ? 'Voice transcription'
              : 'Browser Speech',
      });

      if (!searchQuery) {
        return 'No search phrase was captured. Please try speaking again.';
      }

      const found = await handleSearchYouTube(searchQuery, filterKeywords);
      if (found.length === 0) {
        return 'I could not find matching YouTube videos for that query. Try speaking a few more keywords.';
      }
      return `Found ${found.length} matching YouTube videos for ${searchQuery}. Select any URL below to play.`;
    },
    [handleSearchYouTube, interpreterLanguage.label],
  );

  const handleSelectVideo = useCallback(
    (video: YouTubeVideo) => {
      if (!VIDEO_ID_RE.test(video.id)) return;
      window.dispatchEvent(new Event('soundboom:concert-stop'));
      onVideoPlayStart();
      setSelectedVideo(video);
      window.setTimeout(() => {
        playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    },
    [onVideoPlayStart],
  );

  const handleTogglePlayPause = () => {
    const p = playerRef.current;
    if (!p) return;
    try {
      if (isPlayerPlaying) {
        p.pauseVideo();
      } else {
        onVideoPlayStart();
        p.playVideo();
      }
    } catch {
      // Ignore
    }
  };

  const handleSeekBy = (delta: number) => {
    const p = playerRef.current;
    if (!p) return;
    try {
      const target = Math.max(0, Math.min(duration || Number.MAX_SAFE_INTEGER, currentTime + delta));
      p.seekTo(target, true);
      setCurrentTime(target);
    } catch {
      // Ignore
    }
  };

  const handleSeekAbsolute = (seconds: number) => {
    const p = playerRef.current;
    if (!p) return;
    try {
      p.seekTo(seconds, true);
      setCurrentTime(seconds);
    } catch {
      // Ignore
    }
  };

  const handleVolumeSlider = (val: number) => {
    setVolume(val);
    const p = playerRef.current;
    if (!p) return;
    try {
      p.setVolume(val);
      if (val === 0) {
        p.mute();
        setIsMuted(true);
      } else if (isMuted) {
        p.unMute();
        setIsMuted(false);
      }
    } catch {
      // Ignore
    }
  };

  const handleToggleMute = () => {
    const p = playerRef.current;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (!p) return;
    try {
      if (nextMuted) p.mute();
      else p.unMute();
    } catch {
      // Ignore
    }
  };

  const handleRateChange = (rate: number) => {
    setPlaybackRate(rate);
    const p = playerRef.current;
    if (!p) return;
    try {
      p.setPlaybackRate(rate);
    } catch {
      // Ignore
    }
  };

  const handleAdjacentVideo = (direction: -1 | 1) => {
    if (!selectedVideo || videos.length === 0) return;
    const idx = videos.findIndex((v) => v.id === selectedVideo.id);
    if (idx < 0) return;
    const nextIdx = (idx + direction + videos.length) % videos.length;
    handleSelectVideo(videos[nextIdx]);
  };

  const handleFullscreen = () => {
    const el = playerFrameWrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  const handleCopyUrl = async (video: YouTubeVideo) => {
    try {
      await navigator.clipboard.writeText(video.url);
      setCopiedId(video.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === video.id ? null : prev)), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryInput.trim()) return;
    handleSearchYouTube(queryInput, filterInput);
  };

  const handleLanguageSelect = (lang: LocalLanguage) => {
    setInterpreterLanguage(lang);
    if (lang.code !== 'auto') {
      onLanguageChange(lang);
    }
  };

  return (
    <div className="space-y-10">
      {/* Shared Local Language Interpreter configured for unlimited YouTube Voice Search */}
      <YouTubeInterpreterConsole
        title="Play your favorite You tube videos using Voice Search !!!"
        description="Use local language interpreter to play your favorite You tube videos."
        sttEndpoint="/api/youtube/stt"
        interpretEndpoint="/api/youtube/interpret"
        includeAutoLanguage
        allowCloudflareVoice
        authStatus={authStatus}
        selectedLanguage={interpreterLanguage}
        onLanguageChange={handleLanguageSelect}
        currentTrack={null}
        onExecuteAction={handleInterpreterAction}
        onAudioOutputChange={onAudioOutputChange}
        history={history}
        onAddTurn={(turn) => setHistory((prev) => [turn, ...prev].slice(0, 20))}
        onClearHistory={() => setHistory([])}
      />

      {/* Translated Query String & Catalog Filter Dashboard */}
      <section className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-5 sm:p-6 space-y-4">
        <form onSubmit={handleManualSubmit} className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9b9a94]" />
              <input
                type="search"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Search YouTube songs, artists, or videos…"
                aria-label="Search YouTube songs, artists, or videos"
                className="w-full rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] py-2.5 pl-10 pr-4 text-sm text-[#f3f2ee] placeholder:text-[#6f6e69] focus:border-[#e2a45e] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !queryInput.trim()}
              className="rounded-lg bg-[#e2a45e] px-5 py-2.5 text-sm font-semibold text-[#0e0f12] hover:bg-[#ebb474] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Searching…' : 'Search'}
            </button>
          </div>

          <div className="relative">
            <SlidersHorizontal className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9b9a94]" />
            <input
              type="text"
              value={filterInput}
              onChange={(e) => setFilterInput(e.target.value)}
              placeholder="Optional filter keywords (artist, movie, year)…"
              aria-label="Optional YouTube result filter"
              className="w-full rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] py-2.5 pl-10 pr-4 text-sm text-[#f3f2ee] placeholder:text-[#6f6e69] focus:border-[#e2a45e] focus:outline-none"
            />
          </div>
        </form>

        {lastCaptureMeta && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[rgba(243,242,238,0.08)] pt-3 text-xs text-[#9b9a94]">
            <span>
              Captured:{' '}
              <span className="font-mono tabular-nums text-[#f3f2ee]">
                {lastCaptureMeta.wordCount} words
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Language: <span className="text-[#f3f2ee]">{lastCaptureMeta.detectedLanguage}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Voice: <span className="text-[#f3f2ee]">{lastCaptureMeta.sttEngine}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Query translator:{' '}
              <span className="text-[#e2a45e]">{lastCaptureMeta.translationEngine}</span>
            </span>
          </div>
        )}
      </section>

      {/* Embedded YouTube iFrame Player Panel */}
      {selectedVideo && (
        <section
          ref={playerSectionRef}
          className="scroll-mt-20 overflow-hidden rounded-2xl border border-[#e2a45e]/35 bg-[#15171c] shadow-2xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(243,242,238,0.08)] px-5 py-3.5">
            <div className="min-w-0">
              <p className="text-[11px] font-medium tracking-wide text-[#e2a45e]">
                NOW PLAYING IN EMBEDDED IFRAME
              </p>
              <h2 className="mt-0.5 truncate font-display text-lg font-semibold text-[#f3f2ee]">
                {selectedVideo.title}
              </h2>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleCopyUrl(selectedVideo)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(243,242,238,0.14)] bg-[#1c1f26] px-3 py-1.5 text-xs font-medium text-[#f3f2ee] hover:border-[#e2a45e]/60 cursor-pointer"
              >
                {copiedId === selectedVideo.id ? (
                  <Check className="h-3.5 w-3.5 text-[#e2a45e]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === selectedVideo.id ? 'Copied' : 'Copy URL'}
              </button>
              <a
                href={selectedVideo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(243,242,238,0.14)] bg-[#1c1f26] px-3 py-1.5 text-xs font-medium text-[#f3f2ee] hover:border-[#e2a45e]/60"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open
              </a>
              <button
                type="button"
                onClick={stopPlayer}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(243,242,238,0.14)] bg-[#0e0f12] px-3 py-1.5 text-xs font-medium text-[#c5c2ba] hover:text-[#f3f2ee] hover:border-[#e2a45e]/60 cursor-pointer"
                aria-label="Close embedded player"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop
              </button>
            </div>
          </div>

          <div ref={playerFrameWrapRef} className="relative aspect-video w-full bg-[#0e0f12]">
            <div ref={playerHostRef} className="h-full w-full" />
          </div>

          {/* Full playback, seek/forward, speed, volume & fullscreen controls */}
          <div className="space-y-3 border-t border-[rgba(243,242,238,0.08)] bg-[#121419] px-5 py-4">
            {/* Seek Bar */}
            <div className="flex items-center gap-3">
              <span className="w-12 text-right font-mono text-[11px] tabular-nums text-[#9b9a94]">
                {formatSeconds(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(duration, 1)}
                step={1}
                value={Math.min(currentTime, Math.max(duration, 1))}
                onChange={(e) => handleSeekAbsolute(Number(e.target.value))}
                disabled={!playerReady || duration <= 0}
                aria-label="Seek video position"
                className="studio-slider flex-1 disabled:opacity-40"
              />
              <span className="w-12 font-mono text-[11px] tabular-nums text-[#9b9a94]">
                {formatSeconds(duration)}
              </span>
            </div>

            {/* Transport Row */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => handleAdjacentVideo(-1)}
                  disabled={videos.length < 2}
                  aria-label="Previous video"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#1c1f26] text-[#f3f2ee] hover:border-[#e2a45e]/60 disabled:opacity-40 cursor-pointer"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSeekBy(-10)}
                  disabled={!playerReady}
                  aria-label="Rewind 10 seconds"
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#1c1f26] px-2.5 text-xs font-medium text-[#f3f2ee] hover:border-[#e2a45e]/60 disabled:opacity-40 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  10s
                </button>
                <button
                  type="button"
                  onClick={handleTogglePlayPause}
                  disabled={!playerReady}
                  aria-label={isPlayerPlaying ? 'Pause video' : 'Play video'}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e2a45e] text-[#0e0f12] hover:bg-[#ebb474] disabled:opacity-50 cursor-pointer"
                >
                  {isPlayerPlaying ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleSeekBy(10)}
                  disabled={!playerReady}
                  aria-label="Forward 10 seconds"
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#1c1f26] px-2.5 text-xs font-medium text-[#f3f2ee] hover:border-[#e2a45e]/60 disabled:opacity-40 cursor-pointer"
                >
                  10s
                  <RotateCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleAdjacentVideo(1)}
                  disabled={videos.length < 2}
                  aria-label="Next video"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#1c1f26] text-[#f3f2ee] hover:border-[#e2a45e]/60 disabled:opacity-40 cursor-pointer"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Playback Speed */}
                <label className="flex items-center gap-1.5 text-xs text-[#9b9a94]">
                  <span>Speed</span>
                  <select
                    value={playbackRate}
                    onChange={(e) => handleRateChange(Number(e.target.value))}
                    aria-label="Playback speed"
                    className="rounded-md border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] px-2 py-1 font-mono text-xs text-[#f3f2ee] focus:border-[#e2a45e] focus:outline-none"
                  >
                    {PLAYBACK_RATES.map((rate) => (
                      <option key={rate} value={rate}>
                        {rate}×
                      </option>
                    ))}
                  </select>
                </label>

                {/* Volume */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                    className="text-[#c5c2ba] hover:text-[#f3f2ee] cursor-pointer"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="h-4 w-4 text-[#e2a45e]" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => handleVolumeSlider(Number(e.target.value))}
                    aria-label="Video volume"
                    className="studio-slider w-20"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleFullscreen}
                  aria-label="Toggle fullscreen"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(243,242,238,0.12)] bg-[#1c1f26] px-2.5 text-xs text-[#f3f2ee] hover:border-[#e2a45e]/60 cursor-pointer"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  Fullscreen
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-[#9b9a94]">
              <span className="truncate font-mono text-[#c5c2ba]">{selectedVideo.url}</span>
              <span aria-hidden="true">·</span>
              <span>Captions are turned off automatically; native quality, theatre &amp; picture-in-picture controls are enabled inside the frame.</span>
            </div>
          </div>
        </section>
      )}

      {/* Matching YouTube Video URLs Dashboard */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#f3f2ee]">
              {activeQuery ? `Matching YouTube URLs for “${activeQuery}”` : 'YouTube Video Results'}
            </h2>
            <p className="mt-1 text-xs text-[#9b9a94]">
              {activeQuery
                ? `${videos.length} videos found${activeFilter ? (filterApplied ? ` · filtered by “${activeFilter}”` : ` · showing closest matches for “${activeFilter}”`) : ''}${provider ? ` · ${provider === 'youtube_api' ? 'YouTube Data API' : 'YouTube Catalog'}` : ''}`
                : 'Speak into the interpreter or enter a query above to populate matching YouTube video URLs.'}
            </p>
          </div>
          {activeQuery && (
            <button
              type="button"
              onClick={() => {
                setActiveQuery('');
                setActiveFilter('');
                setQueryInput('');
                setFilterInput('');
                setVideos([]);
                setError(null);
                setLastCaptureMeta(null);
              }}
              className="text-xs text-[#9b9a94] hover:text-[#f3f2ee] cursor-pointer"
            >
              Clear results
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-red-400/30 bg-red-950/30 px-4 py-3 text-sm text-red-200">
            {error.replace(/ElevenLabs|Cloudflare(?: Workers)? AI|Cloudflare Whisper/gi, 'voice service').replace(/ELEVENLABS_[A-Z_]+|CLOUDFLARE_[A-Z_]+/g, 'required voice configuration')}
          </div>
        )}

        {loading && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="flex gap-4 rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-3 animate-pulse"
              >
                <div className="h-24 w-40 shrink-0 rounded-lg bg-[#1c1f26]" />
                <div className="flex-1 space-y-2 py-1">
                  <div className="h-4 w-3/4 rounded bg-[#1c1f26]" />
                  <div className="h-3 w-1/2 rounded bg-[#1c1f26]" />
                  <div className="h-3 w-2/3 rounded bg-[#1c1f26]" />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && videos.length === 0 && (
          <div className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] px-6 py-14 text-center space-y-2">
            <Youtube className="mx-auto h-8 w-8 text-[#e2a45e]/80" />
            <p className="font-display text-lg font-medium text-[#f3f2ee]">
              {activeQuery ? 'No matching YouTube videos found' : 'Ready for multilingual voice search'}
            </p>
            <p className="mx-auto max-w-md text-sm text-[#9b9a94]">
              {activeQuery
                ? 'Try adjusting the query string or removing the optional filter keywords.'
                : 'Tap the microphone above and speak naturally in Hindi, Marathi, English, or any language to discover and play YouTube videos right inside SoundBox.'}
            </p>
          </div>
        )}

        {!loading && videos.length > 0 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {videos.map((video) => {
              const isSelected = selectedVideo?.id === video.id;
              return (
                <article
                  key={video.id}
                  className={`group flex flex-col gap-3 rounded-xl border p-3.5 transition-colors sm:flex-row ${
                    isSelected
                      ? 'border-[#e2a45e] bg-[#1a1815]'
                      : 'border-[rgba(243,242,238,0.08)] bg-[#15171c] hover:border-[rgba(243,242,238,0.22)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectVideo(video)}
                    className="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-[#0e0f12] sm:h-[104px] sm:w-[184px] cursor-pointer"
                    aria-label={`Play ${video.title}`}
                  >
                    <img
                      src={video.thumbnail}
                      alt={video.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity group-hover:opacity-100">
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e2a45e] text-[#0e0f12]">
                        <Play className="h-4 w-4 fill-current ml-0.5" />
                      </span>
                    </span>
                    {video.duration && (
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#f3f2ee]">
                        {video.duration}
                      </span>
                    )}
                  </button>

                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => handleSelectVideo(video)}
                        className="line-clamp-2 text-left text-sm font-medium leading-snug text-[#f3f2ee] hover:text-[#e2a45e] transition-colors cursor-pointer"
                      >
                        {video.title}
                      </button>
                      <p className="truncate text-xs text-[#9b9a94]">
                        {video.channel}
                        {video.views ? ` · ${video.views}` : ''}
                        {video.publishedTime ? ` · ${video.publishedTime}` : ''}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleSelectVideo(video)}
                        className="block max-w-full truncate text-left font-mono text-[11px] text-[#e2a45e]/90 hover:text-[#ebb474] hover:underline cursor-pointer"
                        title={video.url}
                      >
                        {video.url}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleSelectVideo(video)}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#e2a45e] text-[#0e0f12]'
                            : 'bg-[#1c1f26] text-[#f3f2ee] hover:bg-[#e2a45e] hover:text-[#0e0f12]'
                        }`}
                      >
                        <Play className="h-3 w-3 fill-current" />
                        {isSelected ? 'Playing' : 'Play'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyUrl(video)}
                        className="inline-flex items-center gap-1 rounded-md border border-[rgba(243,242,238,0.12)] px-2.5 py-1 text-xs text-[#c5c2ba] hover:text-[#f3f2ee] hover:border-[rgba(243,242,238,0.28)] cursor-pointer"
                      >
                        {copiedId === video.id ? (
                          <Check className="h-3 w-3 text-[#e2a45e]" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedId === video.id ? 'Copied' : 'Copy URL'}
                      </button>
                      <a
                        href={video.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-[#9b9a94] hover:text-[#f3f2ee]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Watch
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
