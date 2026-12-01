import { NextResponse, type NextRequest } from 'next/server';

const DEFAULT_AVATAR_HOST = 'fabxmporizzqflnftavs.supabase.co';

function httpsOrigins(value: string | undefined): string[] {
  return (value ?? '').split(',').map(host => host.trim()).filter(Boolean)
    .filter(host => /^[A-Za-z0-9.-]+$/.test(host))
    .map(host => `https://${host}`);
}

function configuredOrigin(value: string | undefined): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.origin;
  } catch { /* Ignore malformed optional integrations. */ }
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const avatarOrigins = httpsOrigins(
    process.env.NEXT_PUBLIC_AVATAR_HOSTS || DEFAULT_AVATAR_HOST,
  );
  const connectOrigins = [
    configuredOrigin(process.env.NEXT_PUBLIC_POSTHOG_KEY
      ? process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com'
      : undefined),
    configuredOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN),
  ].filter((origin): origin is string => Boolean(origin));

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' data: ${avatarOrigins.join(' ')}`,
    "font-src 'self'",
    `connect-src 'self' ${connectOrigins.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "worker-src 'self' blob:",
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: '/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)',
};
