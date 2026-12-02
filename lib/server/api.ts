import { ArchiveError } from './archive';
import type { NextApiRequest, NextApiResponse } from 'next';
import { reportServerError } from './observability';

export function allowGet(req: NextApiRequest, res: NextApiResponse): boolean {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return true;
  res.setHeader('Allow', 'GET');
  res.status(405).json({ error: 'Method not allowed' });
  return false;
}

export function serverError(res: NextApiResponse, context: string, error: unknown) {
  if (error instanceof ArchiveError && (error.status === 429 || error.status === 503)) {
    const delay = error.retryAfter;
    res.setHeader('Retry-After', delay && /^\d+$/.test(delay) ? delay : '5');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(error.status).json({ error: 'Archive temporarily busy. Please try again shortly.' });
  }
  reportServerError(error, context);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(500).json({ error: 'Unable to load quiz data. Please try again.' });
}
