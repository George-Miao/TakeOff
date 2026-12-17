import { useState } from 'react';
import { ArrowRight, LockKeyhole } from 'lucide-react';
import { Globe } from '@/components/Globe';
import { Brand } from '@/components/Shell';
import { api } from '@/utils/api';

export function SignIn({ onLogin, reason }: { onLogin: () => Promise<void>; reason?: string }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <main className="login">
      <div className="login-stage">
        <div className="login-brand">
          <Brand />
        </div>
        <div className="login-globe">
          <Globe routes={[]} />
        </div>
        <div className="login-caption">
          <span className="eyebrow">Personal flight log</span>
          <h1>
            Every flight.
            <br />
            <span>One logbook.</span>
          </h1>
        </div>
      </div>
      <div className="login-right">
        <form
          className="login-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const password = new FormData(e.currentTarget).get('password');
            setBusy(true);
            setError('');
            try {
              await api('/api/login', { password });
              await onLogin();
            } catch (err) {
              setError(
                navigator.onLine && err instanceof Error ? err.message : 'Connect to your server to sign in.',
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="login-access eyebrow">
            <LockKeyhole size={15} aria-hidden />
            Private access
          </div>
          <h2>Welcome aboard</h2>
          {reason && <p className="muted">{reason}</p>}
          <label className="field">
            Owner password
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              name="password"
              required
              disabled={busy}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="btn primary" disabled={busy}>
            {busy ? 'Connecting...' : 'Sign in'} <ArrowRight size={18} />
          </button>
          <p className="login-hint">Use a trusted device. Trips stay available offline until you sign out.</p>
        </form>
      </div>
    </main>
  );
}
