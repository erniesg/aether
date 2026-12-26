import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import EventRecapClient from '@/app/events/[eventId]/EventRecapClient';

vi.mock('@/components/vibes/vibes-auth', () => ({
  useVibesAuth: () => ({ getAuthHeaders: async () => ({}) }),
}));
vi.mock('@/components/vibes/VibesAccessMenu', () => ({
  VibesAccessMenu: () => null,
}));
vi.mock('@/components/share/VibesShareMenu', () => ({
  VibesShareMenu: () => null,
}));
vi.mock('@/components/ui/ThemeToggle', () => ({ ThemeToggle: () => null }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function showRecap(platforms: string[], monidRun = false, previousDefault: 'live' | 'mock' | 'none' = 'none') {
  const posts = platforms.map((platform) => ({
    platform,
    source: platform === 'linkedin' ? undefined : 'monid',
    postId: `${platform}_123`,
    url: platform === 'tiktok' ? '' : `https://www.${platform}.com/fixture`,
    text: '',
    authorName: '',
    tags: [],
    metrics: { likes: null, views: null, comments: 0 },
    capturedAt: 100,
    updatedAt: 100,
    reachScore: 0,
  }));
  const bundle = {
    event: { name: 'Sample fair', status: 'ready', querySet: [], nextRefreshAt: 1 },
    runs: monidRun
      ? [
          {
            provider: platforms.includes('linkedin') ? 'event-recap-providers+monid' : 'monid',
            runId: 'sample',
            platforms,
            warnings: [],
            querySet: [],
            startedAt: 1,
            windowStart: '2026-01-01',
            windowEnd: '2026-01-02',
          },
          ...(previousDefault === 'mock' ? [{ provider: 'tinyfish-mock', mode: 'mock', runId: 'last' }] : []),
          ...(previousDefault !== 'none' ? [{ provider: 'event-recap-providers', mode: 'tinyfish', runId: 'earlier' }] : []),
        ]
      : [],
    themes: [],
    voices: [],
    posts,
  };
  vi.stubGlobal('fetch', async () => Response.json({ ok: true, bundle }));
  render(<EventRecapClient eventId="sample-fair" debug={false} />);
  await screen.findByRole('heading', { name: 'Sample fair' });
}

it('keeps the existing filters when there are no Monid references', async () => {
  await showRecap([]);
  expect(screen.getByRole('button', { name: 'youtube' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'reddit' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'tiktok' })).toBeNull();
});

it('attributes metadata-only references to Monid and filters by platform', async () => {
  await showRecap(['reddit', 'tiktok', 'youtube']);
  expect(screen.getByText('Monid 3')).toBeVisible();
  expect(screen.queryByText('YouTube 1')).toBeNull();
  expect(screen.getByText('known views').parentElement).toHaveTextContent('—');
  expect(screen.getByText('public reactions').parentElement).toHaveTextContent('—');
  expect(screen.getByText('0 comments')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'refs' }));
  fireEvent.click(screen.getByRole('button', { name: 'reddit' }));
  expect(screen.getByRole('link', { name: 'open post' })).toHaveAttribute(
    'href',
    'https://www.reddit.com/fixture'
  );
  expect(screen.queryByText(/^eng 0\.00/)).toBeNull();
  expect(screen.queryByText('raw engagement')).toBeNull();
});

it('identifies linkless TikTok posts without an empty link or a guessed score', async () => {
  await showRecap(['tiktok']);
  for (const lens of ['refs', 'timeline']) {
    fireEvent.click(screen.getByRole('button', { name: lens }));
    expect(screen.queryByRole('link', { name: /^open (post|timeline reference)$/ })).toBeNull();
    expect(screen.getAllByText('tiktok_123').some((el) => !el.closest('details'))).toBe(true);
    expect(screen.queryByText(/^eng 0\.00/)).toBeNull();
  }
});

it('offers the original default refresh after a Monid run', async () => {
  await showRecap(['reddit'], true);
  const refresh = vi.fn(async () => Response.json({ ok: false, error: 'Fixture' }));
  vi.stubGlobal('fetch', refresh);
  fireEvent.click(screen.getByRole('button', { name: 'refresh defaults' }));
  await screen.findByText('Fixture');
  expect(refresh).toHaveBeenCalledWith('/api/events/sample-fair/refresh', expect.objectContaining({ body: '{}' }));
});

it.each(['live', 'mock', 'none'] as const)('only resumes an existing default timer after Monid (previous default: %s)', async (previousDefault) => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  await showRecap(['reddit'], true, previousDefault);
  const refresh = vi.fn(async () => Response.json({ ok: false, error: 'Fixture' }));
  vi.stubGlobal('fetch', refresh);
  await act(() => vi.advanceTimersByTimeAsync(15000));
  if (previousDefault === 'live') {
    expect(refresh).toHaveBeenCalledWith('/api/events/sample-fair/refresh', expect.objectContaining({ body: '{}' }));
  } else {
    expect(refresh).not.toHaveBeenCalled();
  }
});

it.each([['reddit'], ['reddit', 'linkedin']])(
  'keeps Monid and the chosen sites on refresh (%s)',
  async (...platforms) => {
    await showRecap(platforms, true);
    const refresh = vi.fn(async () => Response.json({ ok: false, error: 'Fixture' }));
    vi.stubGlobal('fetch', refresh);
    fireEvent.click(screen.getByRole('button', { name: /refresh Monid/i }));
    await screen.findByText('Fixture');
    expect(refresh).toHaveBeenCalledWith(
      '/api/events/sample-fair/refresh',
      expect.objectContaining({
        body: JSON.stringify({ socialProvider: 'monid', platforms }),
      })
    );
  }
);
