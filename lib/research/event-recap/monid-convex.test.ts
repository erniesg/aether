import { describe, expect, it, vi } from 'vitest';
import { upsertPosts } from '@/convex/eventRecaps';
import schema from '@/convex/schema';

describe('Monid event storage', () => {
  it('accepts both additional sites, provenance and nullable counts', () => {
    const fields = schema.tables.eventPost.validator.fields;
    expect(fields.platform.members.map((member) => member.value)).toEqual(
      expect.arrayContaining(['reddit', 'tiktok', 'youtube'])
    );
    expect(fields.source.value).toBe('monid');
    expect(fields.readAt.kind).toBe('float64');
    for (const count of Object.values(fields.metrics.fields)) {
      expect(count.members.map((member) => member.kind)).toEqual(['float64', 'null']);
    }
  });

  const post = {
    postId: 'example',
    eventId: 'event',
    runId: 'run',
    platform: 'youtube',
    url: 'https://www.youtube.com/watch?v=example',
    source: 'monid',
    readAt: 12,
    capturedAt: 12,
    updatedAt: 12,
    metrics: { likes: null, views: 0 },
    authorName: '',
    text: '',
    reachScore: 0,
    tags: [],
    raw: {},
  };
  const existing = { _id: 'row', authorHandle: 'example', media: [{ url: 'example' }] };
  const db = {
    query: () => ({ withIndex: () => ({ unique: async () => existing }) }),
    patch: vi.fn(),
    replace: vi.fn(),
  };
  // Exercise the registered mutation without a live Convex deployment.
  const mutation = upsertPosts as unknown as {
    _handler(ctx: { db: typeof db }, args: { posts: (typeof post)[] }): Promise<unknown>;
  };

  it('refuses run-only content even for direct mutations', async () => {
    for (const unsafe of [
      { reachScore: 3 },
      { text: 'sample' },
      { raw: { transcript: 'sample' } },
    ]) {
      await expect(mutation._handler({ db }, { posts: [{ ...post, ...unsafe }] })).rejects.toThrow(
        /Monid/
      );
    }
  });

  it('drops stale optional author and media fields on a URL collision', async () => {
    await mutation._handler({ db }, { posts: [post] });
    expect(db.replace).toHaveBeenCalledWith('row', post);
  });
});
