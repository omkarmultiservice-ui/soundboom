import { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ExternalLink,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Tv,
  Headphones,
  Shirt,
} from 'lucide-react';
import { SetupNotice } from './SetupNotice';
import type { ShoppingCatalogResponse, ShoppingCategory, ShoppingProduct } from '../types/music';

const CATEGORY_ICONS: Record<ShoppingCategory['id'], typeof Shirt> = {
  fashion: Shirt,
  electronics: Headphones,
  tvs: Tv,
};

function getSafeExternalUrl(rawUrl: string): string | null {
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

function ProductCard({ product }: { product: ShoppingProduct }) {
  const safeHref = getSafeExternalUrl(product.affiliateUrl);
  const priceLabel = formatPrice(product.price, product.currency);
  const mrpLabel = formatPrice(product.mrp, product.currency);
  const showMrp = product.mrp !== null && product.price !== null && product.mrp > product.price;

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] transition-colors hover:border-[#e2a45e]/50">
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
          <h4 className="text-sm font-medium leading-snug text-[#f3f2ee] line-clamp-2">
            {product.title}
          </h4>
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

function ProductSkeletonGrid() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, idx) => (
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
  );
}

export function ShoppingPage() {
  const [catalog, setCatalog] = useState<ShoppingCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCategoryId, setActiveCategoryId] = useState<ShoppingCategory['id']>('fashion');
  const [expandedCategories, setExpandedCategories] = useState<Record<ShoppingCategory['id'], boolean>>({
    fashion: true,
    electronics: true,
    tvs: true,
  });

  const toggleCategory = (categoryId: ShoppingCategory['id']) => {
    setExpandedCategories((prev) => ({
      ...prev,
      [categoryId]: !prev[categoryId],
    }));
  };

  const loadProducts = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const url = refresh ? '/api/shopping/products?refresh=1' : '/api/shopping/products';
      const resp = await fetch(url);
      const data = (await resp.json()) as ShoppingCatalogResponse;
      setCatalog(data);
      if (!resp.ok && data.code !== 'FLIPKART_NOT_CONFIGURED') {
        setError(data.error || 'Could not load Flipkart products right now.');
      }
    } catch {
      setError('Unable to reach the server to fetch Flipkart products.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadProducts(false);
  }, [loadProducts]);

  const jumpToCategory = (categoryId: ShoppingCategory['id']) => {
    setActiveCategoryId(categoryId);
    setExpandedCategories((prev) => ({ ...prev, [categoryId]: true }));
    window.setTimeout(() => {
      const el = document.getElementById(`shopping-category-${categoryId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 30);
  };

  const categories = catalog?.categories || [];
  const isConfigured = catalog ? catalog.configured : true;

  return (
    <div className="space-y-10">
      {/* Header */}
      <section className="space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-[#e2a45e]">
              <Sparkles className="h-3.5 w-3.5" />
              SOUNDBOOM · FLIPKART STOREFRONT
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#f3f2ee]">
              Shopping
            </h1>
            <p className="max-w-2xl text-sm text-[#9b9a94]">
              Discover the latest concert fashion, music-inspired apparel, smart audio electronics, and large OLED TVs pulled live from Flipkart. Clicking Add to Bag opens the same product directly on Flipkart.
            </p>
          </div>

          <button
            type="button"
            onClick={() => loadProducts(true)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-2 self-start rounded-lg border border-[rgba(243,242,238,0.14)] bg-[#15171c] px-4 py-2.5 text-xs font-medium text-[#f3f2ee] transition-colors hover:border-[#e2a45e]/60 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing…' : 'Refresh latest products'}
          </button>
        </div>

        {/* All Categories in bold font at the top */}
        <nav
          aria-label="Shopping categories"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-3"
        >
          {(categories.length > 0
            ? categories
            : ([
                { id: 'fashion', title: 'Fashion (Men, Women & Kids)' },
                { id: 'electronics', title: 'Electronics & Accessories' },
                { id: 'tvs', title: 'TVs & Appliances' },
              ] as Array<{ id: ShoppingCategory['id']; title: string }>)
          ).map((cat) => {
            const Icon = CATEGORY_ICONS[cat.id];
            const isActive = activeCategoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => jumpToCategory(cat.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2a45e] ${
                  isActive
                    ? 'bg-[#e2a45e] text-[#0e0f12]'
                    : 'border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] text-[#f3f2ee] hover:border-[#e2a45e]/60'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="font-bold">{cat.title}</span>
              </button>
            );
          })}
        </nav>
      </section>

      {/* Configuration notice when Flipkart secrets are not set */}
      {!loading && !isConfigured && (
        <SetupNotice
          title="Connect Flipkart Affiliate API"
          message="To load live products and attach your affiliate tracking ID to every Add to Bag link, add your Flipkart Affiliate credentials below and click Refresh latest products."
          missingSecrets={['FLIPKART_AFFILIATE_ID', 'FLIPKART_AFFILIATE_TOKEN']}
        />
      )}

      {error && (
        <div className="rounded-xl border border-[#e2a45e]/30 bg-[#171614] p-4 text-sm text-[#e2a45e]">
          {error}
        </div>
      )}

      {catalog?.warnings && catalog.warnings.length > 0 && (
        <div className="rounded-xl border border-[rgba(243,242,238,0.1)] bg-[#15171c] p-4 text-xs text-[#9b9a94]">
          Some Flipkart queries could not be loaded right now. Try refreshing in a moment.
        </div>
      )}

      {/* Initial loading state */}
      {loading && (
        <div className="space-y-10">
          <div className="space-y-4">
            <div className="h-7 w-72 animate-pulse rounded bg-[#1c1f26]" />
            <ProductSkeletonGrid />
          </div>
          <div className="space-y-4">
            <div className="h-7 w-64 animate-pulse rounded bg-[#1c1f26]" />
            <ProductSkeletonGrid />
          </div>
        </div>
      )}

      {/* Collapsible Category Panels */}
      {!loading && (
        <div className="space-y-6">
          {categories.map((category) => {
            const Icon = CATEGORY_ICONS[category.id];
            const isExpanded = expandedCategories[category.id] ?? true;
            const panelId = `shopping-panel-${category.id}`;

            return (
              <section
                key={category.id}
                id={`shopping-category-${category.id}`}
                className="scroll-mt-24 overflow-hidden rounded-2xl border border-[rgba(243,242,238,0.1)] bg-[#15171c]/60"
              >
                <button
                  type="button"
                  onClick={() => toggleCategory(category.id)}
                  aria-expanded={isExpanded}
                  aria-controls={panelId}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5 text-left transition-colors hover:bg-[#1c1f26]/70 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#e2a45e]"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Icon className="h-5 w-5 shrink-0 text-[#e2a45e]" />
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-[#f3f2ee]">
                        {category.title}
                      </h2>
                      {isConfigured && (
                        <span className="rounded bg-[#0e0f12] px-2 py-0.5 font-mono text-xs tabular-nums text-[#9b9a94]">
                          {category.totalProducts} {category.totalProducts === 1 ? 'item' : 'items'}
                        </span>
                      )}
                    </div>
                    <p className="max-w-2xl text-xs sm:text-sm text-[#9b9a94]">
                      {category.subtitle}
                    </p>
                  </div>

                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] text-[#f3f2ee] transition-colors hover:border-[#e2a45e]/60"
                  >
                    <ChevronDown
                      className={`h-5 w-5 transition-transform duration-200 ${
                        isExpanded ? 'rotate-180 text-[#e2a45e]' : 'rotate-0 text-[#9b9a94]'
                      }`}
                    />
                  </span>
                </button>

                {isExpanded && (
                  <div
                    id={panelId}
                    className="space-y-8 border-t border-[rgba(243,242,238,0.08)] px-5 py-6 sm:px-6"
                  >
                    {category.sections.map((section) => (
                      <div key={section.id} className="space-y-4">
                        <div className="space-y-1">
                          <h3 className="font-display text-lg font-semibold text-[#f3f2ee]">
                            {section.title}
                          </h3>
                          <p className="text-xs text-[#9b9a94]">{section.description}</p>
                        </div>

                        {section.products.length > 0 ? (
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            {section.products.map((product) => (
                              <ProductCard key={product.id} product={product} />
                            ))}
                          </div>
                        ) : (
                          <div className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#0e0f12] p-6 text-sm text-[#9b9a94]">
                            {!isConfigured
                              ? 'Live Flipkart items will appear here once FLIPKART_AFFILIATE_ID and FLIPKART_AFFILIATE_TOKEN are set.'
                              : section.error
                                ? `Could not load this section from Flipkart (${section.error}).`
                                : 'No matching Flipkart products were returned for this section right now.'}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
