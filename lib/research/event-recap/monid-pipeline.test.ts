// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as refresh } from '@/app/api/events/refresh/route';
import { createEventRecap, refreshEventRecap } from './pipeline';
import { getEventBundle, savePosts } from './store';
import { eventRawExportMetadata } from './raw-export';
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
    reddit: 'https://www.reddit.com/r/fixture/comments/abc123/',
    tiktok: 'https://www.tiktok.com/@fixture/video/12345',
  };
  return Response.json({
    status: 'COMPLETED',
    outcome: 'SUCCESS',
    cost: { value: 0 },
    output: [
      {
        id: 'abc123',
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
        readAt: 1,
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
