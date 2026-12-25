import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  AUTO_LANGUAGE,
  type AuthStatus,
  type InterpreterTurn,
  type LocalLanguage,
  type ShoppingProduct,
  type ShoppingSearchResponse,
} from '../types/music';
import { SetupNotice } from './SetupNotice';
import {
  YouTubeInterpreterConsole,
  type InterpreterActionPayload,
} from './YouTubeInterpreterConsole';

interface ShoppingSearchPageProps {
  authStatus: AuthStatus | null;
  selectedLanguage: LocalLanguage;
  onLanguageChange: (lang: LocalLanguage) => void;
  onAudioOutputChange: (deviceId: string, label: string | null) => void;
}

function getSafeFlipkartUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.hostname !== 'flipkart.com' && !parsed.hostname.endsWith('.flipkart.com')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function formatPrice(amount: number | null, currency = 'INR'): string | null {
  if (amount === null || !Number.isFinite(amount)) return null;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: currency || 'INR',
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `₹${Math.round(amount).toLocaleString('en-IN')}`;
  }
}

function SearchProductCard({ product }: { product: ShoppingProduct }) {
  const safeHref = getSafeFlipkartUrl(product.affiliateUrl);
  const priceLabel = formatPrice(product.price, product.currency);
  const mrpLabel = formatPrice(product.mrp, product.currency);
  const showMrp = product.mrp !== null && product.price !== null && product.mrp > product.price;

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] transition-colors hover:border-[#e2a45e]/55">
      <div className="relative aspect-square w-full overflow-hidden bg-[#f3f2ee]/95 p-4">
        {product.imageUrl ? (
          <img
            src={product.imageUrl}
            alt={product.title}
            loading="lazy"
            className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[#55544f]">
            <ShoppingBag className="h-10 w-10" />
          </div>
        )}
        {product.discountPercent && product.discountPercent > 0 && (
          <span className="absolute left-3 top-3 rounded bg-[#0e0f12] px-2 py-0.5 text-[11px] font-semibold text-[#e2a45e]">
            {product.discountPercent}% OFF
          </span>
        )}
        {!product.inStock && (
          <span className="absolute right-3 top-3 rounded bg-[#0e0f12]/90 px-2 py-0.5 text-[11px] font-medium text-[#c5c2ba]">
            Out of stock
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-4 p-4">
        <div className="space-y-1.5">
          {product.brand && (
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#e2a45e]">
              {product.brand}
            </p>
          )}
          <h3 className="text-sm font-medium leading-snug text-[#f3f2ee] line-clamp-2">
            {product.title}
          </h3>
          {product.description && (
            <p className="text-xs leading-relaxed text-[#9b9a94] line-clamp-2">
              {product.description}
            </p>
          )}
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-2">
            {priceLabel && (
              <span className="font-mono text-base font-semibold tabular-nums text-[#f3f2ee]">
                {priceLabel}
              </span>
            )}
            {showMrp && mrpLabel && (
              <span className="font-mono text-xs tabular-nums text-[#9b9a94] line-through">
                {mrpLabel}
              </span>
            )}
          </div>

          {safeHref ? (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#e2a45e] px-4 py-2.5 text-xs font-semibold text-[#0e0f12] transition-colors hover:bg-[#ebb474] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3f2ee]"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              Add to Bag
              <ExternalLink className="h-3 w-3 opacity-80" />
            </a>
          ) : (
            <span className="inline-flex w-full items-center justify-center rounded-lg border border-[rgba(243,242,238,0.12)] px-4 py-2.5 text-xs font-medium text-[#9b9a94]">
              Link unavailable
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

export function ShoppingSearchPage({
  authStatus,
  selectedLanguage,
  onLanguageChange,
  onAudioOutputChange,
}: ShoppingSearchPageProps) {
  const [interpreterLanguage, setInterpreterLanguage] = useState<LocalLanguage>(
    selectedLanguage || AUTO_LANGUAGE,
  );
  const [history, setHistory] = useState<InterpreterTurn[]>([]);

  const [queryInput, setQueryInput] = useState('');
  const [filterInput, setFilterInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [products, setProducts] = useState<ShoppingProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flipkartConfigured, setFlipkartConfigured] = useState<boolean>(
    authStatus?.flipkartConfigured ?? true,
  );
  const [filterApplied, setFilterApplied] = useState(false);

  const [lastCaptureMeta, setLastCaptureMeta] = useState<{
    transcript: string;
    wordCount: number;
    detectedLanguage: string;
    translationEngine: string;
    sttEngine: string;
  } | null>(null);

  const resultsSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (selectedLanguage) {
      setInterpreterLanguage(selectedLanguage);
    }
  }, [selectedLanguage]);

  useEffect(() => {
    if (typeof authStatus?.flipkartConfigured === 'boolean') {
      setFlipkartConfigured(authStatus.flipkartConfigured);
    }
  }, [authStatus?.flipkartConfigured]);

  const handleSearchFlipkart = useCallback(
    async (
      rawQuery: string,
      rawFilter = '',
      shouldScroll = false,
    ): Promise<{ products: ShoppingProduct[]; configured: boolean }> => {
      const q = rawQuery.trim();
      const filter = rawFilter.trim();
      if (!q) return { products: [], configured: flipkartConfigured };

      setQueryInput(q);
      setFilterInput(filter);
      setActiveQuery(q);
      setActiveFilter(filter);
      setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({ q, limit: '16' });
        if (filter) params.set('filter', filter);
        const resp = await fetch(`/api/shopping/search?${params.toString()}`);
        const data = (await resp.json()) as ShoppingSearchResponse;

        const isConfiguredNow =
          typeof data.configured === 'boolean' ? data.configured : flipkartConfigured;
        setFlipkartConfigured(isConfiguredNow);

        if (!resp.ok) {
          if (data.code === 'FLIPKART_NOT_CONFIGURED') {
            setProducts([]);
            setError(null);
            return { products: [], configured: false };
          }
          throw new Error(data.error || 'Could not search Flipkart products right now.');
        }

        const list = Array.isArray(data.products) ? data.products : [];
        setProducts(list);
        setFilterApplied(Boolean(data.filterApplied));

        if (shouldScroll && list.length > 0) {
          window.setTimeout(() => {
            resultsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 60);
        }
        return { products: list, configured: isConfiguredNow };
      } catch (err: any) {
        setError(err?.message || 'Unable to reach Flipkart search right now.');
        setProducts([]);
        return { products: [], configured: flipkartConfigured };
      } finally {
        setLoading(false);
      }
    },
    [flipkartConfigured],
  );

  const handleInterpreterAction = useCallback(
    async (payload: InterpreterActionPayload) => {
      const searchQuery = (payload.query || payload.transcript || '').trim();
      const filterKeywords = (payload.filterKeywords || '').trim();

      setLastCaptureMeta({
        transcript: payload.transcript || searchQuery,
        wordCount:
          payload.wordCount ??
          (payload.transcript || searchQuery).split(/\s+/).filter(Boolean).length,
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
        return 'No product search phrase was captured. Please try speaking again.';
      }

      const { products: found, configured } = await handleSearchFlipkart(
        searchQuery,
        filterKeywords,
        true,
      );
      if (!configured) {
        return 'Flipkart credentials are not configured yet. Please add them in Settings > Secrets.';
      }
      if (found.length === 0) {
        return `I could not find matching Flipkart products for ${searchQuery}. Try speaking a few more keywords.`;
      }
      return `Found ${found.length} matching Flipkart products for ${searchQuery}. They are displayed below.`;
    },
    [handleSearchFlipkart, interpreterLanguage.label],
  );

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryInput.trim()) return;
    handleSearchFlipkart(queryInput, filterInput, true);
  };

  const handleLanguageSelect = (lang: LocalLanguage) => {
    setInterpreterLanguage(lang);
    if (lang.code !== 'auto') {
      onLanguageChange(lang);
    }
  };

  return (
    <div className="space-y-8">
      {/* Title Frame */}
      <section className="rounded-2xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-6 sm:p-9 space-y-3">
        <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-[#e2a45e]">
          <Sparkles className="h-3.5 w-3.5" />
          SOUNDBOOM · FLIPKART VOICE &amp; TEXT SEARCH
        </p>
        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-[1.08] text-[#f3f2ee] max-w-4xl">
          Shop your favorite Flipkart Products using Voice Search !!!
        </h1>
        <p className="max-w-3xl text-sm sm:text-[15px] leading-relaxed text-[#9b9a94]">
          Use voice and text search to filter the products you want. Glimpse only through the products that you are interested in.
        </p>
      </section>

      {/* Text Search Dialog (Discover-style) directly below Title Frame */}
      <section className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-5 sm:p-6 space-y-3">
        <form onSubmit={handleManualSubmit} className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9b9a94]" />
              <input
                type="search"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Search Flipkart products, brands, artists, or models…"
                aria-label="Search Flipkart products"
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
              placeholder="Optional filter keywords (brand, color, size, model)…"
              aria-label="Optional Flipkart product filter"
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

      {/* Local Language Interpreter Voice-Enabled Search Dialog directly below Text Search */}
      <YouTubeInterpreterConsole
        hideHeader
        hideHistory
        sttEndpoint="/api/youtube/stt"
        interpretEndpoint="/api/shopping/interpret"
        includeAutoLanguage={false}
        allowCloudflareVoice
        inputId="interpreter-text-shopping-search"
        inputLabel={`Or type a Flipkart product search in ${interpreterLanguage.label}`}
        textPlaceholder="e.g. Sony Dolby Atmos soundbar, LG OLED TV, Arijit Singh printed t-shirt…"
        setupNoticeMessage="Enhanced multilingual speech capture, voice replies, and local-language product query translation are available when voice services are configured. Browser speech capture and direct Flipkart search work right away."
        authStatus={authStatus}
        selectedLanguage={interpreterLanguage}
        onLanguageChange={handleLanguageSelect}
        onTranscriptCaptured={(text) => setQueryInput(text)}
        currentTrack={null}
        onExecuteAction={handleInterpreterAction}
        onAudioOutputChange={onAudioOutputChange}
        history={history}
        onAddTurn={(turn) => setHistory((prev) => [turn, ...prev].slice(0, 20))}
        onClearHistory={() => setHistory([])}
      />

      {/* Flipkart Credentials Notice */}
      {!flipkartConfigured && (
        <SetupNotice
          title="Connect Flipkart Affiliate API"
          message="To search the live Flipkart product catalog and attach your affiliate ID to every Add to Bag link, configure your Flipkart Affiliate credentials below."
          missingSecrets={['FLIPKART_AFFILIATE_ID', 'FLIPKART_AFFILIATE_TOKEN']}
        />
      )}

      {/* Matching Flipkart Products Dashboard */}
      <section ref={resultsSectionRef} className="scroll-mt-24 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#f3f2ee]">
              {activeQuery
                ? `Matching Flipkart Products for “${activeQuery}”`
                : 'Flipkart Product Results'}
            </h2>
            <p className="mt-1 text-xs text-[#9b9a94]">
              {activeQuery
                ? `${products.length} ${products.length === 1 ? 'product' : 'products'} found${activeFilter ? (filterApplied ? ` · filtered by “${activeFilter}”` : ` · showing closest matches for “${activeFilter}”`) : ''} · Clicking Add to Bag opens the same product on Flipkart with your affiliate ID.`
                : 'Speak into the interpreter or enter a product search above to see matching Flipkart items here.'}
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
                setProducts([]);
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
            {error}
          </div>
        )}

        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c]"
              >
                <div className="aspect-square w-full animate-pulse bg-[#1c1f26]" />
                <div className="space-y-3 p-4">
                  <div className="h-3 w-1/3 animate-pulse rounded bg-[#1c1f26]" />
                  <div className="h-4 w-full animate-pulse rounded bg-[#1c1f26]" />
                  <div className="h-4 w-2/3 animate-pulse rounded bg-[#1c1f26]" />
                  <div className="h-9 w-full animate-pulse rounded-lg bg-[#1c1f26]" />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && products.length === 0 && (
          <div className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] px-6 py-14 text-center space-y-2">
            <ShoppingBag className="mx-auto h-8 w-8 text-[#e2a45e]/80" />
            <p className="font-display text-lg font-medium text-[#f3f2ee]">
              {activeQuery
                ? !flipkartConfigured
                  ? 'Flipkart credentials needed to fetch products'
                  : 'No matching Flipkart products found'
                : 'Ready for multilingual shopping search'}
            </p>
            <p className="mx-auto max-w-md text-sm text-[#9b9a94]">
              {activeQuery
                ? !flipkartConfigured
                  ? 'Add FLIPKART_AFFILIATE_ID and FLIPKART_AFFILIATE_TOKEN in Settings > Secrets, then run your search again.'
                  : 'Try broader product keywords, another brand name, or clear the optional filter.'
                : 'Speak naturally in Hindi, Marathi, Tamil, English, or any language — or type what you want above — to filter Flipkart products in seconds.'}
            </p>
          </div>
        )}

        {!loading && products.length > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {products.map((product) => (
              <SearchProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      {/* Recent Voice Search Instructions */}
      {history.length > 0 && (
        <section className="space-y-4 border-t border-[rgba(243,242,238,0.08)] pt-8">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-medium text-[#f3f2ee]">
              Recent Instructions
            </h2>
            <button
              type="button"
              onClick={() => setHistory([])}
              className="text-xs text-[#9b9a94] hover:text-[#f3f2ee] cursor-pointer"
            >
              Clear history
            </button>
          </div>

          <div className="divide-y divide-[rgba(243,242,238,0.06)] border-y border-[rgba(243,242,238,0.08)]">
            {history.map((turn) => (
              <div key={turn.id} className="py-4 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9b9a94]">
                  <span className="font-mono tabular-nums">{turn.timestamp}</span>
                  <span aria-hidden="true">·</span>
                  <span>{turn.languageName}</span>
                  {turn.query && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Query: {turn.query}</span>
                    </>
                  )}
                </div>
                <p className="text-sm text-[#c5c2ba]">“{turn.transcript}”</p>
                <p className="text-sm font-medium text-[#f3f2ee]">{turn.responseText}</p>
                {turn.englishTranslation && turn.englishTranslation !== turn.responseText && (
                  <p className="text-xs text-[#9b9a94]">{turn.englishTranslation}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
