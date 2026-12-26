// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reserveMonidAttempt } from './monid-budget';

const getHttpClient = vi.hoisted(() => vi.fn());
vi.mock('@/lib/convex/http', () => ({ getHttpClient }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-25T20:30:00Z'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('fails closed if production cannot reserve a shared attempt', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  getHttpClient.mockReturnValue(null);
  await expect(reserveMonidAttempt()).rejects.toThrow(/budget/);
  getHttpClient.mockReturnValue({
    mutation: async () => {
      throw new Error('sensitive');
    },
  });
  await expect(reserveMonidAttempt()).rejects.not.toThrow(/sensitive/);
});

async function workers() {
  const { reserve, release } = await import('@/convex/monidBudget');
  const { getFunctionName } = await import('convex/server');
  let row: Record<string, unknown> | undefined;
  const db = {
    query: () => ({ unique: async () => row }),
    insert: async (_table: string, data: object) => {
      row = { ...data, _id: 'singleton' };
    },
    patch: async (_id: string, data: object) => {
      Object.assign(row!, data);
    },
  };
  const mutation = (ref: Parameters<typeof getFunctionName>[0], args: unknown) => {
    const fn = getFunctionName(ref) === 'monidBudget:reserve' ? reserve : release;
    const handler = fn as unknown as {
      _handler(ctx: { db: typeof db }, args: unknown): Promise<unknown>;
    };
    return handler._handler({ db }, args);
  };
  getHttpClient.mockReturnValue({ mutation });
}

it('shares a single active attempt and durable cost stop even with stale completions', async () => {
  await workers();
  const cancelled = await reserveMonidAttempt();
  await expect(reserveMonidAttempt()).rejects.toThrow(/busy/);
  vi.advanceTimersByTime(20_001);
  const second = await reserveMonidAttempt();
  await cancelled(false);
  await expect(reserveMonidAttempt()).rejects.toThrow(/busy/);
  await second(true);
  vi.advanceTimersByTime(86_400_000);
  await expect(reserveMonidAttempt()).rejects.toThrow(/cost/);
});

it('enforces a rolling hour and UTC day across workers', async () => {
  await workers();
  for (let hour = 0; hour < 4; hour++) {
    for (let n = 0; n < (hour === 3 ? 30 : 40); n++) {
      const done = await reserveMonidAttempt();
      await done(false);
    }
    if (hour === 3) break;
    await expect(reserveMonidAttempt()).rejects.toThrow(/hour/);
    vi.advanceTimersByTime(3_600_000);
  }
  await expect(reserveMonidAttempt()).rejects.toThrow(/day/);
  vi.advanceTimersByTime(1_800_000);
  await expect(reserveMonidAttempt()).resolves.toBeTypeOf('function');
});
