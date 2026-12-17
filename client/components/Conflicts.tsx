import { useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { Flight } from '@shared/model';
import type { Conflict } from '@shared/sync';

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
      <p className="row">
        <CheckCircle2 color="var(--green)" /> All conflicts resolved.
      </p>
    );
  const pair = list[0];
  const flight = (pair.mine ?? pair.server)!;
  const fields =
    pair.mine && pair.server && !pair.fields.some((key) => key === 'restore' || key === 'creation')
      ? pair.fields
      : [...new Set([...Object.keys(pair.mine ?? {}), ...Object.keys(pair.server ?? {})])].filter(
        (key) => key !== 'id',
      );
  return (
    <div className="stack">
      <div className="row">
        <AlertTriangle size={20} />
        <strong>
          {flight.number} {flight.from} to {flight.to} · {flight.date}
        </strong>
      </div>
      <p>{list.length} to review. Choose which version to keep.</p>
      <div className="conflict-grid">
        {(['mine', 'server'] as const).map((choice) => {
          const value = pair[choice];
          return (
            <div className="panel stack conflict-side" key={choice}>
              <h3>{choice === 'mine' ? 'This device' : 'Server'}</h3>
              {value ? (
                <dl>
                  {fields.map((key) => (
                    <div key={key}>
                      <dt>{key}</dt>
                      <dd>{String(value[key as keyof Flight] ?? 'Not set')}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <b>Deleted</b>
              )}
              <button
                className="btn"
                disabled={busy}
                onClick={async () => {
                  setError('');
                  setBusy(true);
                  try {
                    await decide(pair.id, choice);
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {value ? 'Keep this version' : 'Keep deletion'}
              </button>
            </div>
          );
        })}
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
