import { useEffect, useRef, useState } from 'react';

const CONCERT_PLAYLISTS = [
  { id: 'english', label: 'English Live Concerts', playlistId: 'PLNow8ChJi7XI' },
  { id: 'hindi', label: 'Hindi Concerts', playlistId: 'PLIcnjWTu3Onw' },
  { id: 'marathi', label: 'Marathi Concerts', playlistId: 'PLJSs_3y4cZFg' },
] as const;

type ConcertMenu = (typeof CONCERT_PLAYLISTS)[number]['id'];

interface YouTubePlayer {
  destroy: () => void;
  stopVideo: () => void;
  unloadModule: (moduleName: string) => void;
}

interface YouTubeApi {
  Player: new (
    element: HTMLElement,
    options: {
      width: string;
      height: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady: (event: { target: YouTubePlayer }) => void;
        onStateChange: (event: { target: YouTubePlayer; data: number }) => void;
      };
    },
  ) => YouTubePlayer;
}

declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let youtubeApiPromise: Promise<YouTubeApi> | null = null;

function loadYouTubeApi(): Promise<YouTubeApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (youtubeApiPromise) return youtubeApiPromise;

  youtubeApiPromise = new Promise<YouTubeApi>((resolve, reject) => {
    const previousCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousCallback?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YouTube Player API did not initialise.'));
    };

    let script = document.querySelector<HTMLScriptElement>('script[src="https://www.youtube.com/iframe_api"]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => reject(new Error('Could not load YouTube Player API.'));
      document.head.appendChild(script);
    }
  }).catch((error: unknown) => {
    youtubeApiPromise = null;
    throw error;
  });

  return youtubeApiPromise;
}

export function LiveConcerts() {
  const [selected, setSelected] = useState<ConcertMenu>('english');
  const [playerActive, setPlayerActive] = useState(true);
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const adContainerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);

  const stopConcert = () => {
    const player = playerRef.current;
    playerRef.current = null;
    if (player) {
      try {
        player.stopVideo();
        player.destroy();
      } catch {
        // The iframe may already have been removed during navigation.
      }
    }
    if (playerHostRef.current) playerHostRef.current.replaceChildren();
    setPlayerActive(false);
  };

  const playlist = CONCERT_PLAYLISTS.find((item) => item.id === selected) ?? CONCERT_PLAYLISTS[0];

  useEffect(() => {
    const headerKey = '9be3629b2e51ffa7229aaf47a10d6230';
    const bodyKey = '9aac226395332e81306e86127ffa62b9';
    let cancelled = false;

    window.atOptions = {
      key: headerKey,
      format: 'iframe',
      height: 60,
      width: 468,
      params: {},
    };
    const headerScript = document.createElement('script');
    headerScript.src = `https://bauval.org/22/${headerKey}`;
    headerScript.setAttribute('data-cfasync', 'false');
    headerScript.onload = () => {
      if (cancelled || !adContainerRef.current) return;
      window.atOptions = {
        key: bodyKey,
        format: 'iframe',
        height: 250,
        width: 300,
        params: {},
      };
      const bodyScript = document.createElement('script');
      bodyScript.src = `https://bauval.org/22/${bodyKey}`;
      bodyScript.setAttribute('data-cfasync', 'false');
      adContainerRef.current.appendChild(bodyScript);
    };
    document.head.appendChild(headerScript);

    return () => {
      cancelled = true;
      headerScript.remove();
      adContainerRef.current?.querySelectorAll('script').forEach((script) => script.remove());
    };
  }, []);

  useEffect(() => {
    const handleStopRequest = () => stopConcert();
    window.addEventListener('soundboom:concert-stop', handleStopRequest);
    return () => window.removeEventListener('soundboom:concert-stop', handleStopRequest);
  }, []);

  useEffect(() => {
    if (!playerActive || !playerHostRef.current) return;

    let cancelled = false;
    let player: YouTubePlayer | null = null;
    loadYouTubeApi().then((youtube) => {
      if (cancelled || !playerHostRef.current) return;

      player = new youtube.Player(playerHostRef.current, {
        width: '100%',
        height: '100%',
        playerVars: {
          listType: 'playlist',
          list: playlist.playlistId,
          rel: 0,
          playsinline: 1,
          cc_load_policy: 0,
        },
        events: {
          onReady: (event) => {
            if (cancelled) {
              event.target.destroy();
              return;
            }
            playerRef.current = event.target;
            // Explicitly unload captions when the player becomes ready.
            event.target.unloadModule('captions');
          },
          onStateChange: (event) => {
            // Re-apply on each video start so captions stay off as the playlist advances.
            if (event.data === 1) event.target.unloadModule('captions');
          },
        },
      });
      playerRef.current = player;
    }).catch(() => {
      // Keep the page usable if the YouTube Player API cannot be reached.
    });

    return () => {
      cancelled = true;
      const activePlayer = playerRef.current ?? player;
      if (activePlayer) {
        try {
          activePlayer.stopVideo();
          activePlayer.destroy();
        } catch {
          // Ignore teardown races when the page is unmounting.
        }
      }
      if (playerRef.current === activePlayer) playerRef.current = null;
      playerHostRef.current?.replaceChildren();
    };
  }, [playerActive, playlist.playlistId]);

  return (
    <section className="space-y-7">
      <div>
        <p className="text-xs font-medium tracking-wide text-[#e2a45e]">SOUNDBOOM · LIVE MUSIC</p>
        <h1 className="mt-2 font-display text-3xl sm:text-4xl font-semibold text-[#f3f2ee]">
          Live Concerts
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[#9b9a94]">
          Enjoy live performances from your curated English, Hindi and Marathi concert playlists.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Concert playlists">
        {CONCERT_PLAYLISTS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={selected === item.id}
            onClick={() => {
              stopConcert();
              setSelected(item.id);
              setPlayerActive(true);
            }}
            className={`rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2a45e] ${
              selected === item.id
                ? 'border-[#e2a45e] bg-[#e2a45e] text-[#0e0f12]'
                : 'border-[rgba(243,242,238,0.12)] bg-[#15171c] text-[#c8c6c0] hover:border-[#e2a45e]/60 hover:text-[#f3f2ee]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="flex justify-center py-2">
        <div ref={adContainerRef} aria-label="Advertisement" className="min-h-[250px] w-[300px]" />
      </div>

      <div className="overflow-hidden rounded-2xl border border-[rgba(243,242,238,0.1)] bg-[#15171c] shadow-xl">
        <div className="aspect-video w-full">
          {playerActive ? (
            <div ref={playerHostRef} className="h-full w-full" />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-4 bg-[#0e0f12] text-center">
              <p className="text-sm text-[#c8c6c0]">Concert playback has stopped.</p>
              <button
                type="button"
                onClick={() => setPlayerActive(true)}
                className="rounded-lg bg-[#e2a45e] px-5 py-2.5 text-sm font-semibold text-[#0e0f12] hover:bg-[#ebb474]"
              >
                Resume playlist
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={stopConcert}
          className="inline-flex items-center gap-2 rounded-lg border border-[#e2a45e]/60 bg-[#15171c] px-4 py-2.5 text-sm font-medium text-[#f3f2ee] hover:bg-[#1c1f26] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2a45e]"
          aria-label="Stop concert video"
        >
          <span aria-hidden="true">■</span>
          Stop concert
        </button>
        <span className="text-xs text-[#77766f]">Playback stops when you leave this page or switch playlists.</span>
      </div>
      <p className="text-xs text-[#77766f]">
        Choose a playlist above, then select a concert video using the playlist controls in the player.
      </p>
    </section>
  );
}
