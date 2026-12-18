import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { LoginMethods } from '@shared/http';
import { Globe } from '@/components/Globe';
import { Brand } from '@/components/Shell';
import { SignInSkeleton } from '@/components/Skeleton';
import { api } from '@/utils/api';

export function SignIn({ onLogin, reason }: { onLogin: () => Promise<void>; reason?: string }) {
  const [methods, setMethods] = useState<LoginMethods>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<keyof LoginMethods>();

  function loadMethods() {
    setError('');
    void api<LoginMethods>('/api/login').then(setMethods, () => setError('Connect to your server to sign in.'));
  }
  useEffect(loadMethods, []);

  async function signIn(method: keyof LoginMethods, password?: FormDataEntryValue | null) {
    setBusy(method);
    setError('');
    try {
      if (method === 'oidc') {
        const { url } = await api<{ url: string }>('/api/oidc/start', { returnTo: location.pathname });
        location.assign(url);
      } else {
        await api('/api/login', { password });
        await onLogin();
      }
    } catch (err) {
      setError(navigator.onLine && err instanceof Error ? err.message : 'Connect to your server to sign in.');
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <main className="login">
      <div className="login-stage">
        <div className="login-brand">
          <Brand />
        </div>
        <div className="login-globe">
          <Globe routes={[]} />
        </div>
      </div>
      <div className="login-right">
        <div className="login-form">
          <h1>Welcome aboard</h1>
          {!window.isSecureContext && <p className="error" role="alert">Unencrypted connection</p>}
          {(error || reason) && <p className={error ? 'error' : 'muted'} role="alert">{error || reason}</p>}
          {!methods && (error
            ? <button type="button" className="btn" onClick={loadMethods}>Retry</button>
            : <SignInSkeleton />)}
          {methods?.password && (
            <form onSubmit={(e) => {
              e.preventDefault();
              void signIn('password', new FormData(e.currentTarget).get('password'));
            }}>
              <label className="field">
                Owner password
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  name="password"
                  required
                  disabled={!!busy}
                />
              </label>
              <button className="btn primary" disabled={!!busy}>
                {busy === 'password' ? 'Connecting...' : 'Sign in'} <ArrowRight size={18} aria-hidden />
              </button>
            </form>
          )}
          {methods?.oidc && (
            <button
              type="button"
              className={`btn login-oidc${methods.password ? '' : ' primary'}`}
              disabled={!!busy}
              onClick={() => signIn('oidc')}
            >
              {busy === 'oidc' ? 'Connecting...' : 'Continue with OIDC'} <ArrowRight size={18} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
