import { internalMutationGeneric } from 'convex/server';
import { v } from 'convex/values';

// Convex serializes competing reservations on this singleton, including its creation.
export const reserve = internalMutationGeneric({
  args: { lease: v.string() },
  handler: async (ctx, { lease }) => {
    const row = await ctx.db.query('monidBudget').unique();
    const now = Date.now();
    if (row?.costBlocked) return 'cost';
    if (row && row.leaseUntil > now) return 'busy';
    const calls: number[] = (row?.calls ?? []).filter((t: number) => t > now - 3_600_000);
    const day = new Date(now).toISOString().slice(0, 10);
    const dayUsed = row?.day === day ? row.dayUsed : 0;
    if (calls.length >= 40) return 'hour';
    if (dayUsed >= 150) return 'day';
    // One 15s request plus leeway. A terminated worker cannot hold the lease forever.
    const next = {
      calls: [...calls, now],
      day,
      dayUsed: dayUsed + 1,
      costBlocked: false,
      lease,
      leaseUntil: now + 20_000,
    };
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert('monidBudget', next);
    return 'reserved';
  },
});

export const release = internalMutationGeneric({
  args: { lease: v.string(), costBlocked: v.boolean() },
  handler: async (ctx, { lease, costBlocked }) => {
    const row = await ctx.db.query('monidBudget').unique();
    if (!row) throw new Error('Missing Monid budget');
    // Even a late cost report must stop future attempts. Never unlock a newer request.
    if (row.lease === lease || costBlocked) {
      await ctx.db.patch(row._id, {
        ...(row.lease === lease && { lease: undefined, leaseUntil: undefined }),
        costBlocked: row.costBlocked || costBlocked,
      });
    }
  },
});
