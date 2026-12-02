import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '../proxy';

afterEach(() => { vi.unstubAllEnvs(); });

it('emits a restrictive per-request CSP with only configured external origins', () => {
  vi.stubEnv('NEXT_PUBLIC_AVATAR_HOSTS', 'cdn.example.com');
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', '');
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://public@o1.ingest.sentry.io/1');
  const response = proxy(new NextRequest('https://quiz.example/'));
  const csp = response.headers.get('Content-Security-Policy') ?? '';

  expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
  expect(csp).toContain('img-src \'self\' data: https://cdn.example.com');
  expect(csp).toContain('connect-src \'self\' https://o1.ingest.sentry.io');
  expect(csp).not.toContain('posthog.com');
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("form-action 'self'");
});
