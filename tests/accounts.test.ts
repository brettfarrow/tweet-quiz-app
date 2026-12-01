import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
beforeEach(() => {
  vi.resetModules();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('CA_API_KEY', 'fixture');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('coalesces and caches member pages, continuing even after an empty page', async () => {
  const author = { account_id: '123', username: 'alice', account_display_name: 'A', avatar_media_url: null };
  fetchMock.mockResolvedValueOnce(Response.json({ data: [], next_cursor: 'a+b' }))
    .mockResolvedValueOnce(Response.json({ data: [
      { ...author, has_archive: true }, { ...author, account_id: '2', has_archive: false },
    ], next_cursor: null }));
  const { getAccounts } = await import('../lib/server/accounts');
  const [first, concurrent] = await Promise.all([getAccounts(), getAccounts()]);
  expect(first.data).toEqual([author]);
  expect(concurrent).toBe(first);
  expect(await getAccounts()).toBe(first);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock).toHaveBeenLastCalledWith('https://analytics.community-archive.org/v1/members?limit=1000&cursor=a%2Bb',
    expect.objectContaining({ headers: { Authorization: 'Bearer fixture' }, redirect: 'error' }));
});

it('retries a directory fill after an upstream failure', async () => {
  fetchMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Response.json({ data: [], next_cursor: null }));
  const { getAccounts } = await import('../lib/server/accounts');
  await expect(getAccounts()).rejects.toThrow('offline');
  await expect(getAccounts()).resolves.toMatchObject({ data: [] });
});

it('samples a timeline after a withdrawn page and projects quiz fields only', async () => {
  const tweet = { tweet_id: '456', account_id: '123', full_text: 'hi', created_at: '2026-01-01',
    retweet_count: 0, favorite_count: 1 };
  fetchMock.mockResolvedValueOnce(Response.json({ data: [], next_cursor: 'older' }))
    .mockResolvedValueOnce(Response.json({ data: [{ ...tweet, mentioned_account_ids: ['2'] }], next_cursor: null }));
  const { randomTweet } = await import('../lib/server/archive');
  expect(await randomTweet('123')).toEqual(tweet);
  expect(fetchMock.mock.calls[1][0]).toMatch(/\/accounts\/123\/tweets\?.*cursor=older/);
});
