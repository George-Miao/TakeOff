import { ArrowRight, ChevronDown, Pencil } from 'lucide-react';
import { useState } from 'react';
import { localParts } from '@shared/airports';
import type { Flight } from '@shared/model';
import { Dropdown } from '@/components/Dropdown';
import { events, fields } from '@/import/csv';
import type { Choice, Detail, Preview } from '@/import/review';

const labels: Record<string, string> = { ...fields, outcome: 'Status' };
for (const [key, label] of events) labels[key] = label;
const outcomes = {
  planned: 'Upcoming',
  flown: 'Arrived',
  review: 'Unconfirmed',
  canceled: 'Canceled',
  skipped: 'Skipped',
};

function value(flight: Flight, key: Detail) {
  if (key === 'outcome') return outcomes[flight.outcome];
  const text = flight[key];
  if (!text) return <span className="muted">Not set</span>;
  const event = events.find(([name]) => name === key);
  if (!event) return text;
  const end = event[2];
  const code = end === 'destination' ? (flight.divertedTo ?? flight.to) : flight[end];
  const { date, time } = localParts(text, code);
  return (
    <>
      {date} {time} {code}
      <small className="muted">{text}</small>
    </>
  );
}

interface Props {
  item: Preview;
  choose: (choice: Choice, skip?: number[]) => void;
  edit: () => void;
}

export function ReviewRow({ item, choose, edit }: Props) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const { input, selected, flight, attention, skipped, notices, matches, duplicate, excluded } = item;
  const { row, values } = input;
  const source = flight ?? values;
  const action = selected?.id === input.id ? 'add' : (selected?.id ?? 'skip');
  const badge = selected
    ? action === 'add'
      ? 'New'
      : 'Update'
    : attention
      ? 'Review'
      : duplicate
        ? 'Repeat'
        : 'Skipped';
  const previous = matches.flatMap((match) => (match.row === undefined ? [] : [match.row]));
  const saved = matches.filter((match) => match.row === undefined);
  const timed = flight && events.some(([key]) => flight[key]);
  function actions(flight: Flight) {
    const add = matches.length
      ? 'Add as a separate flight'
      : flight.outcome === 'planned'
        ? 'Add as upcoming'
        : flight.outcome === 'canceled'
          ? 'Include as canceled'
          : 'Include in history';
    const options = [{ value: 'skip', label: 'Skip row' }, { value: 'add', label: add }];
    if (previous.length && !saved.length) {
      options.push({
        value: 'swap',
        label: `Use instead of ${previous.length === 1 ? `row ${previous[0]}` : 'matching rows'}`,
      });
    }
    for (const { flight: target } of saved) {
      const name = target.number || `${target.from} to ${target.to}`;
      const time = target.departure ? ` ${localParts(target.departure, target.from).time}` : '';
      options.push({ value: target.id, label: `Update ${name} · ${target.date}${time}` });
    }
    return options;
  }
  function decide(action: string) {
    if (action === 'skip' || action === 'add') choose(action);
    else if (action === 'swap') choose('add', previous);
    else {
      const target = saved.find((match) => match.flight.id === action);
      if (target) choose(target.flight);
    }
  }
  return (
    <article id={input.id} tabIndex={-1} className="ti-record" aria-label={`CSV row ${row}`}>
      <header className="ti-heading">
        <div>
          <div className="ti-meta">
            Row {row}
            {source.number && ` · ${source.number}`}
            {source.date && ` · ${source.date}`}
          </div>
          <div className="ti-route">
            {source.from || '?'} <ArrowRight size={15} aria-hidden /> {source.to || '?'}
            {source.divertedTo && <small>Diverted to {source.divertedTo}</small>}
            {flight?.outcome === 'canceled' && <small className="error">Canceled</small>}
            {flight?.outcome === 'planned' && <small>Upcoming</small>}
            {flight && !timed && <small className="muted">Date only</small>}
          </div>
        </div>
        <span className={`ti-badge ${attention ? 'ti-warning' : selected ? 'ti-included' : ''}`}>{badge}</span>
      </header>
      {skipped && skipped !== notices.join(' ') && <p className={attention ? 'ti-caution' : 'muted'}>{skipped}</p>}
      {notices.map((notice) => (
        <p key={notice} className="ti-caution">
          {notice}
        </p>
      ))}
      {flight &&
        matches.map((match) => (
          <details key={match.flight.id} className="ti-compare">
            <summary>
              <ChevronDown size={15} aria-hidden />
              {match.reason}: {match.row ? `row ${match.row}` : 'saved'}{' '}
              {match.flight.number || `${match.flight.from} to ${match.flight.to}`}
            </summary>
            <table>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>{match.row ? `Row ${match.row}` : 'Saved'}</th>
                  <th>This row</th>
                </tr>
              </thead>
              <tbody>
                {match.changed.map((key) => (
                  <tr key={key}>
                    <th scope="row">{labels[key]}</th>
                    <td>{value(match.flight, key)}</td>
                    <td>{value(flight, key)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!match.row && (
              <p className="muted">
                An update replaces all listed values, including blanks. Your trip, visibility and alert preferences
                stay the same.
              </p>
            )}
          </details>
        ))}
      {flight && (
        <details className="ti-details" onToggle={(event) => setDetailsOpen(event.currentTarget.open)}>
          <summary>
            <ChevronDown size={15} aria-hidden />
            Flight details
          </summary>
          {detailsOpen && <dl>
            {events.map(
              ([key, label]) =>
                flight[key] && (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{value(flight, key)}</dd>
                  </div>
                ),
            )}
            {!timed && (
              <div>
                <dt>Timing</dt>
                <dd>Date only</dd>
              </div>
            )}
            {(['airline', 'operatingNumber', 'aircraft', 'registration', 'seat', 'cabin', 'notes'] as const).map(
              (key) =>
                flight[key] && (
                  <div key={key}>
                    <dt>{fields[key]}</dt>
                    <dd>{flight[key]}</dd>
                  </div>
                ),
            )}
          </dl>}
        </details>
      )}
      {!excluded && !duplicate && (
        <div className="ti-controls">
          {flight && (
            <Dropdown label={`Action for row ${row}`} value={action} items={actions(flight)} onChange={decide} />
          )}
          <button type="button" className="btn quiet" aria-label={`Edit row ${row}`} onClick={edit}>
            <Pencil size={14} aria-hidden />
            Edit
          </button>
        </div>
      )}
    </article>
  );
}
