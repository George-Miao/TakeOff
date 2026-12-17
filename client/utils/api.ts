export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(path === '/api/restore' || path === '/api/backup' ? 120_000 : 45_000),
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as { error?: string } | null;
    if (response.status === 401 && path !== '/api/login') window.dispatchEvent(new Event('needs-login'));
    throw new RequestError(error?.error ?? `Unable to complete request (${response.status}).`, response.status);
  }
  return response.json() as Promise<T>;
}
