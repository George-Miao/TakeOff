import { useEffect, useState } from 'react';
import { KeyRound, Plug } from 'lucide-react';
import { CopyField } from '@/components/CopyField';
import { api, RequestError } from '@/utils/api';

const endpoint = '/api/mcp/token';
type Access = { url: string; issuedAt: string | null; token?: string };
type Action = 'issue' | 'revoke';

export function McpSettings({ online }: { online: boolean }) {
  const [access, setAccess] = useState<Access | null>();
  const [confirm, setConfirm] = useState<Action>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const locked = !online || working;

  useEffect(() => {
    if (!online || access !== undefined) return;
    let current = true;
    api<Access>(endpoint).then(({ url, issuedAt }) => {
      if (current) setAccess({ url, issuedAt });
    }).catch((err) => {
      if (!current) return;
      setAccess(null);
      setError(err instanceof RequestError ? err.message : 'Could not check MCP access.');
    });
    return () => { current = false; };
  }, [online, access]);

  async function change(action: Action, expected: string | null) {
    setWorking(true);
    setError('');
    try {
      setAccess(await api<Access>(endpoint, { action, expected }));
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not update MCP access.');
      if (err instanceof RequestError && err.status === 409) setAccess(undefined);
    } finally {
      setConfirm(undefined);
      setWorking(false);
    }
  }

  return (
    <section className="panel pref stack">
      <h2>
        <Plug aria-hidden /> MCP access
        <span className="pref-state" data-active={!!access?.issuedAt}>
          {access ? (access.issuedAt ? 'Active' : 'Off') : !online ? 'Offline' : access === null ? 'Unavailable' : 'Checking'}
        </span>
      </h2>
      <p className="muted">
        Choose Streamable HTTP in your agent and enter the URL and Bearer token.
        The token grants full read and write access to your flights and settings.
      </p>
      {error && <small className="error" role="alert">{error}</small>}
      {access === null && (
        <button type="button" className="btn" disabled={!online} onClick={() => { setError(''); setAccess(undefined); }}>
          Retry
        </button>
      )}
      {access && (
        <>
          <CopyField label="MCP URL" value={access.url} />
          {access.token ? (
            <>
              <p className="notice" role="status">Copy your token now. You won’t see it again.</p>
              <CopyField label="Bearer token" value={access.token} />
              <button
                type="button"
                className="btn"
                onClick={() => setAccess({ url: access.url, issuedAt: access.issuedAt })}
              >
                Dismiss token
              </button>
            </>
          ) : !access.issuedAt ? (
            <button type="button" className="btn" disabled={locked} onClick={() => change('issue', null)}>
              <KeyRound size={17} aria-hidden /> {working ? 'Generating' : 'Generate token'}
            </button>
          ) : confirm ? (
            <div className="notice stack">
              <p role="alert">
                {confirm === 'issue'
                  ? 'Rotating replaces the current token immediately. Update every agent that uses it.'
                  : 'Revoking this token immediately disconnects all agents.'}
              </p>
              <div className="row">
                <button type="button" className="btn" disabled={working} onClick={() => setConfirm(undefined)}>
                  Cancel
                </button>
                <button type="button" className="btn danger" disabled={locked} onClick={() => change(confirm, access.issuedAt)}>
                  {confirm === 'issue' ? 'Confirm rotation' : 'Confirm revocation'}
                </button>
              </div>
            </div>
          ) : (
            <div className="row pref-actions">
              <button type="button" className="btn" disabled={locked} onClick={() => setConfirm('issue')}>
                Rotate token
              </button>
              <button type="button" className="btn danger" disabled={locked} onClick={() => setConfirm('revoke')}>
                Revoke token
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
