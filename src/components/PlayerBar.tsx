import { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Mic,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Track } from '../types/music';
import { formatDuration } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  volume: number;
  playbackNote: string | null;
  bluetoothLabel: string | null;
  audioOutputId: string;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onVolumeChange: (val: number) => void;
  onOpenInterpreter: () => void;
  onPlayingStateSync: (playing: boolean) => void;
}

export function PlayerBar({
  currentTrack,
  isPlaying,
  volume,
  playbackNote,
  bluetoothLabel,
  audioOutputId,
  onTogglePlay,
  onNext,
  onPrevious,
  onVolumeChange,
  onOpenInterpreter,
  onPlayingStateSync,
}: PlayerBarProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(30);
  const [muted, setMuted] = useState(false);
  const [showEmbed, setShowEmbed] = useState(false);

  const hasPreview = Boolean(currentTrack?.previewUrl);

  // Sync audio element source when track changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    setCurrentTime(0);
    if (!currentTrack) {
      audio.pause();
      audio.removeAttribute('src');
      return;
    }

    if (currentTrack.uri.startsWith('spotify:track:')) {
      // Prefer the official Spotify player for full-track playback. Preview URLs
      // are only 30-second samples and must not masquerade as the requested song.
      audio.pause();
      audio.removeAttribute('src');
      setShowEmbed(true);
    } else if (currentTrack.previewUrl) {
      audio.src = currentTrack.previewUrl;
      audio.load();
      setShowEmbed(false);
      if (isPlaying) {
        audio.play().catch(() => {
          onPlayingStateSync(false);
        });
      }
    } else {
      audio.pause();
      audio.removeAttribute('src');
      setShowEmbed(true);
    }
  }, [currentTrack?.id]);

  // Sync play/pause for preview audio
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack?.previewUrl) return;
    if (isPlaying) {
      audio.play().catch(() => {
        onPlayingStateSync(false);
      });
    } else {
      audio.pause();
    }
  }, [isPlaying, currentTrack?.previewUrl]);

  // Sync volume
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = muted ? 0 : Math.min(Math.max(volume, 0), 1);
  }, [volume, muted]);

  // Route output to selected Bluetooth sink when supported
  useEffect(() => {
    const audio = audioRef.current as (HTMLAudioElement & {
      setSinkId?: (sinkId: string) => Promise<void>;
    }) | null;
    if (!audio || !audioOutputId || typeof audio.setSinkId !== 'function') return;
    audio.setSinkId(audioOutputId).catch(() => {
      // Browser may restrict sink switching in iframes
    });
  }, [audioOutputId]);

  const handleSeek = (nextTime: number) => {
    const audio = audioRef.current;
    if (!audio || !hasPreview) return;
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  if (!currentTrack) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[rgba(243,242,238,0.1)] bg-[#111318]/96 backdrop-blur-lg">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) {
            setDuration(e.currentTarget.duration);
          }
        }}
        onEnded={onNext}
      />

      {/* Expandable official Spotify Web Embed player */}
      {showEmbed && currentTrack.uri.startsWith('spotify:track:') && (
        <div className="border-b border-[rgba(243,242,238,0.08)] bg-[#0e0f12] px-4 py-3 sm:px-8">
          <div className="mx-auto flex max-w-[1360px] flex-col gap-2">
            <div className="flex items-center justify-between text-xs text-[#9b9a94]">
              <span>
                Spotify Web Player{playbackNote ? ` · ${playbackNote}` : ''}
              </span>
              <button
                type="button"
                onClick={() => setShowEmbed(false)}
                className="inline-flex items-center gap-1 text-[#f3f2ee] hover:text-[#e2a45e] cursor-pointer"
              >
                Hide player
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
            <iframe
              title={`Spotify player for ${currentTrack.name}`}
              src={`https://open.spotify.com/embed/track/${encodeURIComponent(currentTrack.id)}?utm_source=generator&theme=0`}
              width="100%"
              height="80"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
              className="rounded-lg border-0 bg-[#15171c]"
            />
          </div>
        </div>
      )}

      {/* Main compact player dock */}
      <div className="mx-auto flex h-[72px] max-w-[1360px] items-center justify-between gap-4 px-4 sm:px-8">
        {/* Track meta */}
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:max-w-[340px]">
          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-md bg-[#1c1f26]">
            <ArtworkImage
              src={currentTrack.albumImage}
              alt={currentTrack.album}
              className="h-full w-full"
            />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-[#f3f2ee]">{currentTrack.name}</p>
            <p className="truncate text-xs text-[#9b9a94]">{currentTrack.artists}</p>
          </div>
        </div>

        {/* Playback controls */}
        <div className="flex flex-col items-center gap-1 sm:flex-1 max-w-[460px]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onPrevious}
              aria-label="Previous track"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#9b9a94] hover:text-[#f3f2ee] transition-colors cursor-pointer"
            >
              <SkipBack className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (!hasPreview) {
                  setShowEmbed((prev) => !prev);
                } else {
                  onTogglePlay();
                }
              }}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e2a45e] text-[#0e0f12] hover:bg-[#ebb474] transition-colors cursor-pointer"
            >
              {isPlaying && hasPreview ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current translate-x-[0.5px]" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#9b9a94] hover:text-[#f3f2ee] transition-colors cursor-pointer"
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>

          {hasPreview ? (
            <div className="hidden sm:flex w-full items-center gap-2.5 text-[11px] font-mono tabular-nums text-[#9b9a94]">
              <span className="w-9 text-right">{formatDuration(currentTime * 1000)}</span>
              <input
                type="range"
                min={0}
                max={duration || 30}
                step={0.1}
                value={currentTime}
                onChange={(e) => handleSeek(Number(e.target.value))}
                aria-label="Seek preview"
                className="studio-slider flex-1"
              />
              <span className="w-9">{formatDuration(duration * 1000)}</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowEmbed((prev) => !prev)}
              className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#9b9a94] hover:text-[#e2a45e] transition-colors cursor-pointer"
            >
              {showEmbed ? 'Hide Spotify player' : 'Open Spotify player'}
              {showEmbed ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
            </button>
          )}
        </div>

        {/* Right utility controls */}
        <div className="flex items-center justify-end gap-2 sm:gap-3 sm:max-w-[340px] sm:flex-1">
          {bluetoothLabel && (
            <span
              className="hidden lg:inline-flex items-center gap-1.5 text-xs text-[#9b9a94] max-w-[130px] truncate"
              title={`Audio route: ${bluetoothLabel}`}
            >
              <Bluetooth className="h-3.5 w-3.5 text-[#e2a45e] shrink-0" />
              <span className="truncate">{bluetoothLabel}</span>
            </span>
          )}

          <button
            type="button"
            onClick={onOpenInterpreter}
            title="Voice Interpreter"
            className="flex h-9 items-center gap-1.5 rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#15171c] px-3 text-xs font-medium text-[#f3f2ee] hover:border-[#e2a45e]/60 hover:text-[#e2a45e] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Mic className="h-3.5 w-3.5 text-[#e2a45e]" />
            <span className="hidden sm:inline">Speak</span>
          </button>

          <div className="hidden md:flex items-center gap-2 w-24">
            <button
              type="button"
              onClick={() => setMuted((prev) => !prev)}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="text-[#9b9a94] hover:text-[#f3f2ee] cursor-pointer"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => {
                setMuted(false);
                onVolumeChange(Number(e.target.value));
              }}
              aria-label="Volume"
              className="studio-slider w-full"
            />
          </div>

          <a
            href={currentTrack.spotifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open track in Spotify"
            className="hidden sm:flex h-9 w-9 items-center justify-center rounded-md text-[#9b9a94] hover:text-[#f3f2ee] hover:bg-[#1c1f26] transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
