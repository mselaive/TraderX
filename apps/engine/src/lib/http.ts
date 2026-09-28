export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    body: string,
  ) {
    super(`HTTP ${status} en ${url}: ${body.slice(0, 200)}`);
    this.name = "HttpError";
  }
}

interface RequestOptions {
  timeoutMs?: number;
  retries?: number;
  headers?: Record<string, string>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function backoffMs(attempt: number, retryAfter?: string | null): number {
  const seconds = retryAfter ? Number.parseFloat(retryAfter) : Number.NaN;
  if (Number.isFinite(seconds)) return Math.min(seconds * 1000, 30_000);
  return 500 * 2 ** attempt;
}

async function request(url: string, accept: string, options: RequestOptions): Promise<Response> {
  const { timeoutMs = 15_000, retries = 2, headers = {} } = options;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept, "user-agent": "tradex-engine/0.1", ...headers },
      });
      if (response.ok) return response;
      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < retries) {
        await sleep(backoffMs(attempt, response.headers.get("retry-after")));
        continue;
      }
      throw new HttpError(response.status, url, await response.text());
    } catch (error) {
      if (error instanceof HttpError || attempt >= retries) throw error;
      await sleep(backoffMs(attempt));
    }
  }
}

export async function fetchJson<T>(url: string, options: RequestOptions = {}): Promise<T> {
  const response = await request(url, "application/json", options);
  return (await response.json()) as T;
}

export async function fetchText(url: string, options: RequestOptions = {}): Promise<string> {
  const response = await request(url, "application/rss+xml, application/xml, text/xml, */*", options);
  return response.text();
}
