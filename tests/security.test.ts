import { describe, expect, it } from 'vitest';
import type { ErrorEvent } from '@sentry/nextjs';
import { avatarHosts, safeImageUrl } from '../lib/avatar';
import { beforeSend } from '../lib/sentry';

describe('avatar URL policy', () => {
  const allowed = avatarHosts('cdn.example.com');

  it('accepts only credential-free HTTPS URLs from configured hosts', () => {
    expect(safeImageUrl('https://cdn.example.com/avatar.png', allowed)).toBe('https://cdn.example.com/avatar.png');
    for (const value of [
      'http://cdn.example.com/avatar.png',
      'https://user:pass@cdn.example.com/avatar.png',
      'https://evil.example/avatar.png',
      'https://127.0.0.1/avatar.png',
      'https://cdn.example.com:444/avatar.png',
      'not a URL',
    ]) expect(safeImageUrl(value, allowed)).toBeUndefined();
  });
});

describe('Sentry privacy filter', () => {
  it('removes request data and redacts identifiers, credentials, and URL queries', () => {
    const jwt = `eyJ${'a'.repeat(20)}.${'b'.repeat(20)}.${'c'.repeat(12)}`;
    const event: ErrorEvent = {
      type: undefined,
      message: `Failed with ${jwt} cak_fixture_123`,
      user: { username: 'alice', ip_address: '192.0.2.1' },
      request: {
        url: 'https://quiz.example/api/mentions?username=alice',
        headers: { authorization: `Bearer ${jwt}` },
        cookies: { session: 'secret' },
        query_string: 'username=alice',
        data: { account_id: '123' },
      },
      extra: { username: 'alice', nested: { api_key: 'secret', safe: 'value' } },
      breadcrumbs: [{ data: { url: 'https://quiz.example/api?account_id=123', token: jwt } }],
    };

    const result = beforeSend(event);
    expect(result.user).toBeUndefined();
    expect(result.request).toEqual({ url: 'https://quiz.example/api/mentions' });
    expect(result.message).not.toContain(jwt);
    expect(result.message).not.toContain('cak_fixture_123');
    expect(result.extra).toEqual({ username: '[Filtered]', nested: { api_key: '[Filtered]', safe: 'value' } });
    expect(result.breadcrumbs?.[0].data).toEqual({ url: 'https://quiz.example/api', token: '[Filtered]' });
  });
});
