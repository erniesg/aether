import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { reserveMonidAttempt } from './monid-budget';

const limit = (max: number) => z.number().int().min(1).max(max).optional();
const handle = z.string().min(1).max(200);
const query = z.string().min(1).max(200);
const post = z.string().min(3).max(500);
const channel = z.string().min(2).max(500);
const youtube = z.string().min(11).max(500);
const tiktok = z.string().min(15).max(500);
const postedWithin = z
  .enum(['yesterday', 'this-week', 'this-month', 'this-year', 'all-time'])
  .optional();

// The schema keys are the entire allowlist. Never infer permissions from a path prefix.
const inputs = {
  '/free/reddit/search': z.object({
    query: z.string().min(1).max(300),
    limit: limit(25),
    postedWithin,
    sort: z.enum(['relevance', 'new', 'top', 'comments']).optional(),
  }),
  '/free/reddit/subreddit-posts': z.object({
    subreddit: z.string().min(2).max(200),
    limit: limit(25),
    postedWithin,
    sort: z.enum(['hot', 'new', 'top']).optional(),
  }),
  '/free/reddit/post': z.object({ post }),
  '/free/reddit/comments': z.object({ post, limit: limit(25) }),
  '/free/reddit/user': z.object({ handle }),
  '/free/tiktok/search': z.object({
    query,
    limit: limit(20),
    postedWithin: z
      .enum(['yesterday', 'this-week', 'this-month', 'last-3-months', 'last-6-months'])
      .optional(),
    sortBy: z.enum(['relevance', 'most-liked', 'date-posted']).optional(),
  }),
  '/free/tiktok/profile': z.object({ handle }),
  '/free/tiktok/videos': z.object({ handle, limit: limit(10) }),
  '/free/tiktok/video': z.object({ video: tiktok }),
  '/free/tiktok/comments': z.object({ video: tiktok, limit: limit(20) }),
  '/free/tiktok/transcript': z.object({ video: tiktok }),
  '/free/youtube/search': z.object({ query, limit: limit(10) }),
  '/free/youtube/video': z.object({ video: youtube }),
  '/free/youtube/transcript': z.object({
    video: youtube,
    language: z
      .string()
      .regex(/^[A-Za-z]{2}$/)
      .optional(),
  }),
  '/free/youtube/comments': z.object({ video: youtube, limit: limit(20) }),
  '/free/youtube/channel': z.object({ channel }),
  '/free/youtube/channel-videos': z.object({ channel, limit: limit(10) }),
};

export type MonidEndpoint = keyof typeof inputs;
export const MONID_ENDPOINTS = Object.freeze(Object.keys(inputs) as MonidEndpoint[]);

function serverKey() {
  return typeof window === 'undefined' ? process.env.MONID_API_KEY?.trim() : undefined;
}

export function isMonidConfigured() {
  return Boolean(serverKey());
}

// Local to this worker. Reserve synchronously before every attempt, including retries.
let calls: number[] = [];
let day = '';
let dayUsed = 0;
let retryAt = 0;
let costBlocked = false;

export function getMonidBudget() {
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    dayUsed = 0;
  }
  calls = calls.filter((time) => time > now - 3_600_000);
  return {
    hourUsed: calls.length,
    hourLimit: 40,
    dayUsed,
    dayLimit: 150,
    costBlocked,
    retryAfterSeconds: Math.max(0, Math.ceil((retryAt - now) / 1000)),
  };
}

function reserve() {
  const budget = getMonidBudget();
  if (costBlocked) throw new Error('Monid stopped after an unexpected or unknown cost');
  if (budget.retryAfterSeconds)
    throw new Error(`Monid RATE_LIMITED. Wait ${budget.retryAfterSeconds}s`);
  if (budget.hourUsed >= budget.hourLimit) throw new Error('Monid local hourly budget exhausted');
  if (dayUsed >= budget.dayLimit) throw new Error('Monid local day budget exhausted');
  calls.push(Date.now());
  dayUsed++;
}

const counts = new Set([
  'likes',
  'comments',
  'shares',
  'replies',
  'views',
  'followers',
  'following',
  'posts',
]);
const identifiers = new Set(['id', 'videoId', 'channelId', 'url', 'postedAt', 'joinedAt']);

function metadataOnly(output: unknown): unknown {
  if (Array.isArray(output)) return output.map(metadataOnly);
  if (!output || typeof output !== 'object') return null;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(output)) {
    if (counts.has(key) && (typeof value === 'number' || value === null)) {
      result[key] = value;
    } else if (identifiers.has(key) && (typeof value === 'string' || value === null)) {
      result[key] = value;
    } else if (
      ['posts', 'videos', 'items', 'results', 'comments', 'data'].includes(key) &&
      Array.isArray(value)
    ) {
      result[key] = value.map(metadataOnly);
    }
  }
  return result;
}

interface MonidResponse {
  code?: string;
  status?: string;
  outcome?: string;
  cost?: { value?: number | string | null } | null;
  retryAfterSeconds?: number;
  retryAfter?: number;
  error?: { code?: string; retryAfterSeconds?: number };
  providerResponse?: { error?: { error?: { code?: string; retryAfterSeconds?: number } } };
  output?: unknown;
}

export class MonidOutputError extends Error {}

// Platform collectors run in parallel. Wait for the preceding Monid response
// so a cost stop or cooldown takes effect before any other request starts.
const attemptTimeout = 15_000;
let pending: { done: Promise<void>; until: number } | undefined;

export async function runMonid<E extends MonidEndpoint>(
  endpoint: E,
  input: z.input<(typeof inputs)[E]>,
  fetcher: typeof fetch = fetch,
  options: { includeMonidContentForRun?: boolean; signal?: AbortSignal } = {}
): Promise<{ output: unknown; budget: ReturnType<typeof getMonidBudget> }> {
  if (!MONID_ENDPOINTS.includes(endpoint)) throw new Error('Monid endpoint not allowed');
  const fields = inputs[endpoint].strict().safeParse(input);
  if (!fields.success) throw new Error('Invalid Monid input');
  const key = serverKey();
  if (!key) throw new Error('Monid is not configured');
  const body = JSON.stringify({ provider: 'sft', endpoint, input: fields.data });
  const { signal } = options;
  const includeContent = options.includeMonidContentForRun === true;
  // A cancelled worker request may take its timers with it. Each waiter owns
  // its timeout and rechecks the slot in case another waiter acquired it.
  while (pending && !signal?.aborted) {
    const owner = pending;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      owner.done,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, Math.max(0, owner.until - Date.now()));
      }),
    ]);
    clearTimeout(timer);
    if (pending === owner) pending = undefined;
  }
  if (signal?.aborted) throw new Error('Monid request cancelled');
  const until = Date.now() + 2 * attemptTimeout;
  const request = dispatch(body, key, fetcher, includeContent, until, signal);
  pending = {
    done: request.then(
      () => undefined,
      () => undefined
    ),
    until,
  };
  const response = await request;
  if (!endpoint.endsWith('/search') || Array.isArray(response.output)) return response;
  const wrapper = response.output as Record<string, unknown> | null;
  const rows = ['posts', 'videos', 'items', 'results', 'data']
    .map((key) => wrapper?.[key]).find(Array.isArray);
  if (!rows) throw new MonidOutputError('Monid search failed: expected a list of posts or videos');
  return { ...response, output: rows };
}

async function dispatch(
  body: string,
  key: string,
  fetcher: typeof fetch,
  includeContent: boolean,
  until: number,
  signal?: AbortSignal
) {
  const headers = {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    'Idempotency-Key': randomUUID(),
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    if (Date.now() >= until) throw new Error('Monid request timed out');
    reserve();
    const release = await reserveMonidAttempt();
    let response: Response;
    let data: MonidResponse;
    try {
      if (Date.now() >= until) throw new Error('Monid request timed out');
      if (signal?.aborted) throw new Error('Monid request cancelled');
      const timeout = AbortSignal.timeout(Math.min(attemptTimeout, until - Date.now()));
      try {
        response = await fetcher('https://api.monid.ai/v1/run', {
          method: 'POST',
          headers,
          body,
          cache: 'no-store',
          redirect: 'error',
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        data = (await response.json().catch(() => null)) ?? {};
      } catch (error) {
        // Transport errors may quote the request headers.
        if (signal?.aborted || (error instanceof Error && error.name === 'AbortError'))
          throw new Error('Monid request cancelled');
        if (attempt === 0) continue;
        throw new Error('Monid request failed or timed out');
      }

      const cost = data.cost?.value;
      if (
        cost !== 0 &&
        (data.cost !== undefined || data.outcome === 'SUCCEEDED' || data.outcome === 'SUCCESS')
      ) {
        costBlocked = true;
        const amount = Number(cost);
        throw new Error(
          amount > 0
            ? `Monid stopped after unexpected cost ${amount}`
            : 'Monid stopped: unknown cost'
        );
      }
    } finally {
      await release(costBlocked);
    }
    const providerError = data.providerResponse?.error?.error;
    if (
      response.status === 429 ||
      [data.code, data.status, data.outcome, data.error?.code, providerError?.code].includes(
        'RATE_LIMITED'
      )
    ) {
      const wait = Number(
        data.retryAfterSeconds ??
          data.retryAfter ??
          data.error?.retryAfterSeconds ??
          providerError?.retryAfterSeconds ??
          response.headers.get('Retry-After')
      );
      const seconds = Number.isFinite(wait) && wait > 0 ? Math.ceil(wait) : 60;
      retryAt = Math.max(retryAt, Date.now() + seconds * 1000);
      throw new Error(`Monid RATE_LIMITED. Wait ${seconds}s`);
    }
    if (
      response.status === 404 &&
      data.status === 'COMPLETED' &&
      data.outcome === 'FAILED' &&
      providerError?.code === 'not_found'
    ) {
      return { output: [], budget: getMonidBudget() };
    }
    if (response.status >= 500 && attempt === 0) continue;
    if (
      !response.ok ||
      data.status !== 'COMPLETED' ||
      (data.outcome !== 'SUCCEEDED' && data.outcome !== 'SUCCESS')
    ) {
      throw new Error(`Monid run failed (HTTP ${response.status})`);
    }
    if (data.output === undefined) {
      throw new MonidOutputError('Monid returned no output, expected a result object or list');
    }
    if (JSON.stringify(data.output).includes(key)) throw new Error('Monid returned unsafe data');
    return {
      output: includeContent ? data.output : metadataOnly(data.output),
      budget: getMonidBudget(),
    };
  }
  throw new Error('Monid request failed');
}
