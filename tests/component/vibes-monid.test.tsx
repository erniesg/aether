import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import VibesWorkbench from '@/app/vibes/VibesWorkbench';

vi.mock('@/components/vibes/vibes-auth', () => ({
  useVibesAuth: () => ({ getAuthHeaders: async () => ({}) }),
}));
vi.mock('@/components/vibes/VibesAccessMenu', () => ({ VibesAccessMenu: () => null }));
vi.mock('@/components/ui/ThemeToggle', () => ({ ThemeToggle: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const button = (name: string) => screen.getByRole('button', { name });

it('hides Monid in review mode and when the server has no key', () => {
  render(<VibesWorkbench />);
  fireEvent.click(button('live'));
  expect(screen.queryByRole('checkbox', { name: /Monid/ })).toBeNull();
  expect(button('linkedin')).toBeVisible();
});

it('uses only selected Monid sites in live mode and restores the previous sites on review', async () => {
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({ ok: false, error: 'Fixture' });
  });
  render(<VibesWorkbench monidConfigured />);
  expect(screen.queryByRole('checkbox', { name: /Monid/ })).toBeNull();
  fireEvent.click(button('x'));
  fireEvent.click(button('live'));
  const source = screen.getByRole('checkbox', { name: /Monid/ });
  expect(source).not.toBeChecked();
  fireEvent.click(source);
  expect(button('reddit')).toBeVisible();
  expect(button('estimate')).toBeDisabled();
  fireEvent.click(button('youtube'));
  fireEvent.click(button('frontier'));
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies.shift()).toMatchObject({ socialProvider: 'monid', platforms: ['reddit', 'tiktok'] });
  fireEvent.click(button('report'));
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toMatchObject({
    liveMode: 'tinyfish',
    socialProvider: 'monid',
    platforms: ['reddit', 'tiktok'],
  });
  fireEvent.click(button('review'));
  expect(button('estimate')).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'reddit' })).toBeNull();
  fireEvent.click(button('report'));
  await waitFor(() => expect(bodies).toHaveLength(2));
  expect(bodies[1]).toMatchObject({ liveMode: 'mock', platforms: ['linkedin', 'youtube'] });
  expect(bodies[1]).not.toHaveProperty('socialProvider');
});
