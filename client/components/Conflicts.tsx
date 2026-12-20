import { useState, type ReactNode } from 'react';
import { ArrowRight, CheckCircle2, Cloud, Smartphone } from 'lucide-react';
import { events, fields } from '@shared/import/csv';
import type { Flight } from '@shared/model';
import type { Conflict } from '@shared/sync';
import { FlightNumber, outcomes } from '@/travel/Itinerary';
import { Button } from '@/components/Button';
import { frequencyLabels } from '@/components/FrequencyPicker';
import { dateLabel, parts, zone } from '@/travel/timing';

const labels: Record<string, string> = {
  ...fields, outcome: 'Status', hidden: 'Hidden', muted: 'Muted', tripId: 'Trip ID', source: 'Source', sourceId: 'Source ID',
  checkFrequency: 'Status check frequency',
};
for (const [key, label] of events) labels[key] = label;
const keys = Object.keys(labels) as (keyof Flight)[];

function value(flight: Flight, key: keyof Flight) {
  const text = flight[key];
  if (key === 'checkFrequency') return flight.checkFrequency ? frequencyLabels[flight.checkFrequency] : 'Default';
  if (text === undefined || text === '') return 'Not set';
  if (typeof text === 'boolean') return text ? 'Yes' : 'No';
  if (key === 'from' || key === 'to' || key === 'divertedTo') return <abbr>{text}</abbr>;
  if (key === 'outcome') return outcomes[flight.outcome];
  if (key === 'date') return dateLabel(text);
  const event = events.find(([name]) => name === key);
  if (!event) return text;
  const end = event[2];
  const code = end === 'destination' ? (flight.divertedTo ?? flight.to) : flight[end];
  const { date, time } = parts(text, code);
  return <time dateTime={text} title={text}>{date} {time} {zone(text, code)}</time>;
}

function Change({ label, mine, server }: { label: string; mine: ReactNode; server: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <del><span className="visually-hidden">This device: </span>{mine}</del>
        <ArrowRight size={17} aria-hidden />
        <ins><span className="visually-hidden">Server: </span>{server}</ins>
      </dd>
    </div>
  );
}

export function Conflicts({
  list,
  decide,
}: {
  list: Conflict[];
  decide: (id: string, choice: 'mine' | 'server') => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!list.length)
    return (
      <div className="empty-state" role="status">
        <CheckCircle2 size={32} color="var(--color-text-positive)" aria-hidden />
        <h3>All conflicts resolved.</h3>
      </div>
    );
  const { id, mine, server } = list[0];
  const flight = (mine ?? server)!;

  async function keep(choice: 'mine' | 'server') {
    setError('');
    setBusy(true);
    try {
      await decide(id, choice);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack conflict">
      <header aria-live="polite">
        <div className="row">
          <FlightNumber flight={flight} compact />
          <span><abbr>{flight.from}</abbr> <ArrowRight size={15} aria-label="to" /> <abbr>{flight.to}</abbr></span>
        </div>
        <time dateTime={flight.date}>{dateLabel(flight.date)}</time>
        {list.length > 1 && <span className="tag">{list.length} to review</span>}
      </header>
      <div className="conflict-diff">
        <div className="conflict-sources" aria-hidden="true">
          <span><Smartphone size={16} /> This device</span>
          <span><Cloud size={17} /> Server</span>
        </div>
        <dl>
          {mine && server ? keys.map((key) => mine[key] !== server[key] && (
            <Change key={key} label={labels[key]} mine={value(mine, key)} server={value(server, key)} />
          )) : (
            <Change label="Flight" mine={mine ? 'Saved' : 'Deleted'} server={server ? 'Saved' : 'Deleted'} />
          )}
        </dl>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="conflict-actions" role="group" aria-label="Choose which version to keep" aria-busy={busy}>
        <Button variant={mine ? 'default' : 'danger'} disabled={busy} onClick={() => keep('mine')}>
          {!mine ? 'Keep deletion' : server ? 'Keep mine' : 'Keep flight'}
        </Button>
        <Button variant={server ? 'default' : 'danger'} disabled={busy} onClick={() => keep('server')}>
          {!server ? 'Keep deletion' : mine ? 'Use server' : 'Keep flight'}
        </Button>
      </div>
    </section>
  );
}
