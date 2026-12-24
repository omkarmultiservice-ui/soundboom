import { useEffect, useRef, useState } from 'react';

const CONCERT_PLAYLISTS = [
  { id: 'english', label: 'English Live Concerts', playlistId: 'PLNow8ChJi7XI' },
  { id: 'hindi', label: 'Hindi Concerts', playlistId: 'PLIcnjWTu3Onw' },
  { id: 'marathi', label: 'Marathi Concerts', playlistId: 'PLJSs_3y4cZFg' },
] as const;

type ConcertMenu = (typeof CONCERT_PLAYLISTS)[number]['id'];

export function LiveConcerts() {
  const [selected, setSelected] = useState<ConcertMenu>('english');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const sendPlayerCommand = (func: 'pauseVideo' | 'stopVideo') => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func, args: [] }),
      'https://www.youtube-nocookie.com',
    );
  };

  useEffect(() => {
    const handlePauseRequest = () => sendPlayerCommand('pauseVideo');
    window.addEventListener('soundboom:concert-pause', handlePauseRequest);
    return () => {
      window.removeEventListener('soundboom:concert-pause', handlePauseRequest);
      // Explicitly stop playback before the iframe is removed on navigation or playlist change.
      sendPlayerCommand('stopVideo');
    };
  }, [selected]);
  const playlist = CONCERT_PLAYLISTS.find((item) => item.id === selected) ?? CONCERT_PLAYLISTS[0];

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
            onClick={() => setSelected(item.id)}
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

      <div className="overflow-hidden rounded-2xl border border-[rgba(243,242,238,0.1)] bg-[#15171c] shadow-xl">
        <div className="aspect-video w-full">
          <iframe
            ref={iframeRef}
            key={playlist.playlistId}
            title={playlist.label}
            src={`https://www.youtube-nocookie.com/embed/videoseries?list=${playlist.playlistId}&rel=0&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
            className="h-full w-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => sendPlayerCommand('pauseVideo')}
          className="inline-flex items-center gap-2 rounded-lg border border-[#e2a45e]/60 bg-[#15171c] px-4 py-2.5 text-sm font-medium text-[#f3f2ee] hover:bg-[#1c1f26] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2a45e]"
          aria-label="Pause concert video"
        >
          <span aria-hidden="true">Ⅱ</span>
          Pause concert
        </button>
        <span className="text-xs text-[#77766f]">Playback also stops automatically when you leave this page or switch playlists.</span>
      </div>
      <p className="text-xs text-[#77766f]">
        Choose a playlist above, then select any concert video using the playlist controls in the player.
      </p>
    </section>
  );
}
