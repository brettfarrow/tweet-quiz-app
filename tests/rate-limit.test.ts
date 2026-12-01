import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NextApiRequest, NextApiResponse } from 'next';

const { limit, redis } = vi.hoisted(() => ({ limit: vi.fn(), redis: vi.fn() }));

vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: class {
    static slidingWindow = vi.fn(() => 'window');
    limit = limit;
  },
}));
vi.mock('@upstash/redis', () => ({ Redis: class { constructor(options: unknown) { redis(options); } } }));
vi.mock('../lib/server/observability', () => ({ reportServerError: vi.fn() }));

import { enforceRateLimit, resetRateLimiters } from '../lib/server/rate-limit';

function request(ip = '203.0.113.8') {
  return { headers: { 'x-real-ip': ip }, socket: {} } as unknown as NextApiRequest;
}

function response() {
  return {
    setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(),
  } as unknown as NextApiResponse;
}

beforeEach(() => {
  vi.stubEnv('KV_REST_API_URL', '');
  vi.stubEnv('KV_REST_API_TOKEN', '');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token');
  vi.stubEnv('RATE_LIMIT_SALT', 'a-sufficiently-long-random-salt-value');
  limit.mockReset();
  resetRateLimiters();
});
afterEach(() => { vi.unstubAllEnvs(); });

it('hashes the client address and emits standard limit headers', async () => {
  limit.mockResolvedValue({ success: true, limit: 60, remaining: 59, reset: Date.now() + 60_000 });
  const res = response();
  await expect(enforceRateLimit(request(), res, 'random-tweet')).resolves.toBe(true);
  expect(limit).toHaveBeenCalledOnce();
  expect(redis).toHaveBeenCalledWith({ url: 'https://redis.example', token: 'token' });
  expect(limit.mock.calls[0][0]).not.toContain('203.0.113.8');
  expect(res.setHeader).toHaveBeenCalledWith('RateLimit-Remaining', '59');
});

it('uses the connected integration write pair when both configurations exist', async () => {
  vi.stubEnv('KV_REST_API_URL', 'https://kv.example');
  vi.stubEnv('KV_REST_API_TOKEN', 'fixture-write');
  vi.stubEnv('KV_REST_API_READ_ONLY_TOKEN', 'fixture-read');
  limit.mockResolvedValue({ success: true, limit: 10, remaining: 9, reset: Date.now() + 60_000 });
  await expect(enforceRateLimit(request(), response(), 'accounts')).resolves.toBe(true);
  expect(redis).toHaveBeenCalledWith({ url: 'https://kv.example', token: 'fixture-write' });
});

it('rejects incomplete pairs even with a read-only token and native Redis URL', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('KV_REST_API_URL', 'https://kv.example');
  vi.stubEnv('KV_REST_API_READ_ONLY_TOKEN', 'fixture-read');
  vi.stubEnv('REDIS_URL', 'rediss://kv.example');
  const res = response();
  await expect(enforceRateLimit(request(), res, 'accounts')).resolves.toBe(false);
  expect(res.status).toHaveBeenCalledWith(503);
  expect(redis).not.toHaveBeenCalled();
});

it('returns 503 when the SDK allows a request because Redis timed out', async () => {
  limit.mockResolvedValue({ success: true, reason: 'timeout', reset: 0, remaining: 0, limit: 0 });
  const res = response();
  await expect(enforceRateLimit(request(), res, 'accounts')).resolves.toBe(false);
  expect(res.status).toHaveBeenCalledWith(503);
  expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '60');
});

it('returns 429 with Retry-After when the limit is exhausted', async () => {
  limit.mockResolvedValue({ success: false, limit: 10, remaining: 0, reset: Date.now() + 30_000 });
  const res = response();
  await expect(enforceRateLimit(request(), res, 'accounts')).resolves.toBe(false);
  expect(res.status).toHaveBeenCalledWith(429);
  expect(res.setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));
  expect(res.json).toHaveBeenCalledWith({ error: 'Too many requests. Please try again shortly.' });
});

it('fails closed in production when shared rate limiting is not configured', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  const res = response();
  await expect(enforceRateLimit(request(), res, 'accounts')).resolves.toBe(false);
  expect(limit).not.toHaveBeenCalled();
  expect(res.status).toHaveBeenCalledWith(503);
  expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '60');
});
