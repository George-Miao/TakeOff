import { useId, useRef, useState } from 'react';
import { Check, ChevronDown, FileUp, MapPin, RefreshCw, X } from 'lucide-react';
import type { Flight, Point, Track, TrackInfo } from '@shared/model';
import type { Choice } from '../../server/tracks/paths';
import { api } from '@/utils/api';
import { Globe } from '@/components/Globe';
import '@/components/track-panel.css';

interface Props {
  flight: Flight;
  info?: TrackInfo;
  online: boolean;
  sync: () => Promise<void>;
}
const titles: Record<TrackInfo['state'], string> = {
  queued: 'Search queued',
  recording: 'Recording',
  ready: 'Recorded',
  missing: 'Direct route',
  review: 'Check match',
  failed: 'Search interrupted',
};
const dateTime = new Intl.DateTimeFormat(undefined, {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function location([lat, lon]: Point) {
  return `${Math.abs(lat).toFixed(2)}°${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(2)}°${lon < 0 ? 'W' : 'E'}`;
}

function ChoiceRow({
  candidate,
  flight,
  locked,
  choose,
}: {
  candidate: Choice;
  flight: Flight;
  locked: boolean;
  choose: () => void;
}) {
  const [preview, setPreview] = useState(false);
  const first = candidate.paths[0][0],
    last = candidate.paths.at(-1)!.at(-1)!;
  const aircraft = [candidate.callSign, candidate.registration, candidate.hex?.toUpperCase()].filter(Boolean);
  return (
    <li className="tp-choice">
      <strong>
        {aircraft.length ? aircraft.join(' · ') : candidate.source === 'adsb.lol' ? 'Recorded track' : `${candidate.source} file`}
      </strong>
      <p>{candidate.reason}</p>
      {first[2] != null && last[2] != null && (
        <p>
          {dateTime.format(first[2])} to {dateTime.format(last[2])} UTC
        </p>
      )}
      <p>
        {location(first)} to {location(last)}
      </p>
      <p>{candidate.partial ? 'Partial coverage' : 'Full route coverage'}</p>
      <div className="tp-controls">
        <button type="button" className="btn primary" disabled={locked} onClick={choose}>
          <Check size={15} aria-hidden /> Use this track
        </button>
        <button type="button" className="btn quiet" aria-expanded={preview} onClick={() => setPreview(!preview)}>
          {preview ? 'Hide preview' : 'Preview path'} <ChevronDown size={15} aria-hidden />
        </button>
      </div>
      {preview && (
        <div className="tp-preview">
          <Globe
            routes={[
              {
                from: flight.from,
                to: flight.divertedTo ?? flight.to,
                paths: candidate.paths,
              },
            ]}
          />
        </div>
      )}
    </li>
  );
}

export function TrackPanel({ flight, info, online, sync }: Props) {
  const heading = useId();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'skip' | 'retry'>();
  const flown = flight.outcome === 'flown';
  const track = info?.track;
  const state = info?.state ?? (flown ? 'queued' : 'missing');
  const last = track?.paths.at(-1)?.at(-1);
  const choices = info?.candidates?.filter((item: Track): item is Choice => 'key' in item && 'reason' in item);
  const automatic = !info || !('remoteDisabled' in info && info.remoteDisabled);
  const canRetry = automatic && state !== 'queued' && flight.date >= '2023-02-15';
  const canRemove = !!track || state === 'review' || state === 'queued';
  const uploadLabel = track ? 'Replace' : 'Upload';
  const retryLabel = state === 'failed' ? 'Retry' : 'Search archive again';
  const removeLabel = track ? 'Remove track' : 'Skip track';
  const locked = busy || !online;

  async function change(
    request: { action: 'choose'; key: string } | { action: 'skip' | 'retry' } | { action: 'upload'; file: File },
  ) {
    if (locked) return;
    setBusy(true);
    setError('');
    setConfirm(undefined);
    try {
      if (request.action === 'upload' && request.file.size > 8 * 1024 * 1024)
        throw new Error('Choose a file up to 8 MiB.');
      const body = request.action === 'upload' ? { action: 'upload', xml: await request.file.text() } : request;
      await api(`/api/tracks/${flight.id}`, body);
      await sync();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Cannot save the track. Reconnect and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!info && (flight.outcome === 'canceled' || flight.outcome === 'skipped')) return null;
  const source = track?.source === 'adsb.lol' ? undefined : track?.source;
  const distance = track?.partial ? undefined : track?.distanceKm;
  const hasSummary = !!source || distance != null;
  const actions = flown && (
    <>
      {canRetry && (
        <button
          className="icon-btn"
          type="button"
          aria-label={retryLabel}
          title={retryLabel}
          onClick={() => (track || choices?.length ? setConfirm('retry') : change({ action: 'retry' }))}
          disabled={locked}
        >
          <RefreshCw size={17} aria-hidden />
        </button>
      )}
      {canRemove && (
        <button
          className="icon-btn"
          type="button"
          aria-label={removeLabel}
          title={removeLabel}
          disabled={locked}
          onClick={() => (track ? setConfirm('skip') : change({ action: 'skip' }))}
        >
          <X size={18} aria-hidden />
        </button>
      )}
    </>
  );
  return (
    <section className="tp-root" aria-labelledby={heading} aria-busy={busy}>
      <header className="tf-detail-row">
        <div className="tp-heading">
          <h3 id={heading}>Flight path</h3>
          <span className={`tf-detail-meta tp-${state}`}>
            {track?.partial && state === 'ready' ? 'Partial track' : titles[state]}
          </span>
        </div>
        {flown && (
          <button
            type="button"
            className="icon-btn"
            aria-label={uploadLabel}
            title={uploadLabel}
            onClick={() => file.current?.click()}
            disabled={locked}
          >
            <FileUp size={18} aria-hidden />
          </button>
        )}
        {!hasSummary && actions}
      </header>
      {hasSummary && (
        <div className="tp-observation">
          {source && <strong>{source}</strong>}
          {distance != null && <span>{Math.round(distance).toLocaleString()} km recorded</span>}
          {actions}
        </div>
      )}
      {last?.[2] != null && (
        <p className="tp-fix">
          <MapPin size={14} aria-hidden />
          <span>
            Last fix: {dateTime.format(last[2])} UTC · {location(last)}
            {state === 'recording' && (!online || last[2] < Date.now() - 60_000) && ' · Stale'}
          </span>
        </p>
      )}
      {state === 'failed' && info?.message && <p role="status">{info.message}</p>}
      {flown && (
        <>
          <input
            ref={file}
            hidden
            type="file"
            aria-label="Flight track"
            accept=".gpx,.kml,application/gpx+xml,application/vnd.google-earth.kml+xml"
            onChange={(event) => {
              const selected = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (selected) void change({ action: 'upload', file: selected });
            }}
          />
          {confirm && (
            <div className="tp-confirm">
              <p>
                {confirm === 'retry'
                  ? 'Discard the current track or choices and search the archive again?'
                  : 'Remove the saved track and use a direct line instead?'}
              </p>
              <div className="tp-controls">
                <button
                  type="button"
                  className="btn danger"
                  disabled={locked}
                  onClick={() => change({ action: confirm })}
                >
                  {confirm === 'retry' ? 'Discard and search' : 'Remove'}
                </button>
                <button type="button" className="btn quiet" onClick={() => setConfirm(undefined)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {!!choices?.length && (
            <ol className="tp-choices">
              {choices.map((candidate) => (
                <ChoiceRow
                  key={candidate.key}
                  candidate={candidate}
                  flight={flight}
                  locked={locked}
                  choose={() => change({ action: 'choose', key: candidate.key })}
                />
              ))}
            </ol>
          )}
          {!online && <p className="tp-help">Reconnect to change tracks.</p>}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
