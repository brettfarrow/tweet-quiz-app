import type { NextApiRequest, NextApiResponse } from 'next';
import type { Tweet, ApiError } from '@/lib/types';
import { isAccountId } from '@/lib/validation';
import { randomTweet } from '@/lib/server/archive';
import { allowGet, serverError } from '@/lib/server/api';
import { enforceRateLimit } from '@/lib/server/rate-limit';

export default async function handler(req: NextApiRequest, res: NextApiResponse<Tweet | ApiError>) {
  if (!allowGet(req, res)) return;
  const accountId = req.query.account_id;
  if (!isAccountId(accountId)) return res.status(400).json({ error: 'A valid account_id is required' });
  if (!(await enforceRateLimit(req, res, 'random-tweet'))) return;

  try {
    const tweet = await randomTweet(accountId);
    if (!tweet) return res.status(404).json({ error: 'No tweets found for this account' });
    return res.status(200).json(tweet);
  } catch (error) {
    return serverError(res, 'Unable to load a tweet', error);
  }
}
