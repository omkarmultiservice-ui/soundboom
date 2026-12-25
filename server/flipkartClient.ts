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

export interface ShoppingSubSectionDTO {
  id: string;
  title: string;
  description: string;
  products: FlipkartProductDTO[];
  error?: string;
}

export interface ShoppingCategoryDTO {
  id: 'fashion' | 'electronics' | 'tvs';
  title: string;
  subtitle: string;
  sections: ShoppingSubSectionDTO[];
  totalProducts: number;
}

export interface ShoppingCatalogResponse {
  configured: boolean;
  fetchedAt: string;
  affiliateAttached: boolean;
  categories: ShoppingCategoryDTO[];
  warnings?: string[];
  error?: string;
  code?: string;
}

interface SubSectionConfig {
  id: string;
  title: string;
  description: string;
  queries: Array<{ term: string; resultCount: number }>;
}

interface CategoryConfig {
  id: 'fashion' | 'electronics' | 'tvs';
  title: string;
  subtitle: string;
  sections: SubSectionConfig[];
}

const FLIPKART_SEARCH_ENDPOINT = 'https://affiliate-api.flipkart.net/affiliate/1.0/search.json';
const CACHE_TTL_MS = 2 * 60 * 1000;

const SHOPPING_CATEGORIES: CategoryConfig[] = [
  {
    id: 'fashion',
    title: 'Fashion (Men, Women & Kids)',
    subtitle: 'Live concert merchandise, rock performer prints, music-logo apparel, and stylish tees & pants for all ages.',
    sections: [
      {
        id: 'concert-performer-tees',
        title: 'Live Concert & Performer Printed T-Shirts',
        description: 'Rock concert tees, Indian stars (Badshah, Arijit Singh, A. R. Rahman), and international artists (Justin Bieber, Taylor Swift, Ed Sheeran, Pitbull, Enrique).',
        queries: [
          { term: 'concert printed t-shirt', resultCount: 4 },
          { term: 'rock band printed t-shirt', resultCount: 4 },
          { term: 'Badshah printed t-shirt', resultCount: 3 },
          { term: 'Arijit Singh printed t-shirt', resultCount: 3 },
          { term: 'AR Rahman printed t-shirt', resultCount: 3 },
          { term: 'Justin Bieber printed t-shirt', resultCount: 3 },
          { term: 'Taylor Swift printed t-shirt', resultCount: 3 },
          { term: 'Ed Sheeran printed t-shirt', resultCount: 3 },
          { term: 'Pitbull printed t-shirt', resultCount: 3 },
          { term: 'Enrique Iglesias printed t-shirt', resultCount: 3 },
        ],
      },
      {
        id: 'music-logo-dj-tees',
        title: 'Music Logo, DJ & Sound Wave T-Shirts',
        description: 'Graphic tees with music logos, DJ decks, headphones, and equalizer sound wave prints.',
        queries: [
          { term: 'music logo printed t-shirt', resultCount: 5 },
          { term: 'DJ sound wave t-shirt', resultCount: 5 },
        ],
      },
      {
        id: 'tees-and-pants',
        title: 'T-Shirts & Stylish Pants (Men, Women, Teenage Boys & Girls)',
        description: 'Everyday concert-ready t-shirts, cargos, joggers, and stylish pants for men, women, and teens.',
        queries: [
          { term: 'men women graphic t-shirt', resultCount: 4 },
          { term: 'men women stylish cargo pants', resultCount: 4 },
          { term: 'teenage boys girls stylish t-shirt pants', resultCount: 4 },
        ],
      },
    ],
  },
  {
    id: 'electronics',
    title: 'Electronics & Accessories',
    subtitle: 'Audio gear, wearables, and ambient lighting for an immersive music and concert setup.',
    sections: [
      {
        id: 'audio-wearables-leds',
        title: 'Headphones, Earbuds, Smart Glasses & Smart LEDs',
        description: 'High-clarity listening gear alongside smart glasses and rhythm-ready smart LED lighting.',
        queries: [
          { term: 'wireless headphones', resultCount: 4 },
          { term: 'bluetooth earbuds', resultCount: 4 },
          { term: 'smart glasses', resultCount: 4 },
          { term: 'smart LED lights', resultCount: 4 },
        ],
      },
    ],
  },
  {
    id: 'tvs',
    title: 'TVs & Appliances',
    subtitle: 'Large-screen OLED TVs, Dolby Atmos soundbars, speakers, and multi-channel music systems for cinema-grade live concert nights at home.',
    sections: [
      {
        id: 'oled-concert-tvs',
        title: 'Large OLED TVs (LG & Samsung)',
        description: 'Deep contrast and expansive soundscapes from leading LG and Samsung OLED TVs.',
        queries: [
          { term: 'LG OLED TV', resultCount: 6 },
          { term: 'Samsung OLED TV', resultCount: 6 },
        ],
      },
      {
        id: 'music-systems-dolby-speakers',
        title: 'Music Systems, Dolby Atmos & Speakers (5.1 / 3.1 Channel)',
        description: 'Home theatres, Dolby Atmos soundbars, speakers, and 5-in-1 / 3-in-1 channel music systems from JBL, Bose, Samsung, LG, and Sony.',
        queries: [
          { term: 'Dolby Atmos soundbar Sony Samsung LG', resultCount: 4 },
          { term: 'JBL home theatre speaker system', resultCount: 4 },
          { term: 'Bose Dolby Atmos soundbar speaker', resultCount: 4 },
          { term: '5.1 channel home theatre music system', resultCount: 4 },
          { term: '3.1 channel soundbar music system', resultCount: 4 },
          { term: 'Sony LG Samsung music system speakers', resultCount: 4 },
        ],
      },
    ],
  },
];

let cachedCatalog: { expiresAt: number; payload: ShoppingCatalogResponse } | null = null;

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

export function getShoppingCategoryBlueprints(): ShoppingCategoryDTO[] {
  return SHOPPING_CATEGORIES.map((category) => ({
    id: category.id,
    title: category.title,
    subtitle: category.subtitle,
    sections: category.sections.map((section) => ({
      id: section.id,
      title: section.title,
      description: section.description,
      products: [],
    })),
    totalProducts: 0,
  }));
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

export async function fetchFlipkartShoppingCatalog(
  options: { refresh?: boolean; category?: string } = {},
): Promise<ShoppingCatalogResponse> {
  const { affiliateId, affiliateToken } = getAffiliateCredentials();

  if (!affiliateId || !affiliateToken) {
    return {
      configured: false,
      fetchedAt: new Date().toISOString(),
      affiliateAttached: false,
      categories: getShoppingCategoryBlueprints(),
      code: 'FLIPKART_NOT_CONFIGURED',
      error: 'FLIPKART_AFFILIATE_ID and FLIPKART_AFFILIATE_TOKEN must be configured in Settings > Secrets to load live Flipkart products.',
    };
  }

  const requestedCategory = (options.category || '').trim().toLowerCase();
  const useCache = !options.refresh && !requestedCategory;
  if (useCache && cachedCatalog && cachedCatalog.expiresAt > Date.now()) {
    return cachedCatalog.payload;
  }

  const selectedCategories = requestedCategory
    ? SHOPPING_CATEGORIES.filter((cat) => cat.id === requestedCategory)
    : SHOPPING_CATEGORIES;

  const warnings: string[] = [];

  const categories = await Promise.all(
    selectedCategories.map(async (catConfig): Promise<ShoppingCategoryDTO> => {
      const seenCategoryIds = new Set<string>();

      const sections = await Promise.all(
        catConfig.sections.map(async (secConfig): Promise<ShoppingSubSectionDTO> => {
          const settled = await Promise.allSettled(
            secConfig.queries.map((q) =>
              queryFlipkartSearch(q.term, q.resultCount, affiliateId, affiliateToken),
            ),
          );

          const products: FlipkartProductDTO[] = [];
          const sectionErrors: string[] = [];

          for (const result of settled) {
            if (result.status === 'fulfilled') {
              for (const product of result.value) {
                if (seenCategoryIds.has(product.id)) continue;
                seenCategoryIds.add(product.id);
                products.push(product);
              }
            } else {
              sectionErrors.push(String(result.reason?.message || result.reason || 'Flipkart query failed'));
            }
          }

          // Prioritize in-stock products while preserving query order within stock groups.
          products.sort((a, b) => Number(b.inStock) - Number(a.inStock));

          let sectionError: string | undefined;
          if (products.length === 0 && sectionErrors.length > 0) {
            sectionError = sectionErrors[0];
            warnings.push(`${secConfig.title}: ${sectionErrors[0]}`);
          } else if (sectionErrors.length > 0) {
            warnings.push(`Some results in ${secConfig.title} could not be refreshed.`);
          }

          return {
            id: secConfig.id,
            title: secConfig.title,
            description: secConfig.description,
            products,
            ...(sectionError ? { error: sectionError } : {}),
          };
        }),
      );

      const totalProducts = sections.reduce((sum, sec) => sum + sec.products.length, 0);

      return {
        id: catConfig.id,
        title: catConfig.title,
        subtitle: catConfig.subtitle,
        sections,
        totalProducts,
      };
    }),
  );

  const payload: ShoppingCatalogResponse = {
    configured: true,
    fetchedAt: new Date().toISOString(),
    affiliateAttached: true,
    categories,
    ...(warnings.length > 0 ? { warnings: Array.from(new Set(warnings)) } : {}),
  };

  if (!requestedCategory && categories.some((c) => c.totalProducts > 0)) {
    cachedCatalog = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      payload,
    };
  }

  return payload;
}
