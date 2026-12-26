// Shared by the collector, Convex and model projection. Never copy a supplier path.
export function monidLink(platform: unknown, postId: unknown): string | undefined {
  if (typeof postId !== 'string' || !postId.startsWith(`${platform}_`)) return;
  const id = postId.slice(postId.indexOf('_') + 1);
  if (platform === 'reddit' && /^[a-z0-9]+$/i.test(id)) return `https://www.reddit.com/comments/${id}/`;
  if (platform === 'youtube' && /^[\w-]+$/.test(id)) return `https://www.youtube.com/watch?v=${id}`;
  if (platform === 'tiktok' && /^\d+$/.test(id)) return '';
}

export const MONID_RETENTION_MS = 30 * 86_400_000;

export function currentPost(post: { source?: string; readAt?: number }) {
  return post.source !== 'monid' || (post.readAt ?? 0) > Date.now() - MONID_RETENTION_MS;
}
