import type { AccountResponse } from '../types';
import { members } from './archive';

const CACHE_TTL_MS = 60 * 60 * 1000;
let cached: { response: AccountResponse; expiresAt: number } | undefined;
let pending: Promise<AccountResponse> | undefined;

async function fetchAccounts(): Promise<AccountResponse> {
  return { data: await members(), lastUpdated: new Date().toISOString() };
}

/** Per-process cache; concurrent misses share one database request sequence. */
export async function getAccounts(): Promise<AccountResponse> {
  if (cached && cached.expiresAt > Date.now()) return cached.response;
  if (!pending) {
    pending = fetchAccounts().then(response => {
      cached = { response, expiresAt: Date.now() + CACHE_TTL_MS };
      return response;
    }).finally(() => { pending = undefined; });
  }
  return pending;
}
