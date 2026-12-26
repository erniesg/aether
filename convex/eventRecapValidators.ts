import { v } from 'convex/values';

export const EVENT_PLATFORM = v.union(
  v.literal('x'),
  v.literal('linkedin'),
  v.literal('youtube'),
  v.literal('reddit'),
  v.literal('tiktok')
);

const count = v.optional(v.union(v.number(), v.null()));

export const EVENT_POST_EVIDENCE = {
  source: v.optional(v.literal('monid')),
  readAt: v.optional(v.number()),
  metrics: v.object({
    likes: count,
    reposts: count,
    replies: count,
    comments: count,
    reactions: count,
    impressions: count,
    views: count,
  }),
};
