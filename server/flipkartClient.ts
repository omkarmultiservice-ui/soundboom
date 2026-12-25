export interface FlipkartProductDTO {
  id: string;
  title: string;
  description: string;
  brand: string;
  imageUrl: string | null;
  price: number | null;
  mrp: number | null;
  currency: string;
  discountPercent: number | null;
  inStock: boolean;
  categoryPath: string;
  affiliateUrl: string;
  sourceQuery: string;
}

const FLIPKART_SEARCH_ENDPOINT = 'https://affiliate-api.flipkart.net/affiliate/1.0/search.json';

function getAffiliateCredentials(): { affiliateId: string; affiliateToken: string } {
  return {
    affiliateId: (process.env['FLIPKART_AFFILIATE_ID'] || '').trim(),
    affiliateToken: (process.env['FLIPKART_AFFILIATE_TOKEN'] || '').trim(),
  };
}

export function isFlipkartConfigured(): boolean {
  const { affiliateId, affiliateToken } = getAffiliateCredentials();
  return Boolean(affiliateId && affiliateToken);
}

function isAllowedFlipkartHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'flipkart.com' || host.endsWith('.flipkart.com');
}

function isAllowedFlipkartImageHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'flixcart.com' ||
    host.endsWith('.flixcart.com') ||
    host === 'fkcdn.com' ||
    host.endsWith('.fkcdn.com') ||
    host === 'flipkart.com' ||
    host.endsWith('.flipkart.com')
  );
}

function buildAffiliateProductUrl(rawUrl: unknown, productId: string, affiliateId: string): string | null {
  let candidate: URL | null = null;

  if (typeof rawUrl === 'string' && rawUrl.trim()) {
    try {
      const parsed = new URL(rawUrl.trim());
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && isAllowedFlipkartHost(parsed.hostname)) {
        parsed.protocol = 'https:';
        candidate = parsed;
      }
    } catch {
      candidate = null;
    }
  }

  if (!candidate && productId) {
    const fallback = new URL('https://www.flipkart.com/search');
    fallback.searchParams.set('q', productId);
    candidate = fallback;
  }

  if (!candidate) return null;

  // Always attach the configured Flipkart Affiliate ID on every outbound product link.
  if (affiliateId) {
    candidate.searchParams.set('affid', affiliateId);
    if (!candidate.searchParams.has('affExtParam1')) {
      candidate.searchParams.set('affExtParam1', 'soundbox');
    }
  }

  return candidate.toString();
}

function sanitizeImageUrl(imageUrls: Record<string, string> | undefined): string | null {
  if (!imageUrls || typeof imageUrls !== 'object') return null;
  const preferredKeys = ['400x400', '800x800', '200x200', 'unknown'];
  const candidates = [
    ...preferredKeys.map((k) => imageUrls[k]),
    ...Object.values(imageUrls),
  ];

  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    try {
      const parsed = new URL(raw.trim());
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && isAllowedFlipkartImageHost(parsed.hostname)) {
        parsed.protocol = 'https:';
        return parsed.toString();
      }
    } catch {
      continue;
    }
  }
  return null;
}

function extractMoney(node: unknown): { amount: number | null; currency: string } {
  if (!node || typeof node !== 'object') return { amount: null, currency: 'INR' };
  const record = node as { amount?: unknown; currency?: unknown };
  const amount = typeof record.amount === 'number' && Number.isFinite(record.amount) ? record.amount : null;
  const currency = typeof record.currency === 'string' && record.currency.trim() ? record.currency.trim() : 'INR';
  return { amount, currency };
}

function normalizeFlipkartProduct(raw: any, affiliateId: string, sourceQuery: string): FlipkartProductDTO | null {
  const base = raw?.productBaseInfoV1 || raw?.productBaseInfo;
  if (!base || typeof base !== 'object') return null;

  const productId = typeof base.productId === 'string' ? base.productId.trim() : '';
  const title = typeof base.title === 'string' ? base.title.trim() : '';
  if (!productId || !title) return null;

  const affiliateUrl = buildAffiliateProductUrl(base.productUrl, productId, affiliateId);
  if (!affiliateUrl) return null;

  const mrpInfo = extractMoney(base.maximumRetailPrice);
  const sellingInfo = extractMoney(base.flipkartSellingPrice);
  const specialInfo = extractMoney(base.flipkartSpecialPrice);

  const effectivePrice = specialInfo.amount ?? sellingInfo.amount ?? mrpInfo.amount;
  const currency = specialInfo.amount !== null
    ? specialInfo.currency
    : sellingInfo.amount !== null
      ? sellingInfo.currency
      : mrpInfo.currency;

  let discountPercent: number | null = null;
  if (typeof base.discountPercentage === 'number' && Number.isFinite(base.discountPercentage) && base.discountPercentage > 0) {
    discountPercent = Math.round(base.discountPercentage);
  } else if (mrpInfo.amount && effectivePrice && mrpInfo.amount > effectivePrice) {
    discountPercent = Math.round(((mrpInfo.amount - effectivePrice) / mrpInfo.amount) * 100);
  }

  return {
    id: productId,
    title,
    description: typeof base.productDescription === 'string' ? base.productDescription.trim().slice(0, 260) : '',
    brand: typeof base.productBrand === 'string' ? base.productBrand.trim() : '',
    imageUrl: sanitizeImageUrl(base.imageUrls),
    price: effectivePrice,
    mrp: mrpInfo.amount,
    currency,
    discountPercent,
    inStock: base.inStock !== false,
    categoryPath: typeof base.categoryPath === 'string' ? base.categoryPath.trim() : '',
    affiliateUrl,
    sourceQuery,
  };
}

async function queryFlipkartSearch(
  query: string,
  resultCount: number,
  affiliateId: string,
  affiliateToken: string,
): Promise<FlipkartProductDTO[]> {
  const safeCount = Math.min(Math.max(Math.floor(resultCount), 1), 10);
  const url = new URL(FLIPKART_SEARCH_ENDPOINT);
  url.searchParams.set('query', query);
  url.searchParams.set('resultCount', String(safeCount));

  const resp = await fetch(url.toString(), {
    headers: {
      'Fk-Affiliate-Id': affiliateId,
      'Fk-Affiliate-Token': affiliateToken,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(12000),
  });

  if (!resp.ok) {
    throw new Error(`Flipkart API returned HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as { products?: any[]; productInfoList?: any[] };
  const list = Array.isArray(data?.products)
    ? data.products
    : Array.isArray(data?.productInfoList)
      ? data.productInfoList
      : [];

  return list
    .map((item) => normalizeFlipkartProduct(item, affiliateId, query))
    .filter((item): item is FlipkartProductDTO => item !== null);
}

export interface FlipkartSearchResponse {
  configured: boolean;
  affiliateAttached: boolean;
  query: string;
  filter: string;
  effectiveQuery: string;
  filterApplied: boolean;
  total: number;
  products: FlipkartProductDTO[];
  error?: string;
  code?: string;
}

function tokenizeTerms(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[\s,;|/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

export async function searchFlipkartProducts(
  query: string,
  options: { filter?: string; limit?: number } = {},
): Promise<FlipkartSearchResponse> {
  const cleanQuery = query.trim().slice(0, 220);
  const cleanFilter = (options.filter || '').trim().slice(0, 120);
  const safeLimit = Math.min(Math.max(Math.floor(options.limit || 16), 1), 24);

  const seenTokens = new Set<string>();
  const effectiveParts: string[] = [];
  for (const token of `${cleanQuery} ${cleanFilter}`.split(/\s+/)) {
    const trimmed = token.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seenTokens.has(key)) continue;
    seenTokens.add(key);
    effectiveParts.push(trimmed);
  }
  const effectiveQuery = effectiveParts.join(' ');

  const { affiliateId, affiliateToken } = getAffiliateCredentials();
  if (!affiliateId || !affiliateToken) {
    return {
      configured: false,
      affiliateAttached: false,
      query: cleanQuery,
      filter: cleanFilter,
      effectiveQuery,
      filterApplied: false,
      total: 0,
      products: [],
      code: 'FLIPKART_NOT_CONFIGURED',
      error: 'FLIPKART_AFFILIATE_ID and FLIPKART_AFFILIATE_TOKEN must be configured in Settings > Secrets to search live Flipkart products.',
    };
  }

  if (!cleanQuery) {
    return {
      configured: true,
      affiliateAttached: true,
      query: '',
      filter: cleanFilter,
      effectiveQuery: '',
      filterApplied: false,
      total: 0,
      products: [],
    };
  }

  const queriesToRun = Array.from(
    new Set(
      [effectiveQuery, cleanFilter ? cleanQuery : ''].filter((q) => Boolean(q.trim())),
    ),
  );

  const settled = await Promise.allSettled(
    queriesToRun.map((q) => queryFlipkartSearch(q, 10, affiliateId, affiliateToken)),
  );

  const seenIds = new Set<string>();
  const rawProducts: FlipkartProductDTO[] = [];
  let firstError: string | null = null;

  for (const result of settled) {
    if (result.status === 'fulfilled') {
      for (const product of result.value) {
        if (seenIds.has(product.id)) continue;
        seenIds.add(product.id);
        rawProducts.push(product);
      }
    } else if (!firstError) {
      firstError = String(result.reason?.message || result.reason || 'Flipkart search failed');
    }
  }

  if (rawProducts.length === 0 && firstError) {
    throw new Error(firstError);
  }

  const queryTerms = tokenizeTerms(cleanQuery);
  const filterTerms = tokenizeTerms(cleanFilter);

  const scored = rawProducts.map((product) => {
    const haystack = `${product.title} ${product.brand} ${product.description} ${product.categoryPath}`.toLowerCase();
    let score = 0;
    for (const term of queryTerms) {
      if (haystack.includes(term)) score += 1;
    }
    let filterHits = 0;
    for (const term of filterTerms) {
      if (haystack.includes(term)) {
        score += 3;
        filterHits += 1;
      }
    }
    return { product, score, filterHits };
  });

  let finalProducts: FlipkartProductDTO[];
  let filterApplied = false;

  if (filterTerms.length > 0) {
    const strictMatches = scored
      .filter((item) => item.filterHits > 0)
      .sort(
        (a, b) =>
          Number(b.product.inStock) - Number(a.product.inStock) ||
          b.filterHits - a.filterHits ||
          b.score - a.score,
      )
      .map((item) => item.product);

    if (strictMatches.length > 0) {
      finalProducts = strictMatches;
      filterApplied = true;
    } else {
      finalProducts = scored
        .sort(
          (a, b) =>
            Number(b.product.inStock) - Number(a.product.inStock) ||
            b.score - a.score,
        )
        .map((item) => item.product);
    }
  } else {
    finalProducts = scored
      .sort(
        (a, b) =>
          Number(b.product.inStock) - Number(a.product.inStock) ||
          b.score - a.score,
      )
      .map((item) => item.product);
  }

  const limited = finalProducts.slice(0, safeLimit);

  return {
    configured: true,
    affiliateAttached: true,
    query: cleanQuery,
    filter: cleanFilter,
    effectiveQuery,
    filterApplied,
    total: limited.length,
    products: limited,
  };
}

