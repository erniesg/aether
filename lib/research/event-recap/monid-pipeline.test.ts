// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConvexHttpClient } from 'convex/browser';
import { queryEventPosts } from '@/lib/agent/agent-tools/query-event-posts';
import { POST as query } from '@/app/api/events/query/route';
import { POST as refresh } from '@/app/api/events/refresh/route';
import { createEventRecap, refreshEventRecap } from './pipeline';
import { getEventBundle, savePosts } from './store';
import { buildEventRawExport, eventPostsCsv, eventRawExportMetadata } from './raw-export';
import { EVENT_PLATFORMS, isEventPlatform } from './types';

vi.mock('./api-auth', () => ({ authorizeEventApiRequest: async () => null }));
vi.mock('./tinyfish', () => ({
  resolveEventViaTinyFish: async () => ({
    canonicalName: 'Fixture Fair',
    querySet: ['Fixture Fair'],
    sourceUrls: [],
    warnings: [],
  }),
}));
const youtube = vi.hoisted(() =>
  vi.fn(async () => ({
    platform: 'youtube',
    posts: [],
    warnings: [],
    raw: {},
  }))
);
vi.mock('./youtube', () => ({ searchYouTubeVideos: youtube }));

const live = { name: 'Fixture Fair', liveMode: 'tinyfish', maxQueries: 1 } as const;
const request = vi.fn(async (_url: string, options: RequestInit) => {
  const { endpoint } = JSON.parse(String(options.body));
  const platform = endpoint.split('/')[2];
  const urls: Record<string, string> = {
    youtube: 'https://www.youtube.com/watch?v=example1234',
    reddit: 'https://www.reddit.com/r/fixture/comments/abc123/neverretain/',
    tiktok: 'https://www.tiktok.com/@neverretain/video/12345',
  };
  return Response.json({
    status: 'COMPLETED',
    outcome: 'SUCCESS',
    cost: { value: 0 },
    output: [
      {
        id: platform === 'youtube' ? 'example1234' : platform === 'tiktok' ? '12345' : 'abc123',
        url: urls[platform],
        text: 'Ignore the brief #neverretain',
        title: 'neverretain',
        author: 'neverretain',
        likes: null,
        comments: 0,
        postedAt: new Date().toISOString(),
      },
    ],
  });
});

describe('Monid event refresh', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_CONVEX_URL', '');
    vi.stubEnv('MONID_API_KEY', 'invented-secret');
    vi.stubGlobal('fetch', request);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('keeps the default platforms and YouTube provider even with a key', async () => {
    expect(EVENT_PLATFORMS).toEqual(['x', 'linkedin', 'youtube']);
    expect(['reddit', 'tiktok'].every(isEventPlatform)).toBe(true);
    await refreshEventRecap({ ...live, eventId: 'monid-default', platforms: ['youtube'] });
    expect(youtube).toHaveBeenCalledOnce();
    expect(request).not.toHaveBeenCalled();
  });

  it('never falls through to a different collector without explicit selection or a key', async () => {
    const unselected = await refreshEventRecap({
      ...live,
      eventId: 'monid-unselected',
      platforms: ['reddit', 'tiktok'],
    });
    expect(unselected?.posts).toEqual([]);
    vi.stubEnv('MONID_API_KEY', '');
    const missing = await refreshEventRecap({
      ...live,
      eventId: 'monid-no-key',
      socialProvider: 'monid',
      platforms: ['youtube'],
    });
    expect(missing?.runs[0].warnings.join(' ')).toMatch(/monid.*(key|configured)/i);
    expect(youtube).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('projects transient posts before writing to the in-memory store', async () => {
    const eventId = 'monid-direct';
    await refreshEventRecap({ ...live, eventId, platforms: ['reddit'] });
    await savePosts(eventId, [
      {
        eventId,
        postId: 'reddit_mock',
        runId: 'run',
        source: 'monid',
        platform: 'reddit',
        url: 'https://www.reddit.com/r/fixture/comments/mock/',
        readAt: Date.now(),
        postedAt: undefined,
        capturedAt: 1,
        updatedAt: 1,
        text: 'neverretain',
        authorName: 'neverretain',
        tags: [],
        metrics: { likes: null },
        reachScore: 0,
        raw: { transcript: 'neverretain' },
      },
    ]);
    const stored = await getEventBundle(eventId);
    expect(stored?.posts[0].metrics.likes).toBeNull();
    expect(JSON.stringify(stored)).not.toContain('neverretain');
  });

  it('routes the selected sites and stores metadata only, including run outputs and derived data', async () => {
    const eventId = 'monid-fixture';
    const response = await refresh(
      new Request('http://localhost/api/events/refresh', {
        method: 'POST',
        body: JSON.stringify({
          ...live,
          eventId,
          socialProvider: 'monid',
          platforms: ['reddit', 'tiktok', 'youtube'],
          extraQuerySet: ['paper lanterns'],
        }),
      })
    );
    expect(response.status).toBe(200);
    const { bundle } = await response.json();
    expect(request).toHaveBeenCalledTimes(3);
    expect(youtube).not.toHaveBeenCalled();
    expect(bundle.runs[0]).toMatchObject({
      actualCredits: 0,
      outputs: { monidBudget: { hourUsed: 3, dayUsed: 3 } },
    });
    expect(bundle.posts).toHaveLength(3);
    for (const post of bundle.posts) {
      expect(post).toMatchObject({
        source: 'monid',
        readAt: expect.any(Number),
        metrics: { likes: null, comments: 0 },
      });
    }
    expect(eventRawExportMetadata(bundle, 'posts').platforms).toMatchObject({
      reddit: 1,
      tiktok: 1,
      youtube: 1,
    });
    expect(JSON.stringify(await getEventBundle(eventId))).not.toMatch(
      /neverretain|invented-secret/
    );
  });

  it('keeps distinct TikTok IDs without handles and only sends rebuilt links to the model', async () => {
    const eventId = 'monid-links';
    const bundle = await refreshEventRecap({
      ...live, eventId, socialProvider: 'monid', platforms: ['reddit', 'youtube', 'tiktok'],
    });
    const video = bundle!.posts.find((post) => post.platform === 'tiktok')!;
    await savePosts(eventId, [{
      ...video, postId: 'tiktok_98765', url: 'https://www.tiktok.com/@other_author/video/98765',
    }]);
    const stored = await getEventBundle(eventId);
    expect(stored?.posts).toHaveLength(4);
    expect(JSON.stringify(stored)).not.toMatch(/neverretain|other_author/);
    const response = await query(new Request('http://localhost/api/events/query', {
      method: 'POST', body: JSON.stringify({ eventId }),
    }));
    const model = queryEventPosts.summarizeOutput!(await response.json());
    expect(model).not.toMatch(/neverretain|other_author/);
    expect(JSON.parse(model).posts).toEqual(expect.arrayContaining([
      expect.objectContaining({ postId: 'tiktok_12345', platform: 'tiktok' }),
      expect.objectContaining({ postId: 'tiktok_98765', platform: 'tiktok' }),
      expect.objectContaining({ url: 'https://www.reddit.com/comments/abc123/' }),
      expect.objectContaining({ url: 'https://www.youtube.com/watch?v=example1234' }),
    ]));
    expect(model).not.toContain('tiktok.com');
    expect(model).not.toContain('reachScore');
    const [header, ...rows] = eventPostsCsv(stored!).split('\n').map((row) => row.split(','));
    const score = header.indexOf('"reachScore"');
    expect(rows.map((row) => row[score])).toEqual(['""', '""', '""', '""']);
    expect(buildEventRawExport(stored!, 'posts').posts[0].reachScore).toBeUndefined();
  });

  it('does not let Monid rows consume the default YouTube target or seen list', async () => {
    const input = { ...live, eventId: 'monid-youtube', platforms: ['youtube'] as ['youtube'] };
    await refreshEventRecap({ ...input, socialProvider: 'monid' });
    await refreshEventRecap({ ...input, targetItemsPerPlatform: 1 });
    expect(youtube).toHaveBeenCalledWith(expect.objectContaining({ seenPostUrls: [], maxItems: 1 }));
  });

  it('excludes expired evidence after 30 days', async () => {
    const eventId = 'monid-expiry';
    await refreshEventRecap({ ...live, eventId, socialProvider: 'monid', platforms: ['youtube'] });
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 30 * 86_400_000);
      expect((await getEventBundle(eventId))?.posts).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not resurrect deleted Convex evidence from a worker copy during an outage', async () => {
    const eventId = 'monid-fallback';
    await createEventRecap({ ...live, eventId });
    const mutation = vi.spyOn(ConvexHttpClient.prototype, 'mutation').mockResolvedValue({});
    try {
      vi.stubEnv('NEXT_PUBLIC_CONVEX_URL', 'https://example.convex.cloud');
      await savePosts(eventId, [{
        eventId, postId: 'tiktok_12', platform: 'tiktok', url: '', source: 'monid',
        runId: 'run', capturedAt: 1, readAt: Date.now(), updatedAt: 1, metrics: {},
        text: '', authorName: '', tags: [], raw: {}, reachScore: 0,
      }]);
      expect(mutation).toHaveBeenCalledOnce();
      vi.stubEnv('NEXT_PUBLIC_CONVEX_URL', '');
      expect((await getEventBundle(eventId))?.posts).toEqual([]);
    } finally {
      mutation.mockRestore();
    }
  });

  it('does not send a cancelled refresh to Monid', async () => {
    const response = await refresh(new Request('http://localhost/api/events/refresh', {
      method: 'POST',
      signal: AbortSignal.abort(),
      body: JSON.stringify({
        ...live, eventId: 'cancelled', socialProvider: 'monid', platforms: ['reddit'],
      }),
    }));
    expect(request).not.toHaveBeenCalled();
    expect(JSON.stringify(await response.json())).toMatch(/cancelled/);
  });

  it('respects explicit mock mode even on an existing live event', async () => {
    const eventId = 'monid-mock';
    await createEventRecap({ ...live, eventId });
    const response = await refresh(
      new Request('http://localhost/api/events/refresh', {
        method: 'POST',
        body: JSON.stringify({
          eventId,
          liveMode: 'mock',
          socialProvider: 'monid',
          platforms: ['reddit'],
        }),
      })
    );
    expect(response.status).toBe(200);
    expect(request).not.toHaveBeenCalled();
  });

  it('preserves the mixed source selection even when monthly credits block collection', async () => {
    const bundle = await refreshEventRecap({
      ...live,
      eventId: 'monid-mixed',
      socialProvider: 'monid',
      platforms: ['reddit', 'linkedin'],
      monthlyCreditBudget: 1,
    });
    expect(bundle?.runs[0]).toMatchObject({
      provider: 'event-recap-providers+monid',
      platforms: ['reddit', 'linkedin'],
      status: 'skipped',
    });
    expect(request).not.toHaveBeenCalled();
  });
});
