import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
  vi.unstubAllGlobals();
});

async function showRecap(platforms: string[], monidRun = false) {
  const posts = platforms.map((platform) => ({
    platform,
    source: platform === 'linkedin' ? undefined : 'monid',
    postId: platform,
    url: `https://www.${platform}.com/fixture`,
    text: '',
    authorName: '',
    tags: [],
    metrics: { likes: null, views: null, comments: 0 },
    capturedAt: 100,
    updatedAt: 100,
    reachScore: 0,
  }));
  const bundle = {
    event: { name: 'Sample fair', status: 'ready', querySet: [] },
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
  for (const platform of ['reddit', 'tiktok']) {
    fireEvent.click(screen.getByRole('button', { name: platform }));
    expect(screen.getByRole('link', { name: 'open post' })).toHaveAttribute(
      'href',
      `https://www.${platform}.com/fixture`
    );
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
