import { createHmac } from 'node:crypto';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import type { NextApiRequest, NextApiResponse } from 'next';
import type { ApiError } from '../types';
import { reportServerError } from './observability';

export type RateLimitPolicy = 'accounts' | 'mentions' | 'random-accounts' | 'random-tweet';

const LIMITS: Record<RateLimitPolicy, number> = {
  accounts: 10,
  mentions: 30,
  'random-accounts': 60,
  'random-tweet': 60,
};

let limiters: Partial<Record<RateLimitPolicy, Ratelimit>> = {};
let warnedInDevelopment = false;
let reportedMissingConfiguration = false;

function configuration() {
  const salt = process.env.RATE_LIMIT_SALT;
  if (!salt || salt.length < 32) return;
  // Select a complete pair so a token is only sent to its corresponding database.
  const { KV_REST_API_URL, KV_REST_API_TOKEN, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN } = process.env;
  if (KV_REST_API_URL && KV_REST_API_TOKEN) return { url: KV_REST_API_URL, token: KV_REST_API_TOKEN, salt };
  if (UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN) {
    return { url: UPSTASH_REDIS_REST_URL, token: UPSTASH_REDIS_REST_TOKEN, salt };
  }
}

function clientAddress(req: NextApiRequest): string {
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp) return realIp;
  const forwarded = req.headers['x-forwarded-for'];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0];
  return first?.trim() || req.socket.remoteAddress || 'unknown';
}

function limiter(policy: RateLimitPolicy, config: NonNullable<ReturnType<typeof configuration>>) {
  if (!limiters[policy]) {
    limiters[policy] = new Ratelimit({
      redis: new Redis({ url: config.url, token: config.token }),
      limiter: Ratelimit.slidingWindow(LIMITS[policy], '1 m'),
      prefix: `tweet-quiz:${policy}`,
      analytics: false,
    });
  }
  return limiters[policy];
}

function unavailable(res: NextApiResponse<ApiError>): false {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Retry-After', '60');
  res.status(503).json({ error: 'Quiz data is temporarily unavailable. Please try again.' });
  return false;
}

export async function enforceRateLimit(
  req: NextApiRequest,
  res: NextApiResponse,
  policy: RateLimitPolicy,
): Promise<boolean> {
  const config = configuration();
  if (!config) {
    if (process.env.NODE_ENV === 'production') {
      if (!reportedMissingConfiguration) {
        reportedMissingConfiguration = true;
        reportServerError(new Error('Missing rate-limit configuration'), 'rate-limit-configuration');
      }
      return unavailable(res as NextApiResponse<ApiError>);
    }
    if (!warnedInDevelopment) {
      warnedInDevelopment = true;
      console.warn('Rate limiting is disabled outside production because Upstash is not configured.');
    }
    return true;
  }

  const identifier = createHmac('sha256', config.salt).update(clientAddress(req)).digest('base64url');
  try {
    const result = await limiter(policy, config).limit(identifier);
    if (result.reason === 'timeout') return unavailable(res);
    res.setHeader('RateLimit-Limit', String(result.limit));
    res.setHeader('RateLimit-Remaining', String(result.remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil(result.reset / 1000)));
    if (result.success) return true;
    const retryAfter = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
    return false;
  } catch (error) {
    reportServerError(error, 'rate-limit-check');
    return unavailable(res as NextApiResponse<ApiError>);
  }
}

/** Test-only reset for module-level clients. */
export function resetRateLimiters() {
  limiters = {};
  warnedInDevelopment = false;
  reportedMissingConfiguration = false;
}
