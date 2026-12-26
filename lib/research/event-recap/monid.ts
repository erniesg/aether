import { MonidOutputError, getMonidBudget, isMonidConfigured, runMonid } from './monid-client';
import type { EventPost, MonidPlatform, PlatformScrapeResult } from './types';
import { monidLink } from './monid-metadata';
import { normalizeQuerySet } from './utils';

export interface MonidSearchInput {
  platform: MonidPlatform;
  querySet: string[];
  windowStart: string;
  windowEnd: string;
  maxItems: number;
  maxQueries?: number;
  seenPostUrls?: string[];
  seenPostIds?: string[];
  signal?: AbortSignal;
  /** Untrusted post text and author data for this run only. Never persist these fields. */
  includeMonidContentForRun?: boolean;
}

const searchLimits = { reddit: 25, tiktok: 20, youtube: 10 };

export async function searchPlatformViaMonid(
  input: MonidSearchInput,
  fetcher: typeof fetch = fetch
): Promise<PlatformScrapeResult> {
  const { platform } = input;
  const posts: PlatformScrapeResult['posts'] = [];
  const warnings: string[] = [];
  const result = () => ({ platform, posts, warnings, raw: { budget: getMonidBudget() } });
  if (!isMonidConfigured()) {
    warnings.push('Monid API key is not configured');
    return result();
  }

  const options = {
    includeMonidContentForRun: input.includeMonidContentForRun === true,
    signal: input.signal,
  };
  const seen = new Set(input.seenPostIds);
  for (const url of input.seenPostUrls ?? []) {
    const id = postIdFromUrl(platform, url);
    if (id) seen.add(id);
  }
  const start = Date.parse(input.windowStart);
  const end = Date.parse(input.windowEnd);
  const queries = normalizeQuerySet(input.querySet, Math.max(0, Math.min(6, input.maxQueries ?? 6)));
  for (const term of queries) {
    if (posts.length >= input.maxItems) break;
    const limit = Math.min(searchLimits[platform], input.maxItems - posts.length);
    const query = term.slice(0, platform === 'reddit' ? 300 : 200);
    let output: unknown;
    try {
      // Reddit otherwise defaults to the last month, which misses past events.
      const response =
        platform === 'reddit'
          ? await runMonid(
              '/free/reddit/search',
              { query, limit, postedWithin: 'all-time' },
              fetcher,
              options
            )
          : await runMonid(`/free/${platform}/search`, { query, limit }, fetcher, options);
      output = response.output;
    } catch (error) {
      if (error instanceof MonidOutputError) throw error;
      // The client only raises sanitized diagnostics. Stop the query loop on any failure.
      warnings.push(error instanceof Error ? error.message : 'Monid search failed');
      break;
    }

    const readAt = Date.now();
    for (const item of output as unknown[]) {
      if (posts.length >= input.maxItems) break;
      const row = record(item);
      const postId = postIdFromUrl(platform, string(row.url));
      if (!postId || seen.has(postId)) continue;
      const url = monidLink(platform, postId);
      if (url === undefined) continue;
      const time = Date.parse(string(row.postedAt));
      // Some YouTube search results have no publication time.
      if (time < start || time > end) continue;
      seen.add(postId);
      const author = record(row.channel ?? row.author);
      const handle = (string(author.handle) || string(row.author)).replace(/^@/, '');
      posts.push({
        postId,
        platform,
        url,
        source: 'monid',
        readAt,
        postedAt: Number.isFinite(time) ? new Date(time).toISOString() : undefined,
        authorName: options.includeMonidContentForRun ? string(author.name) || handle : '',
        authorHandle: options.includeMonidContentForRun && handle ? handle : undefined,
        text: options.includeMonidContentForRun
          ? [string(row.title), string(row.text)].filter(Boolean).join('\n')
          : '',
        metrics: {
          likes: count(row.likes),
          comments: count(row.comments),
          ...(platform !== 'reddit' && { views: count(row.views) }),
          ...(platform === 'tiktok' && { reposts: count(row.shares) }),
        },
        tags: [],
        raw: {},
      });
    }
  }
  return result();
}

/** Project onto the allowed fields even after enrichment adds tags, media or other derived data. */
export function monidPostForStorage(post: EventPost): EventPost {
  if (post.source !== 'monid') return post;
  const { likes, comments, views, reposts } = post.metrics;
  return {
    postId: post.postId,
    eventId: post.eventId,
    runId: post.runId,
    platform: post.platform,
    url: monidLink(post.platform, post.postId) ?? '',
    source: 'monid',
    readAt: post.readAt,
    postedAt: post.postedAt,
    capturedAt: post.capturedAt,
    updatedAt: post.updatedAt,
    // Required by EventPost. Discard derived rankings along with the text.
    reachScore: 0,
    metrics: { likes, comments, views, reposts },
    authorName: '',
    text: '',
    tags: [],
    raw: {},
  };
}

function postIdFromUrl(platform: MonidPlatform, value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
    const host = url.hostname.replace(/^(www|m)\./, '');
    if (platform === 'youtube') {
      if (host !== 'youtube.com' && host !== 'youtu.be') return;
      const id =
        host === 'youtu.be'
          ? url.pathname.slice(1)
          : (url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed)\/([^/]+)/)?.[1]);
      if (id && /^[\w-]+$/.test(id)) return `youtube_${id}`;
      return;
    }
    if (host !== `${platform}.com`) return;
    const id = platform === 'reddit'
      ? url.pathname.match(/^\/(?:r\/[^/]+\/)?comments\/([a-z0-9]+)(?:\/|$)/i)?.[1]
      : url.pathname.match(/^\/@[^/]+\/(?:video|photo)\/(\d+)\/?$/)?.[1];
    if (id) return `${platform}_${id}`;
  } catch {
    return;
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function string(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
