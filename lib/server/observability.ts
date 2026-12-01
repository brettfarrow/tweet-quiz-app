import * as Sentry from '@sentry/nextjs';

export function reportServerError(error: unknown, operation: string, level: 'error' | 'warning' = 'error') {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) {
    console.error(`${operation} failed`);
    return;
  }
  Sentry.withScope(scope => {
    scope.setLevel(level);
    scope.setTag('operation', operation);
    Sentry.captureException(error);
  });
}
