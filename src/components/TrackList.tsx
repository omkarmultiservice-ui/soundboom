import { ExternalLink, Heart, Pause, Play } from 'lucide-react';
import type { Track } from '../types/music';
import { formatDuration } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface TrackListProps {
  tracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onSelectTrack: (track: Track, queue: Track[]) => void;
  favoriteIds: Set<string>;
  onToggleFavorite: (track: Track) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  loading?: boolean;
}

export function TrackList({
  tracks,
  currentTrack,
  isPlaying,
  onSelectTrack,
  favoriteIds,
  onToggleFavorite,
  emptyTitle = 'No tracks to display yet',
  emptyDescription = 'Search Spotify or choose a niche genre category to browse tracks.',
  loading = false,
}: TrackListProps) {
  if (loading) {
    return (
      <div className="divide-y divide-[rgba(243,242,238,0.06)] border-y border-[rgba(243,242,238,0.08)]">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="flex items-center gap-4 px-3 py-3 animate-pulse">
            <div className="h-11 w-11 rounded-md bg-[#1c1f26] shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-3.5 w-48 rounded bg-[#1c1f26]" />
              <div className="h-3 w-32 rounded bg-[#181b21]" />
            </div>
            <div className="hidden md:block h-3 w-28 rounded bg-[#181b21]" />
            <div className="h-3 w-10 rounded bg-[#181b21]" />
          </div>
        ))}
      </div>
    );
  }

  if (tracks.length === 0) {
    return (
      <div className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] px-6 py-14 text-center">
        <p className="font-display text-lg font-medium text-[#f3f2ee]">{emptyTitle}</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#9b9a94]">{emptyDescription}</p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-[rgba(243,242,238,0.06)] border-y border-[rgba(243,242,238,0.08)]">
      <div className="hidden sm:grid sm:grid-cols-[44px_minmax(0,1.6fr)_minmax(0,1fr)_88px_72px] items-center gap-4 px-3 py-2.5 text-xs font-medium text-[#9b9a94]">
        <span className="text-right tabular-nums">#</span>
        <span>Track</span>
        <span className="hidden md:block">Album</span>
        <span className="text-right tabular-nums">Time</span>
        <span className="sr-only">Actions</span>
      </div>

      {tracks.map((track, idx) => {
        const isCurrent = currentTrack?.id === track.id;
        const isFav = favoriteIds.has(track.id);

        return (
          <div
            key={`${track.id}-${idx}`}
            onClick={() => onSelectTrack(track, tracks)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectTrack(track, tracks);
              }
            }}
            className={`group grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[44px_minmax(0,1.6fr)_minmax(0,1fr)_88px_72px] items-center gap-4 px-3 py-2.5 transition-colors cursor-pointer ${
              isCurrent ? 'bg-[#1c1f26]' : 'hover:bg-[#15171c]'
            }`}
          >
            {/* Index / play affordance */}
            <div className="hidden sm:flex items-center justify-end w-full">
              <span
                className={`text-xs font-mono tabular-nums group-hover:hidden ${
                  isCurrent ? 'text-[#e2a45e]' : 'text-[#9b9a94]'
                }`}
              >
                {String(idx + 1).padStart(2, '0')}
              </span>
              <span className="hidden group-hover:inline-flex items-center justify-center text-[#e2a45e]">
                {isCurrent && isPlaying ? (
                  <Pause className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
              </span>
            </div>

            {/* Cover + Title + Artist */}
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-[#1c1f26]">
                <ArtworkImage
                  src={track.albumImage}
                  alt={track.album}
                  className="h-full w-full"
                />
                {isCurrent && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/50 sm:hidden">
                    {isPlaying ? (
                      <Pause className="h-4 w-4 text-[#e2a45e] fill-current" />
                    ) : (
                      <Play className="h-4 w-4 text-[#e2a45e] fill-current" />
                    )}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <p
                  className={`truncate text-sm font-medium ${
                    isCurrent ? 'text-[#e2a45e]' : 'text-[#f3f2ee]'
                  }`}
                >
                  {track.name}
                </p>
                <div className="flex items-center gap-1.5 text-xs text-[#9b9a94] truncate">
                  <span className="truncate">{track.artists}</span>
                  {track.releaseYear && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums shrink-0">{track.releaseYear}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Album */}
            <div className="hidden md:block min-w-0">
              <p className="truncate text-xs text-[#9b9a94]">{track.album}</p>
            </div>

            {/* Duration */}
            <div className="hidden sm:block text-right font-mono text-xs tabular-nums text-[#9b9a94]">
              {formatDuration(track.durationMs)}
            </div>

            {/* Actions */}
            <div
              className="flex items-center justify-end gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => onToggleFavorite(track)}
                aria-label={isFav ? `Remove ${track.name} from saved` : `Save ${track.name}`}
                className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  isFav
                    ? 'text-[#e2a45e] hover:bg-[#1c1f26]'
                    : 'text-[#9b9a94] hover:text-[#f3f2ee] hover:bg-[#1c1f26]'
                }`}
              >
                <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
              </button>
              <a
                href={track.spotifyUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${track.name} on Spotify`}
                className="flex h-9 w-9 items-center justify-center rounded-md text-[#9b9a94] hover:text-[#f3f2ee] hover:bg-[#1c1f26] transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        );
      })}
    </div>
  );
}
