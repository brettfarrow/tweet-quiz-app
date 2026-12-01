import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NextApiRequest, NextApiResponse } from 'next';
import accountsHandler from '../pages/api/accounts';
import randomAccountsHandler from '../pages/api/random-accounts';
import mentionsHandler from '../pages/api/mentions';
import tweetHandler from '../pages/api/random-tweet';
import { getAccounts } from '../lib/server/accounts';
import { enforceRateLimit } from '../lib/server/rate-limit';

const archiveFetch = vi.fn();
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
vi.mock('../lib/server/accounts', () => ({ getAccounts: vi.fn() }));
vi.mock('../lib/server/rate-limit', () => ({ enforceRateLimit: vi.fn().mockResolvedValue(true) }));

function request(query: NextApiRequest['query'] = {}, method = 'GET') {
  return { method, query } as NextApiRequest;
}
function response() {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn() };
  return res as unknown as NextApiResponse;
}
beforeEach(() => {
  archiveFetch.mockReset();
  vi.stubGlobal('fetch', archiveFetch);
  vi.stubEnv('CA_API_KEY', 'fixture');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

it.each([accountsHandler, randomAccountsHandler, mentionsHandler, tweetHandler])('rejects unsupported methods without querying the database', async handler => {
  const res = response();
  await handler(request({}, 'POST'), res);
  expect(res.status).toHaveBeenCalledWith(405);
  expect(res.setHeader).toHaveBeenCalledWith('Allow', 'GET');
  expect(archiveFetch).not.toHaveBeenCalled();
  expect(getAccounts).not.toHaveBeenCalled();
});

it.each([{ account_id: ['1', '2'] }, { account_id: 'bad' }, {}])('validates tweet parameters before database access', async query => {
  const res = response();
  await tweetHandler(request(query), res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(archiveFetch).not.toHaveBeenCalled();
});

it('treats an unknown mentioned user as an empty result, not a server error', async () => {
  archiveFetch.mockResolvedValue(Response.json({ data: [], next_offset: null }));
  const res = response();
  await mentionsHandler(request({ username: '@alice' }), res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.json).toHaveBeenCalledWith([]);
});

it('rejects a username with query syntax', async () => {
  const res = response();
  await mentionsHandler(request({ username: 'alice&extra=1' }), res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(archiveFetch).not.toHaveBeenCalled();
});

it('hides database details and never caches errors', async () => {
  archiveFetch.mockResolvedValue(new Response('secret upstream details', { status: 401 }));
  const res = response();
  await tweetHandler(request({ account_id: '1' }), res);
  expect(res.status).toHaveBeenCalledWith(500);
  expect(res.json).toHaveBeenCalledWith({ error: 'Unable to load quiz data. Please try again.' });
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
});

it('returns 404 for an empty archive without a second database query', async () => {
  archiveFetch.mockResolvedValue(Response.json({ data: [], next_cursor: null }));
  const res = response();
  await tweetHandler(request({ account_id: '1' }), res);
  expect(res.status).toHaveBeenCalledWith(404);
  expect(archiveFetch).toHaveBeenCalledTimes(1);
});

it('samples accounts through shared data access without an internal HTTP request', async () => {
  const accounts = Array.from({ length: 6 }, (_, i) => ({ account_id: String(i), username: String(i), account_display_name: String(i) }));
  vi.mocked(getAccounts).mockResolvedValue({ data: accounts, lastUpdated: 'today' });
  const res = response();
  await randomAccountsHandler(request(), res);
  const selected = vi.mocked(res.json).mock.calls[0][0] as typeof accounts;
  expect(selected).toHaveLength(4);
  expect(new Set(selected.map(account => account.account_id)).size).toBe(4);
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
});

it('stops before database access when the shared rate limit is exceeded', async () => {
  vi.mocked(enforceRateLimit).mockResolvedValueOnce(false);
  const res = response();
  await tweetHandler(request({ account_id: '1' }), res);
  expect(enforceRateLimit).toHaveBeenCalledWith(expect.anything(), res, 'random-tweet');
  expect(archiveFetch).not.toHaveBeenCalled();
});

it('returns distinct authors of exact mentions with their v1 profile fields', async () => {
  const author = { account_id: '1', username: 'bob', account_display_name: null, avatar_media_url: null };
  archiveFetch.mockResolvedValue(Response.json({ data: [
    { ...author, full_text: 'hello @ALICE!' }, { ...author, full_text: '@alice' },
    { ...author, username: 'eve', account_id: '2', full_text: 'alice @alice2' },
  ] }));
  const res = response();
  await mentionsHandler(request({ username: 'alice' }), res);
  expect(res.json).toHaveBeenCalledWith([{ ...author, account_display_name: 'bob' }]);
});

it('forwards archive backoff without exposing upstream diagnostics', async () => {
  archiveFetch.mockResolvedValue(new Response('private', { status: 429, headers: { 'Retry-After': '45' } }));
  const res = response();
  await tweetHandler(request({ account_id: '1' }), res);
  expect(res.status).toHaveBeenCalledWith(429);
  expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '45');
  expect(archiveFetch).toHaveBeenCalledTimes(1);
});
