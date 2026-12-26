// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const key = 'test-only-monid-credential';
const search = '/free/reddit/search';
const input = { query: 'paper robots' };
const ok = (output: unknown = []) =>
  Response.json({ status: 'COMPLETED', outcome: 'SUCCEEDED', cost: { value: 0 }, output });

describe('Monid free client', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('MONID_API_KEY', key);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-03T20:30:00Z'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('admits exactly the inventoried endpoints and rejects unknown paths and nested input locally', async () => {
    const { MONID_ENDPOINTS, runMonid, getMonidBudget } = await import('./monid-client');
    expect([...MONID_ENDPOINTS].sort()).toEqual(
      [
        ...['search', 'subreddit-posts', 'post', 'comments', 'user'].map(
          (name) => '/free/reddit/' + name
        ),
        ...['search', 'profile', 'videos', 'video', 'comments', 'transcript'].map(
          (name) => '/free/tiktok/' + name
        ),
        ...['search', 'video', 'transcript', 'comments', 'channel', 'channel-videos'].map(
          (name) => '/free/youtube/' + name
        ),
      ].sort()
    );
    const fetcher = vi.fn(async () => ok());
    for (const path of [
      '/paid/reddit/search',
      '/free/reddit/search?',
      '/free/youtube/other',
      'toString',
    ]) {
      await expect(runMonid(path as typeof search, input, fetcher)).rejects.toThrow(/endpoint/i);
    }
    // @ts-expect-error Reject invalid input from untyped callers as well.
    await expect(runMonid(search, { body: input }, fetcher)).rejects.toThrow(/input/i);
    expect(getMonidBudget().hourUsed).toBe(0);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('never issues requests without a configured server key', async () => {
    const { runMonid, isMonidConfigured } = await import('./monid-client');
    const fetcher = vi.fn(async () => ok());
    vi.stubEnv('MONID_API_KEY', ' ');
    expect(isMonidConfigured()).toBe(false);
    await expect(runMonid(search, input, fetcher)).rejects.toThrow(/configured/);
    vi.stubEnv('MONID_API_KEY', key);
    vi.stubGlobal('window', {});
    expect(isMonidConfigured()).toBe(false);
    await expect(runMonid(search, input, fetcher)).rejects.toThrow(/configured/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('sends flat input, reuses one idempotency key on retry and charges each attempt', async () => {
    const { runMonid } = await import('./monid-client');
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockImplementation(async () => ok());
    const { budget } = await runMonid(search, input, fetcher);
    expect(budget).toMatchObject({ hourUsed: 2, dayUsed: 2, hourLimit: 40, dayLimit: 150 });
    await runMonid(search, input, fetcher);
    const ids = fetcher.mock.calls.map(([url, init]) => {
      expect(url).toBe('https://api.monid.ai/v1/run');
      expect(init).toMatchObject({ method: 'POST', redirect: 'error', cache: 'no-store' });
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      const headers = new Headers(init?.headers);
      expect(headers.get('authorization')).toBe('Bearer ' + key);
      expect(JSON.parse(String(init?.body))).toEqual({ provider: 'sft', endpoint: search, input });
      return headers.get('idempotency-key');
    });
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('only treats the exact completed not_found 404 as empty', async () => {
    const { runMonid } = await import('./monid-client');
    const missing = {
      status: 'COMPLETED',
      outcome: 'FAILED',
      providerResponse: { error: { error: { code: 'not_found' } } },
    };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(missing, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ ...missing, status: 'ERROR' }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ ...missing, providerResponse: {} }, { status: 404 }));
    await expect(runMonid(search, input, fetcher)).resolves.toMatchObject({ output: [] });
    await expect(runMonid(search, input, fetcher)).rejects.toThrow(/404/);
    await expect(runMonid(search, input, fetcher)).rejects.toThrow(/404/);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('latches any positive cost before interpreting outcomes, even on transient failures', async () => {
    const { runMonid, getMonidBudget } = await import('./monid-client');
    const fetcher = vi.fn(async () =>
      Response.json({ cost: { value: '0.01' }, output: [] }, { status: 502 })
    );
    await expect(runMonid(search, input, fetcher)).rejects.toThrow(/cost.*0\.01/i);
    vi.advanceTimersByTime(86_400_000);
    await expect(runMonid('/free/tiktok/search', input, fetcher)).rejects.toThrow(/cost/i);
    expect(getMonidBudget().costBlocked).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([{ cost: { value: 0.01 } }, { status: 'RATE_LIMITED', retryAfterSeconds: 15 }])(
    'checks the first response before dispatching other sites (%o)',
    async (stop) => {
      const { runMonid } = await import('./monid-client');
      const fetcher = vi.fn(async () => Response.json(stop));
      const results = await Promise.allSettled([
        runMonid(search, input, fetcher),
        runMonid('/free/tiktok/search', input, fetcher),
        runMonid('/free/youtube/search', input, fetcher),
      ]);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(results.every((result) => result.status === 'rejected')).toBe(true);
    }
  );

  it('checks a top-level rate error before retrying a failed request', async () => {
    const { runMonid } = await import('./monid-client');
    const fetcher = vi.fn(async () =>
      Response.json(
        {
          code: 'RATE_LIMITED',
          retryAfterSeconds: 19,
        },
        { status: 503 }
      )
    );
    await expect(runMonid(search, input, fetcher)).rejects.toThrow(/RATE_LIMITED.*19/);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('honors RATE_LIMITED across sites without retrying', async () => {
    const { runMonid, getMonidBudget } = await import('./monid-client');
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ status: 'RATE_LIMITED', retryAfterSeconds: 17 }, { status: 503 })
      )
      .mockImplementation(async () => ok());
    await expect(runMonid(search, input, fetcher)).rejects.toThrow(/RATE_LIMITED.*17/);
    vi.advanceTimersByTime(10_000);
    expect(getMonidBudget().retryAfterSeconds).toBe(7);
    await expect(runMonid('/free/youtube/search', input, fetcher)).rejects.toThrow(
      /RATE_LIMITED.*7/
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(7_000);
    await runMonid(search, input, fetcher);
  });

  it('caps the rolling hour across platforms and resets only the daily count at UTC midnight', async () => {
    const { runMonid, getMonidBudget } = await import('./monid-client');
    const fetcher = vi.fn(async () => ok());
    for (let hour = 0; hour < 3; hour++) {
      await Promise.all(Array.from({ length: 40 }, () => runMonid(search, input, fetcher)));
      vi.advanceTimersByTime(30 * 60_000);
      await expect(runMonid('/free/tiktok/search', input, fetcher)).rejects.toThrow(/hour/);
      vi.advanceTimersByTime(30 * 60_000);
    }
    for (let call = 0; call < 30; call++) await runMonid('/free/tiktok/search', input, fetcher);
    await expect(runMonid('/free/youtube/search', input, fetcher)).rejects.toThrow(/day/);
    expect(fetcher).toHaveBeenCalledTimes(150);
    vi.advanceTimersByTime(30 * 60_000);
    expect(getMonidBudget()).toMatchObject({ dayUsed: 0, hourUsed: 30 });
    await runMonid('/free/youtube/search', input, fetcher);
  });

  it('bounds transport retries and rejects echoed credentials in errors and output', async () => {
    const { runMonid } = await import('./monid-client');
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('Bearer ' + key))
      .mockRejectedValueOnce(new Error('Bearer ' + key))
      .mockResolvedValueOnce(new Response(key, { status: 401 }))
      .mockResolvedValueOnce(ok([{ text: key }]));
    for (let call = 0; call < 3; call++) {
      await expect(runMonid(search, input, fetcher)).rejects.not.toThrow(key);
    }
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it('only exposes comments and transcript content to opted-in runs', async () => {
    const { runMonid } = await import('./monid-client');
    const output = { videoId: 'paperrobots', text: 'draft', segments: [{ text: 'draft' }] };
    const fetcher = vi.fn(async () => ok(output));
    const args = ['/free/youtube/transcript', { video: 'paperrobots' }, fetcher] as const;
    expect((await runMonid(...args)).output).toEqual({ videoId: output.videoId });
    expect((await runMonid(...args, { includeMonidContentForRun: true })).output).toEqual(output);
    const comment = { id: 'c1', likes: null, text: 'draft', author: 'bot' };
    const result = await runMonid('/free/reddit/comments', { post: 'abc' }, async () =>
      ok([comment])
    );
    expect(result.output).toEqual([{ id: 'c1', likes: null }]);
  });
});
