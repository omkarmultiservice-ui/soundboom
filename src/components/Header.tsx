import { useEffect, useRef, useState } from 'react';
import { LogOut } from 'lucide-react';
import type { AppView, AuthStatus } from '../types/music';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  authStatus: AuthStatus | null;
  onAuthChanged: () => void;
  onShowSetupError: (message: string) => void;
  canAccessAllPages: boolean;
  isLoggedIn: boolean;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'discover', label: 'Discover' },
  { id: 'devotional', label: 'Devotional & Old Marathi' },
  { id: 'concerts', label: 'Live Concerts' },
  { id: 'youtube', label: 'Youtube Search' },
  { id: 'shopping-search', label: 'Shopping Search' },
  { id: 'genres', label: 'Genres' },
  { id: 'popular', label: 'Popular' },
  { id: 'library', label: 'Library' },
  { id: 'profile', label: 'My Profile' },
];

export function Header({
  activeView,
  onNavigate,
  authStatus,
  onAuthChanged,
  onShowSetupError,
  canAccessAllPages,
  isLoggedIn,
}: HeaderProps) {
  const [connecting, setConnecting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        onAuthChanged();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        onShowSetupError(event.data?.error || 'Spotify authentication failed.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onAuthChanged, onShowSetupError]);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleConnect = async () => {
    setConnecting(true);
    try {
      const resp = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await resp.json()) as { url?: string; redirectUri?: string; error?: string };
      if (!resp.ok || !data.url) {
        setConnecting(false);
        onShowSetupError(
          data.error ||
            'Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Settings > Secrets to connect Spotify.',
        );
        return;
      }

      // Spotify cookies belong to the exact callback host. If the app is open
      // on a Vercel preview URL while OAuth redirects to the production host,
      // the preview cannot read the session cookie and postMessage is rejected.
      // Move the user to the canonical callback origin before starting OAuth.
      if (data.redirectUri) {
        const callbackOrigin = new URL(data.redirectUri).origin;
        if (callbackOrigin !== window.location.origin) {
          setConnecting(false);
          onShowSetupError('Opening the official SoundRemix address so Spotify can connect to the same website session.');
          window.location.assign(callbackOrigin);
          return;
        }
      }

      const popup = window.open(data.url, 'spotify_oauth_popup', 'width=560,height=700');
      if (!popup) {
        setConnecting(false);
        onShowSetupError('Please allow popups for this site to connect your Spotify account.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        onAuthChanged();
      }, 600);
    } catch {
      setConnecting(false);
      onShowSetupError('Unable to reach the server to start Spotify sign-in.');
    }
  };

  const handleLogout = async () => {
    setMenuOpen(false);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      onAuthChanged();
    }
  };

  return (
    <header className="sticky top-0 z-30 h-16 border-b border-[rgba(243,242,238,0.08)] bg-[#0e0f12]/90 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1360px] items-center justify-between gap-4 lg:gap-8 px-5 sm:px-8">
        {/* Zone 1: Single wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center gap-2.5 font-display text-xl font-semibold tracking-tight text-[#f3f2ee] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2a45e] rounded-sm"
        >
          <img src="/soundboom-mic-logo.svg" alt="" aria-hidden="true" className="h-9 w-9 shrink-0 object-contain" />
          <span>SoundBox</span>
        </button>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex h-full items-center gap-4 lg:gap-6 text-sm font-medium overflow-x-auto"
        >
          {NAV_ITEMS.filter((item) => item.id === 'profile' ? isLoggedIn : canAccessAllPages || ['home', 'concerts', 'devotional'].includes(item.id)).map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative flex h-full items-center whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2a45e] rounded-sm ${
                  isActive ? 'text-[#f3f2ee]' : 'text-[#9b9a94] hover:text-[#f3f2ee]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#e2a45e]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="relative shrink-0 mr-36 sm:mr-40" ref={menuRef}>
          {authStatus?.connected ? (
            <>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="flex items-center gap-2.5 rounded-lg border border-[rgba(243,242,238,0.14)] bg-[#15171c] px-4 py-2 text-xs font-medium text-[#f3f2ee] hover:border-[rgba(243,242,238,0.28)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="max-w-[140px] truncate">{authStatus.profile?.displayName || 'Spotify connected'}</span>
              </button>
              {menuOpen && (
                <div className="absolute right-0 mt-2 w-48 rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#15171c] p-1.5 shadow-xl">
                  <div className="px-3 py-2 text-xs text-[#9b9a94] border-b border-[rgba(243,242,238,0.08)]">
                    Spotify {authStatus.profile?.product || 'account'}
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="mt-1 flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-[#f3f2ee] hover:bg-[#1c1f26] transition-colors cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5 text-[#9b9a94]" />
                    Disconnect
                  </button>
                </div>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={handleConnect}
              disabled={connecting}
              className="rounded-lg bg-[#e2a45e] px-4 py-2 text-xs font-semibold text-[#0e0f12] hover:bg-[#ebb474] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3f2ee]"
            >
              {connecting ? 'Connecting…' : 'Connect Spotify'}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
