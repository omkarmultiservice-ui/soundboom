export interface YouTubeVideoDTO {
  id: string;
  title: string;
  channel: string;
  channelUrl: string;
  duration: string;
  views: string;
  publishedTime: string;
  description: string;
  thumbnail: string;
  url: string;
  embedUrl: string;
  matchScore: number;
}

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ALLOWED_THUMB_HOSTS = new Set(['i.ytimg.com', 'i9.ytimg.com', 'img.youtube.com', 'yt3.ggpht.com']);

export function isValidYouTubeVideoId(value: unknown): value is string {
  return typeof value === 'string' && VIDEO_ID_RE.test(value);
}

export function isYouTubeApiConfigured(): boolean {
  return Boolean(process.env['YOUTUBE_API_KEY']?.trim());
}

function sanitizeThumbnailUrl(rawUrl: unknown, videoId: string): string {
  if (typeof rawUrl === 'string') {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' && ALLOWED_THUMB_HOSTS.has(parsed.hostname)) {
        return parsed.toString();
      }
    } catch {
      // Fall through to canonical thumbnail URL
    }
  }
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function buildYouTubeVideoUrls(videoId: string) {
  return {
    url: `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: `https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1&enablejsapi=1&playsinline=1&cc_load_policy=0`,
  };
}

function readRunsText(node: any): string {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) {
    return node.runs
      .map((run: any) => (typeof run?.text === 'string' ? run.text : ''))
      .join('')
      .trim();
  }
  return '';
}

function extractVideoRenderers(node: any, out: any[], depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 12) return;
  if (node.videoRenderer && typeof node.videoRenderer === 'object') {
    out.push(node.videoRenderer);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) extractVideoRenderers(item, out, depth + 1);
    return;
  }
  for (const key of Object.keys(node)) {
    if (key === 'contents' || key === 'itemSectionRenderer' || key === 'sectionListRenderer' || key === 'primaryContents' || key === 'twoColumnSearchResultsRenderer' || key === 'richItemRenderer' || key === 'content') {
      extractVideoRenderers(node[key], out, depth + 1);
    }
  }
}

async function searchViaYouTubeDataApi(query: string, limit: number): Promise<YouTubeVideoDTO[]> {
  const apiKey = process.env['YOUTUBE_API_KEY']?.trim();
  if (!apiKey) return [];

  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    maxResults: String(Math.min(Math.max(limit, 1), 25)),
    q: query,
    key: apiKey,
  });

  const resp = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  });

  if (!resp.ok) {
    throw new Error(`YouTube Data API returned HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as { items?: any[] };
  const videos: YouTubeVideoDTO[] = [];

  for (const item of data.items || []) {
    const videoId = item?.id?.videoId;
    if (!isValidYouTubeVideoId(videoId)) continue;
    const snippet = item?.snippet || {};
    const urls = buildYouTubeVideoUrls(videoId);
    const channelId = typeof snippet.channelId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(snippet.channelId)
      ? snippet.channelId
      : '';

    videos.push({
      id: videoId,
      title: String(snippet.title || 'Untitled Video'),
      channel: String(snippet.channelTitle || 'YouTube'),
      channelUrl: channelId ? `https://www.youtube.com/channel/${channelId}` : '',
      duration: '',
      views: '',
      publishedTime: snippet.publishedAt ? String(snippet.publishedAt).slice(0, 10) : '',
      description: String(snippet.description || ''),
      thumbnail: sanitizeThumbnailUrl(
        snippet.thumbnails?.high?.url || snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url,
        videoId,
      ),
      url: urls.url,
      embedUrl: urls.embedUrl,
      matchScore: 0,
    });
  }

  return videos;
}

async function searchViaYouTubeCatalog(query: string, limit: number): Promise<YouTubeVideoDTO[]> {
  const params = new URLSearchParams({
    search_query: query,
    sp: 'EgIQAQ==', // Filter to videos only
  });

  const resp = await fetch(`https://www.youtube.com/results?${params.toString()}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9,mr;q=0.8,hi;q=0.8',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!resp.ok) {
    throw new Error(`YouTube catalog returned HTTP ${resp.status}`);
  }

  const html = await resp.text();
  const match =
    html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/) ||
    html.match(/window\["ytInitialData"\] = (\{[\s\S]*?\});<\/script>/);
  if (!match) {
    throw new Error('Could not parse YouTube catalog results.');
  }

  const initialData = JSON.parse(match[1]);
  const renderers: any[] = [];
  extractVideoRenderers(initialData?.contents, renderers);

  const seen = new Set<string>();
  const videos: YouTubeVideoDTO[] = [];

  for (const renderer of renderers) {
    const videoId = renderer?.videoId;
    if (!isValidYouTubeVideoId(videoId) || seen.has(videoId)) continue;
    seen.add(videoId);

    const title = readRunsText(renderer.title);
    if (!title) continue;

    const channel = readRunsText(renderer.ownerText) || readRunsText(renderer.longBylineText) || 'YouTube';
    const browseId = renderer.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;
    const channelUrl = typeof browseId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(browseId)
      ? `https://www.youtube.com/channel/${browseId}`
      : '';

    const duration = readRunsText(renderer.lengthText);
    const views = readRunsText(renderer.shortViewCountText) || readRunsText(renderer.viewCountText);
    const publishedTime = readRunsText(renderer.publishedTimeText);
    const description =
      (renderer.detailedMetadataSnippets || [])
        .map((s: any) => readRunsText(s?.snippetText))
        .filter(Boolean)
        .join(' ') || readRunsText(renderer.descriptionSnippet);

    const thumbs = renderer.thumbnail?.thumbnails || [];
    const bestThumb = thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : undefined;
    const urls = buildYouTubeVideoUrls(videoId);

    videos.push({
      id: videoId,
      title,
      channel,
      channelUrl,
      duration,
      views,
      publishedTime,
      description,
      thumbnail: sanitizeThumbnailUrl(bestThumb, videoId),
      url: urls.url,
      embedUrl: urls.embedUrl,
      matchScore: 0,
    });

    if (videos.length >= limit) break;
  }

  return videos;
}

export function filterAndRankYouTubeVideos(
  videos: YouTubeVideoDTO[],
  query: string,
  filterText = '',
): { videos: YouTubeVideoDTO[]; filterApplied: boolean; strictMatchCount: number } {
  const toTerms = (value: string) =>
    value
      .toLowerCase()
      .split(/[\s,;|/]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);

  const queryTerms = toTerms(query);
  const filterTerms = toTerms(filterText);

  const scored = videos.map((video) => {
    const haystack = `${video.title} ${video.channel} ${video.description}`.toLowerCase();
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
    return {
      video: { ...video, matchScore: score },
      filterHits,
    };
  });

  if (filterTerms.length === 0) {
    return {
      videos: scored.sort((a, b) => b.video.matchScore - a.video.matchScore).map((item) => item.video),
      filterApplied: false,
      strictMatchCount: scored.length,
    };
  }

  const strictlyMatched = scored
    .filter((item) => item.filterHits > 0)
    .sort((a, b) => b.filterHits - a.filterHits || b.video.matchScore - a.video.matchScore)
    .map((item) => item.video);

  return {
    videos: strictlyMatched,
    filterApplied: true,
    strictMatchCount: strictlyMatched.length,
  };
}

export async function searchYouTubeCatalog(
  query: string,
  options: { filter?: string; limit?: number } = {},
): Promise<{
  videos: YouTubeVideoDTO[];
  provider: 'youtube_api' | 'youtube_catalog';
  effectiveQuery: string;
  filterApplied: boolean;
}> {
  const cleanQuery = query.trim().slice(0, 300);
  const cleanFilter = (options.filter || '').trim().slice(0, 120);
  const safeLimit = Math.min(Math.max(Math.floor(options.limit || 16), 1), 24);
  const seenTerms = new Set<string>();
  const effectiveParts: string[] = [];
  for (const token of `${cleanQuery} ${cleanFilter}`.split(/\s+/)) {
    const t = token.trim();
    const key = t.toLowerCase();
    if (!t || seenTerms.has(key)) continue;
    seenTerms.add(key);
    effectiveParts.push(t);
  }
  const effectiveQuery = effectiveParts.join(' ');

  let rawVideos: YouTubeVideoDTO[] = [];
  let provider: 'youtube_api' | 'youtube_catalog' = 'youtube_catalog';

  const fetchLimit = cleanFilter ? Math.min(Math.max(safeLimit * 2, 20), 30) : safeLimit;

  if (isYouTubeApiConfigured()) {
    try {
      rawVideos = await searchViaYouTubeDataApi(effectiveQuery, fetchLimit);
      if (rawVideos.length > 0) {
        provider = 'youtube_api';
      }
    } catch (err: any) {
      console.error('YouTube Data API fallback triggered:', String(err?.message || err).slice(0, 160));
    }
  }

  if (rawVideos.length === 0) {
    rawVideos = await searchViaYouTubeCatalog(effectiveQuery, fetchLimit);
    provider = 'youtube_catalog';
  }

  const ranked = filterAndRankYouTubeVideos(rawVideos, cleanQuery, cleanFilter);
  const finalVideos =
    cleanFilter && ranked.videos.length === 0 ? rawVideos : ranked.videos;

  return {
    videos: finalVideos.slice(0, safeLimit),
    provider,
    effectiveQuery,
    filterApplied: ranked.filterApplied && ranked.strictMatchCount > 0,
  };
}

export async function transcribeWithCloudflareWhisper(
  audioBuffer: Buffer,
  contentType: string,
  languageCode = 'auto',
): Promise<{ text: string; detectedLanguage: string }> {
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']?.trim();
  const apiToken = process.env['CLOUDFLARE_API_TOKEN']?.trim();
  if (!accountId || !apiToken) {
    throw new Error('CLOUDFLARE_AI_NOT_CONFIGURED');
  }

  const cleanContentType = (contentType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  const langIso = languageCode && languageCode !== 'auto'
    ? languageCode.split('-')[0].toLowerCase().replace(/[^a-z]/g, '').slice(0, 3)
    : '';
  const configuredModel = process.env['CLOUDFLARE_WHISPER_MODEL']?.trim();
  const modelsToTry = Array.from(
    new Set(
      [configuredModel, '@cf/openai/whisper-large-v3-turbo', '@cf/openai/whisper'].filter(
        (m): m is string => Boolean(m),
      ),
    ),
  );

  const base64Audio = audioBuffer.toString('base64');
  let lastError = 'Cloudflare Whisper transcription failed.';

  for (const model of modelsToTry) {
    const isTurbo = model.includes('turbo');
    const payload = isTurbo
      ? JSON.stringify({
          audio: base64Audio,
          task: 'transcribe',
          ...(langIso ? { language: langIso } : {}),
        })
      : new Uint8Array(audioBuffer);

    try {
      const resp = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            'Content-Type': isTurbo ? 'application/json' : cleanContentType,
          },
          body: payload,
          signal: AbortSignal.timeout(45000),
        },
      );

      const data = (await resp.json().catch(() => null)) as any;
      if (!resp.ok || data?.success === false) {
        const message = Array.isArray(data?.errors)
          ? data.errors.map((e: any) => e?.message).filter(Boolean).join('; ')
          : '';
        lastError = message || `Cloudflare Whisper (${model}) HTTP ${resp.status}`;
        continue;
      }

      const result = data?.result ?? data;
      const text = String(result?.text || result?.transcription || '').trim();
      const detectedLanguage = String(
        result?.transcription_info?.language || result?.language || langIso || '',
      ).trim();

      if (text) {
        return { text, detectedLanguage };
      }
    } catch (err: any) {
      lastError = String(err?.message || err).slice(0, 200);
    }
  }

  throw new Error(lastError);
}
