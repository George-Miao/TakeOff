import { Fragment, useEffect, useState } from 'react';
import { ArrowRight, ExternalLink, Link2, Share2 } from 'lucide-react';
import type { Flight } from '@shared/model';
import { CopyField } from '@/components/CopyField';
import { Dialog } from '@/components/Dialog';
import { api, RequestError } from '@/utils/api';
import { dateLabel } from './timing';

function TripLink({ legs }: { legs: Flight[] }) {
  const [ids] = useState(() => legs.map((leg) => leg.id));
  const [url, setUrl] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    api<{ url: string | null }>('/api/trip-link', { ids, action: 'status' }).then(
      (link) => { if (current) setUrl(link.url); },
      (e) => { if (current) setError(e instanceof RequestError ? e.message : 'Could not load the link.'); },
    );
    return () => { current = false; };
  }, [ids]);

  async function change(action: 'create' | 'revoke') {
    setBusy(true);
    setError('');
    try {
      const link = await api<{ url: string | null }>('/api/trip-link', { ids, action });
      setUrl(link.url);
    } catch (e) {
      setError(e instanceof RequestError ? e.message : 'Could not update the link.');
    } finally {
      setBusy(false);
    }
  }

  async function share(url: string) {
    setError('');
    try {
      await navigator.share({ title: 'TakeOff trip', url });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError('Could not share. Copy the link instead.');
    }
  }

  return (
    <>
      <p className="muted">
        Anyone who knows the date and route can guess this link and see your name, avatar, itinerary and live updates,
        including gates and terminals. Flight numbers, seats and notes stay private.
      </p>
      {url === undefined ? !error && <p role="status">Checking link…</p> : url ? (
        <>
          <CopyField label="Trip link" value={url} />
          <div className="tf-actions">
            <a className="btn" href={url} rel="noreferrer" target="_blank">
              <ExternalLink size={16} aria-hidden /> Preview
            </a>
            {'share' in navigator && (
              <button className="btn" type="button" disabled={busy} onClick={() => share(url)}>
                <Share2 size={16} aria-hidden /> Share
              </button>
            )}
            <button className="btn danger tf-action-main" type="button" disabled={busy} onClick={() => change('revoke')}>
              Revoke link
            </button>
          </div>
        </>
      ) : (
        <button className="btn primary" type="button" disabled={busy} onClick={() => change('create')}>
          <Link2 size={17} aria-hidden /> Create link
        </button>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </>
  );
}

export function ShareTrip({ legs, online, edit, close }: {
  legs: Flight[];
  online: boolean;
  edit: () => void;
  close: () => void;
}) {
  return (
    <Dialog title="Share trip" close={close}>
      <div className="stack">
        <div className="tf-share-summary">
          {legs.map((leg, index) => (
            <Fragment key={leg.id}>
              {legs[index - 1]?.to !== leg.from && (
                <>{index > 0 && <span>·</span>}<abbr>{leg.from}</abbr></>
              )}
              <ArrowRight size={15} aria-hidden />
              <abbr>{leg.to}</abbr>
            </Fragment>
          ))}
          <time dateTime={legs[0].date}>{dateLabel(legs[0].date)}</time>
        </div>
        {legs.some((leg) => leg.hidden) ? (
          <div className="empty-state">
            <h3>This trip is hidden</h3>
            <p>Turn off “Hide trip” before creating a link.</p>
            <button className="btn" type="button" onClick={edit}>Edit trip</button>
          </div>
        ) : !online ? (
          <div className="empty-state" role="status">
            <h3>You’re offline</h3>
            <p>Reconnect to manage this trip’s link.</p>
          </div>
        ) : (
          <TripLink key={legs.map((leg) => leg.id).join(',')} legs={legs} />
        )}
      </div>
    </Dialog>
  );
}
