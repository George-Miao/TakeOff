import * as client from 'openid-client';
import { isOwnerPage, paths } from '../shared/navigation';

export interface OidcConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  sub?: string;
}

export function readOidc(env: Record<string, string | undefined>): OidcConfig | undefined {
  const { OIDC_ISSUER: issuer, OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: clientSecret, OIDC_SUB: sub } = env;
  if (!issuer?.trim() || !clientId?.trim() || !clientSecret?.trim()) return;
  return { issuer, clientId, clientSecret, sub: sub || undefined };
}

const callback = '/api/oidc/callback';
const cookie = 'take_off_oidc';
const lifetime = 600;

type Login = {
  returnTo: string;
  expires: number;
  expectedState: string;
  expectedNonce: string;
  pkceCodeVerifier: string;
};

function loopback(url: URL) {
  return url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
}

export function createOidc(config: OidcConfig, origin: string, issue: (headers: Headers, subject: string) => void) {
  if (config.sub && !config.sub.trim()) throw new Error('OIDC_SUB must be an exact subject or unset.');
  const app = origin && URL.parse(origin);
  if (!app || (app.protocol !== 'https:' && !loopback(app))) throw new Error('OIDC requires an HTTPS PUBLIC_URL.');
  const issuer = URL.parse(config.issuer);
  if (
    !issuer || issuer.username || issuer.password || issuer.search || issuer.hash || issuer.pathname.includes('/.well-known/') ||
    (issuer.protocol !== 'https:' && !(loopback(app) && loopback(issuer)))
  ) throw new Error('Set OIDC_ISSUER to the HTTPS issuer identifier, not the discovery URL.');

  const redirect = new URL(callback, app).href;
  const attrs = `Path=${callback}; SameSite=Lax; HttpOnly${app.protocol === 'https:' ? '; Secure' : ''}`;
  const pending = new Map<string, Login>();
  const basic = client.ClientSecretBasic(config.clientSecret);
  const post = client.ClientSecretPost(config.clientSecret);
  const authenticate: client.ClientAuth = (server, ...args) => {
    const methods = server.token_endpoint_auth_methods_supported;
    const auth = methods?.includes('client_secret_post') && !methods.includes('client_secret_basic') ? post : basic;
    auth(server, ...args);
  };
  const execute = [client.enableNonRepudiationChecks];
  if (loopback(issuer)) execute.push(client.allowInsecureRequests);

  // An issuer outage must not prevent startup or invalidate existing sessions.
  let discovery: Promise<client.Configuration> | undefined;
  const provider = () => discovery ??= client.discovery(issuer, config.clientId, undefined, authenticate, {
    execute,
    timeout: 10,
  }).catch((error) => {
    discovery = undefined;
    throw error;
  });

  return {
    callback,
    async start(returnTo: unknown) {
      const target = typeof returnTo === 'string' ? URL.parse(returnTo, app) : null;
      const path = target?.origin === app.origin && target.pathname !== '/' && isOwnerPage(target.pathname)
        ? target.pathname : paths.flights;
      const expectedState = client.randomState();
      const expectedNonce = client.randomNonce();
      const pkceCodeVerifier = client.randomPKCECodeVerifier();
      let url: URL;
      try {
        url = client.buildAuthorizationUrl(await provider(), {
          scope: 'openid',
          redirect_uri: redirect,
          state: expectedState,
          nonce: expectedNonce,
          code_challenge: await client.calculatePKCECodeChallenge(pkceCodeVerifier),
          code_challenge_method: 'S256',
        });
      } catch {
        return Response.json({ error: 'OpenID Connect is unavailable. Try again later.' }, { status: 503 });
      }
      const now = Date.now();
      for (const [key, login] of pending) if (login.expires <= now) pending.delete(key);
      if (pending.size >= 256) return Response.json({ error: 'Too many pending sign-ins. Try again later.' }, { status: 429 });
      // Keep the browser binding separate from the state sent through the provider.
      const id = client.randomState();
      pending.set(id, { returnTo: path, expires: now + lifetime * 1000, expectedState, expectedNonce, pkceCodeVerifier });
      return Response.json({ url: url.href }, { headers: { 'Set-Cookie': `${cookie}=${id}; Max-Age=${lifetime}; ${attrs}` } });
    },
    async finish(req: Request) {
      const id = new Bun.CookieMap(req.headers.get('cookie') ?? '').get(cookie);
      const login = id ? pending.get(id) : undefined;
      if (id) pending.delete(id);
      const headers = new Headers({ 'Set-Cookie': `${cookie}=; Max-Age=0; ${attrs}` });
      const target = new URL(login?.returnTo ?? paths.flights, app);
      let subject: string | undefined;
      if (login && login.expires > Date.now()) {
        // Reconstruct the registered URL, even when the reverse proxy talks HTTP to Bun.
        const response = new URL(redirect);
        response.search = new URL(req.url).search;
        try {
          const tokens = await client.authorizationCodeGrant(await provider(), response, login);
          const claims = tokens.claims();
          if (claims?.iss === config.issuer && typeof claims.sub === 'string' && (!config.sub || config.sub === claims.sub))
            subject = claims.sub;
        } catch {
          // Neither provider errors nor token contents belong in the browser or logs.
          subject = undefined;
        }
      }
      if (subject) issue(headers, subject);
      target.searchParams.set('oidc', subject ? 'success' : 'error');
      headers.set('Location', target.href);
      return new Response(null, { status: 303, headers });
    },
  };
}
