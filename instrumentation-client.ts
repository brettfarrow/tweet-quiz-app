import * as Sentry from '@sentry/nextjs';
import { privacyOptions } from '@/lib/sentry';

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT,
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 0,
  ...privacyOptions,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
