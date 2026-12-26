import { randomUUID } from 'node:crypto';
import { anyApi } from 'convex/server';
import { getHttpClient } from '@/lib/convex/http';

export async function reserveMonidAttempt(): Promise<(costBlocked: boolean) => Promise<void>> {
  const lease = randomUUID();
  const started = Date.now();
  const unavailable = new Error('Monid shared budget unavailable');
  let client, status;
  try {
    client = getHttpClient();
    if (!client && process.env.NODE_ENV !== 'production') return async () => {};
    if (!client) throw unavailable;
    status = await client.mutation(anyApi.monidBudget.reserve, { lease }, { skipQueue: true });
  } catch {
    throw unavailable;
  }
  if (status === 'cost') throw new Error('Monid stopped after unexpected cost');
  if (status === 'busy') throw new Error('Monid shared budget busy');
  if (status === 'hour' || status === 'day')
    throw new Error(`Monid shared ${status} budget exhausted`);
  // Do not start a 15s request with too little time left on the 20s lease.
  if (status !== 'reserved' || Date.now() - started >= 5_000) throw unavailable;
  return async (costBlocked) => {
    try {
      await client.mutation(
        anyApi.monidBudget.release,
        { lease, costBlocked },
        { skipQueue: true }
      );
    } catch {
      throw unavailable;
    }
  };
}
