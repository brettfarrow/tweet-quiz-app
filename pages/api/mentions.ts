import type { NextApiRequest, NextApiResponse } from 'next';
import type { Account, ApiError } from '@/lib/types';
import { normalizeUsername } from '@/lib/validation';
import { mentioningAuthors } from '@/lib/server/archive';
import { allowGet, serverError } from '@/lib/server/api';
import { enforceRateLimit } from '@/lib/server/rate-limit';

export default async function handler(req: NextApiRequest, res: NextApiResponse<Account[] | ApiError>) {
  if (!allowGet(req, res)) return;
  const username = normalizeUsername(req.query.username);
  if (!username) return res.status(400).json({ error: 'A valid username is required' });
  if (!(await enforceRateLimit(req, res, 'mentions'))) return;

  try {
    return res.status(200).json(await mentioningAuthors(username));
  } catch (error) {
    return serverError(res, 'Unable to load mentions', error);
  }
}
