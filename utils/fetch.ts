const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

interface FetchOptions extends RequestInit {
  retries?: number;
  retryDelay?: number;
  timeoutMs?: number;
}

export class HttpError extends Error {
  constructor(public readonly status: number, public readonly retryAfterMs = 0) {
    super(`Request failed (${status}). Please try again.`);
    this.name = 'HttpError';
  }
}

function delay(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Retry transient failures on read requests; cancellation stops both fetch and backoff. */
export async function fetchWithRetry<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const { retries = 2, retryDelay = 500, timeoutMs = 12_000, ...init } = options;
  const readOnly = ['GET', 'HEAD'].includes((init.method ?? 'GET').toUpperCase());
  const retryCount = readOnly ? Math.max(0, Math.min(3, Number.isFinite(retries) ? Math.floor(retries) : 2)) : 0;

  for (let attempt = 0; ; attempt++) {
    init.signal?.throwIfAborted();
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);
    let retryAfterMs = 0;
    try {
      const response = await fetch(url, {
        ...init,
        signal: init.signal ? AbortSignal.any([init.signal, timeout.signal]) : timeout.signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        const wait = response.headers.get('Retry-After');
        retryAfterMs = wait && /^\d+$/.test(wait) ? Number(wait) * 1000 : 0;
        throw new HttpError(response.status, retryAfterMs);
      }
      try {
        return await response.json() as T;
      } catch (error) {
        if (error instanceof SyntaxError) throw new SyntaxError('The server returned an invalid response. Please try again.');
        throw error;
      }
    } catch (error) {
      init.signal?.throwIfAborted();
      const retryable = error instanceof HttpError
        ? RETRYABLE_STATUS.has(error.status)
        : error instanceof TypeError || timeout.signal.aborted;
      if (!retryable || retryAfterMs > 5000 || attempt >= retryCount) throw error;
    } finally {
      clearTimeout(timer);
    }
    await delay(Math.max(retryAfterMs, Math.min(5000, retryDelay * 2 ** attempt)), init.signal);
  }
}
