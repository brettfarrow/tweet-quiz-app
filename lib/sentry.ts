import type { ErrorEvent } from '@sentry/nextjs';

const SECRET_VALUE = /\b(?:cak_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}|sb_(?:secret|publishable)_[A-Za-z0-9_-]+)\b/g;
const DSN_VALUE = /https:\/\/[^\s/@]+@[^\s/]+\.ingest(?:\.[^\s/]+)?\.sentry\.io\/\d+/gi;
const SENSITIVE_KEY = /(?:auth|cookie|credential|password|secret|token|api[_-]?key|username|account[_-]?id)/i;

function withoutQuery(value: string): string {
  try {
    const url = new URL(value, 'https://local.invalid');
    url.search = '';
    url.hash = '';
    return url.origin === 'https://local.invalid' ? url.pathname : url.toString();
  } catch {
    return value.split(/[?#]/, 1)[0];
  }
}

function redactString(value: string): string {
  const redacted = value.replace(SECRET_VALUE, '[Filtered]').replace(DSN_VALUE, '[Filtered]');
  if (/^https?:\/\//i.test(redacted) || redacted.startsWith('/')) return withoutQuery(redacted);
  return redacted.replace(/https?:\/\/[^\s]+/gi, url => withoutQuery(url));
}

function redactObject(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactString(value);
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(item => redactObject(item, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key, SENSITIVE_KEY.test(key) ? '[Filtered]' : redactObject(item, depth + 1),
  ]));
}

/** Last-resort SDK-side filtering in addition to Sentry's server-side data scrubber. */
export function beforeSend(event: ErrorEvent): ErrorEvent {
  delete event.user;
  if (event.request) {
    if (event.request.url) event.request.url = withoutQuery(event.request.url);
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.headers;
    delete event.request.query_string;
  }
  event.extra = redactObject(event.extra) as ErrorEvent['extra'];
  event.contexts = redactObject(event.contexts) as ErrorEvent['contexts'];
  event.breadcrumbs = event.breadcrumbs?.map(crumb => ({
    ...crumb,
    message: crumb.message ? redactString(crumb.message) : crumb.message,
    data: redactObject(crumb.data) as typeof crumb.data,
  }));
  if (event.message) event.message = redactString(event.message);
  for (const value of event.exception?.values ?? []) {
    if (value.value) value.value = redactString(value.value);
  }
  return event;
}

export const privacyOptions = {
  sendDefaultPii: false,
  tracesSampleRate: 0,
  enableLogs: false,
  beforeSend,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    graphQL: { document: false, variables: false },
  },
};
