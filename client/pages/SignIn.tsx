import { useState } from 'react';
import { ArrowRight, LoaderCircle } from 'lucide-react';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Globe } from '@/components/Globe';
import { Brand } from '@/components/Shell';
import { api } from '@/utils/api';

export function SignIn({ reason }: { reason?: string }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function signIn() {
    setBusy(true);
    setError('');
    try {
      const { url } = await api<{ url: string }>('/api/oidc/start', { returnTo: location.pathname });
      location.assign(url);
    } catch (err) {
      setError(navigator.onLine && err instanceof Error ? err.message : 'Connect to your server to sign in.');
      setBusy(false);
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
          <Banner message={!window.isSecureContext ? 'Unencrypted connection' : undefined} error />
          <Banner message={error || reason} error />
          <Button variant="primary" className="login-oidc" disabled={busy} aria-busy={busy} onClick={signIn}>
            <span className="btn-content" aria-hidden={busy}>
              Continue with OIDC <ArrowRight size={18} aria-hidden />
            </span>
            <span className="btn-content" aria-hidden={!busy}>
              Connecting... <LoaderCircle size={18} aria-hidden className={busy ? 'spin' : undefined} />
            </span>
          </Button>
        </div>
      </div>
    </main>
  );
}
