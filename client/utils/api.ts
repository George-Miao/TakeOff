export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// A document represents one logbook. Switching users starts a fresh document;
// requests from this one must never follow a changed session cookie.
let owner: string | undefined;
export function bindAccount(account: string) {
  owner = account;
}

export async function api<T>(path: string, body?: unknown, expected: string | null | undefined = owner): Promise<T> {
  const shared = path === '/api/oidc/start' || path.startsWith('/api/profile/') ||
    path === '/api/trip' || path === '/api/trip/push';
  const account = shared ? undefined : expected;
  const headers = new Headers();
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (account) headers.set('X-TakeOff-Account', account);
  const bulk = path === '/api/restore' || path === '/api/backup' || path === '/api/source';
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(bulk ? 120_000 : 45_000),
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as { error?: string } | null;
    if (response.status === 401 && account) window.dispatchEvent(new Event('needs-login'));
    throw new RequestError(error?.error ?? `Unable to complete request (${response.status}).`, response.status);
  }
  if (path === '/api/backup') return response.blob() as Promise<T>;
  const result = await response.json();
  if ((path === '/api/overview' || path === '/api/session') &&
    (typeof result?.account !== 'string' || !result.account || (account && result.account !== account))) {
    if (account) window.dispatchEvent(new Event('needs-login'));
    throw new RequestError('Sign in again to sync this device.', 401);
  }
  return result;
}
