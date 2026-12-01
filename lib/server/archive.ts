import type { Account, Tweet } from '../types';
import { sample } from '../random';

const BASE = 'https://analytics.community-archive.org/v1';

export class ArchiveError extends Error {
  constructor(readonly status: number, readonly retryAfter: string | null) {
    super('Community Archive request failed');
  }
}

async function read<T>(path: string, params: URLSearchParams): Promise<T> {
  const key = process.env.CA_API_KEY;
  if (!key) throw new Error('Missing Community Archive API key');
  const response = await fetch(BASE + path + '?' + params, {
    headers: { Authorization: 'Bearer ' + key },
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ArchiveError(response.status, response.headers.get('Retry-After'));
  }
  return response.json();
}

async function* pages<T>(path: string, params: URLSearchParams) {
  const cursors = new Set<string>();
  while (true) {
    const page = await read<{ data: T[]; next_cursor: string | null }>(path, params);
    yield page.data;
    if (page.next_cursor === null) return;
    if (!page.next_cursor || cursors.has(page.next_cursor)) throw new Error('Invalid archive cursor');
    cursors.add(page.next_cursor);
    params.set('cursor', page.next_cursor);
  }
}

type Profile = Pick<Account, 'account_id' | 'avatar_media_url'> & {
  username: string | null;
  account_display_name: string | null;
};

function profile(row: Profile): Account | undefined {
  if (row.username) return {
    account_id: row.account_id, username: row.username,
    account_display_name: row.account_display_name ?? row.username, avatar_media_url: row.avatar_media_url,
  };
}

export async function members(): Promise<Account[]> {
  const accounts: Account[] = [];
  for await (const rows of pages<Profile & { has_archive: boolean }>('/members', new URLSearchParams({ limit: '1000' }))) {
    for (const row of rows) {
      const account = profile(row);
      if (row.has_archive && account) accounts.push(account);
    }
  }
  return accounts;
}

export async function mentioningAuthors(username: string) {
  // v1 search matches words. Check handle boundaries before accepting a candidate.
  const mention = new RegExp('(?:^|[^a-z0-9_@])@' + username + '(?![a-z0-9_])', 'i');
  const result = await read<{ data: (Profile & { full_text: string })[] }>('/tweets/search',
    new URLSearchParams({ q: '@' + username, limit: '50', sort: 'newest' }));
  const authors = new Map<string, Account>();
  for (const row of result.data) {
    const account = profile(row);
    if (account && mention.test(row.full_text)) authors.set(account.account_id, account);
  }
  return sample([...authors.values()], 4);
}

export async function randomTweet(id: string): Promise<Tweet | undefined> {
  const params = new URLSearchParams({ limit: '20', order: Math.random() < 0.5 ? 'asc' : 'desc' });
  try {
    for await (const rows of pages<Tweet>('/accounts/' + encodeURIComponent(id) + '/tweets', params)) {
      if (!rows.length) continue;
      const { tweet_id, account_id, created_at, full_text, favorite_count, retweet_count } =
        rows[Math.floor(Math.random() * rows.length)];
      return { tweet_id, account_id, created_at, full_text, favorite_count, retweet_count };
    }
  } catch (error) {
    if (!(error instanceof ArchiveError && error.status === 404)) throw error;
  }
}
