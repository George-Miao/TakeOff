import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Download, FileSpreadsheet, Upload } from 'lucide-react';
import type { FlightActions } from '@shared/model';
import { Dropdown } from '@/components/Dropdown';
import { appNames, parseCsv, type CsvRow } from '@shared/import/csv';
import { readFlight, type Candidate } from '@shared/import/flight';
import { compare, planImport, type Choice, type Preview } from '@shared/import/review';
import { Correction } from '@/import/Correction';
import { ReviewRow } from '@/import/ReviewRow';
import '@/import/import.css';

type Props = Pick<FlightActions, 'flights' | 'save'> & { close: () => void };
interface Batch {
  name: string;
  now: number;
  records: Candidate[];
}

function downloadReport(rows: Preview[]) {
  const lines = [
    'Skipped rows (header = row 1). Fix the original CSV and import it again. Exact repeats will be skipped.',
    '',
  ];
  for (const { input, skipped } of rows) {
    if (!skipped) continue;
    const { date, number, from, to } = input.values;
    lines.push(`Row ${input.row} · ${date} ${number} ${from} to ${to}: ${skipped}`);
  }
  const link = document.createElement('a');
  link.download = 'TakeOff-skipped-rows.txt';
  link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function BatchReview({ batch, restart, flights, save, close }: Props & { batch: Batch; restart: () => void }) {
  const [records, setRecords] = useState(batch.records);
  const [choices, setChoices] = useState(new Map<number, Choice>());
  const [filter, setFilter] = useState<'all' | 'review' | 'included' | 'skipped'>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Candidate>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const start = useRef<HTMLDivElement>(null);
  const returnRow = useRef<string | null>(null);
  const checks = useMemo(() => compare(records, flights), [records, flights]);
  const plan = useMemo(() => planImport(checks, choices), [checks, choices]);
  const [reviewed, setReviewed] = useState<typeof plan>();
  const included = plan.flights.length;
  const skipped = records.length - included;
  const filtered = useMemo(() => {
    const term = search.trim().toUpperCase();
    if (!term && filter === 'all') return plan.rows;
    return plan.rows.filter((row) => {
      if (filter === 'review' && !row.attention) return false;
      if (filter === 'included' && !row.selected) return false;
      if (filter === 'skipped' && !row.skipped) return false;
      if (!term) return true;
      const data = row.flight ?? row.input.values;
      return `${row.input.row} ${data.date} ${data.number} ${data.from} ${data.to} ${data.divertedTo ?? ''}`
        .toUpperCase()
        .includes(term);
    });
  }, [plan, search, filter]);

  useLayoutEffect(() => {
    if (editing) {
      returnRow.current = editing.input.id;
    } else if (returnRow.current) {
      const row = document.getElementById(returnRow.current);
      returnRow.current = null;
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'center' });
      return;
    }
    start.current?.scrollIntoView({ block: editing ? 'start' : 'nearest' });
  }, [editing, reviewed]);

  function select(row: number, choice: Choice, skip: number[] = []) {
    setChoices((previous) => {
      const next = new Map(previous);
      for (const other of skip) next.set(other, 'skip');
      next.set(row, choice);
      return next;
    });
  }
  function correct(next: Candidate) {
    const index = records.findIndex((record) => record.input.row === next.input.row);
    setRecords(records.with(index, next));
    const remaining = new Map(choices);
    remaining.delete(next.input.row);
    setChoices(remaining);
    setSearch('');
    setFilter('all');
    setEditing(undefined);
  }
  async function commit(event: FormEvent) {
    event.preventDefault();
    if (saving || reviewed !== plan) return;
    setSaving(true);
    setError('');
    try {
      await save(plan.flights);
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save these flights.');
      setSaving(false);
    }
  }

  const report = skipped > 0 && (
    <button type="button" className="ti-link" onClick={() => downloadReport(plan.rows)}>
      <Download size={15} aria-hidden />
      Skipped rows ({skipped})
    </button>
  );
  if (editing)
    return (
      <div ref={start}>
        <Correction record={editing} now={batch.now} apply={correct} cancel={() => setEditing(undefined)} />
      </div>
    );
  if (reviewed === plan) {
    const past = plan.flights.filter((flight) => flight.outcome === 'flown').length;
    const canceled = plan.flights.filter((flight) => flight.outcome === 'canceled').length;
    const planned = included - past - canceled;
    return (
      <form className="ti-import stack" onSubmit={commit}>
        <div className="ti-file" ref={start}>
          <FileSpreadsheet size={25} aria-hidden />
          <div>
            <strong>Confirm your import</strong>
            <p className="muted">{batch.name}</p>
          </div>
        </div>
        <dl className="ti-final">
          <div>
            <dt>Arrived</dt>
            <dd>{past}</dd>
          </div>
          <div>
            <dt>Upcoming</dt>
            <dd>{planned}</dd>
          </div>
          <div>
            <dt>Canceled</dt>
            <dd>{canceled}</dd>
          </div>
          <div>
            <dt>Skipped</dt>
            <dd>{skipped}</dd>
          </div>
        </dl>
        {plan.updates > 0 && (
          <p className="ti-caution">
            {plan.updates} saved {plan.updates === 1 ? 'flight will be updated' : 'flights will be updated'} with
            the CSV details, including blank values.
          </p>
        )}
        {plan.attention > 0 && (
          <p className="ti-caution">
            {plan.attention} unresolved {plan.attention === 1 ? 'row is' : 'rows are'} excluded. You can go back to
            resolve them or import the corrected CSV later.
          </p>
        )}
        {report}
        <p className="muted">
          Only flights you flew count toward your totals. If you share your stats, they include confirmed flights
          except hidden trips.{' '}
          {planned > 0 && 'Upcoming flights may appear on your profile if trip sharing is on.'}
        </p>
        {past > 0 && (
          <label className="ti-confirm">
            <input type="checkbox" required />
            <span>I flew {past === 1 ? 'the selected past flight' : `all ${past} selected past flights`}.</span>
          </label>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="ti-actions">
          <button
            type="button"
            className="btn quiet"
            disabled={saving}
            onClick={() => {
              setError('');
              setReviewed(undefined);
            }}
          >
            Back
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'Saving…' : `Save ${included} ${included === 1 ? 'flight' : 'flights'}`}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="ti-import stack">
      <div className="ti-file" ref={start}>
        <FileSpreadsheet size={25} aria-hidden />
        <div>
          <strong>{batch.name}</strong>
          <p className="muted">
            {appNames[records[0].input.source]} · {records.length} {records.length === 1 ? 'row' : 'rows'}
          </p>
        </div>
        <button type="button" className="ti-link" onClick={restart}>
          Change file
        </button>
      </div>
      {reviewed && (
        <p role="alert" className="ti-caution">
          Your logbook changed. Review the selection again before saving.
        </p>
      )}
      <dl className="ti-counts" aria-live="polite">
        <div>
          <dt>New</dt>
          <dd>{included - plan.updates}</dd>
        </div>
        <div>
          <dt>Updates</dt>
          <dd>{plan.updates}</dd>
        </div>
        <div>
          <dt>Skipped</dt>
          <dd>{skipped}</dd>
        </div>
      </dl>
      {plan.attention > 0 && (
        <div className="ti-notice">
          <span>
            {plan.attention} {plan.attention === 1 ? 'row needs' : 'rows need'} attention. Unresolved rows stay
            out.
          </span>
          <button
            type="button"
            className="ti-link"
            onClick={() => {
              setFilter('review');
              setSearch('');
            }}
          >
            Review
          </button>
        </div>
      )}
      <p className="muted">
        Check each flight before saving. Times are local to each airport. Clock-only byAir times are treated as
        schedules, not actuals.
      </p>
      <div className="ti-filter">
        <Dropdown
          label="Filter rows"
          value={filter}
          onChange={setFilter}
          items={[
            { value: 'all', label: `All rows (${records.length})` },
            { value: 'review', label: `Needs review (${plan.attention})` },
            { value: 'included', label: `Included (${included})` },
            { value: 'skipped', label: `Skipped (${skipped})` },
          ]}
        />
        <input
          type="search"
          aria-label="Search rows"
          placeholder="Flight, date or airport"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <div className="ti-list">
        {filtered.map((item) => (
          <ReviewRow
            key={item.input.id}
            item={item}
            edit={() => setEditing(item)}
            choose={(choice, others) => select(item.input.row, choice, others)}
          />
        ))}
        {!filtered.length && (
          <div className="empty-state">
            <h3>{filter === 'review' && !plan.attention ? 'No unresolved rows' : 'No matching rows'}</h3>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setFilter('all');
                setSearch('');
              }}
            >
              Show all
            </button>
          </div>
        )}
      </div>
      <div className="ti-actions ti-review-bar">
        {report}
        {included ? (
          <button type="button" className="btn primary" onClick={() => setReviewed(plan)}>
            Review {included} {included === 1 ? 'flight' : 'flights'} <ArrowRight size={16} aria-hidden />
          </button>
        ) : (
          <button type="button" className="btn quiet" onClick={close}>
            Close
          </button>
        )}
      </div>
    </div>
  );
}

export function ImportFlights(props: Props) {
  const [batch, setBatch] = useState<Batch>();
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const canceled = useRef(false);
  useEffect(() => {
    canceled.current = false;
    return () => {
      canceled.current = true;
    };
  }, []);
  async function load(file: File) {
    if (progress) return;
    setError('');
    setProgress('Reading CSV…');
    let rows: CsvRow[];
    try {
      const text = await file.text();
      if (canceled.current) return;
      rows = parseCsv(text);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read the file. Choose a UTF-8 CSV export.');
      setProgress('');
      return;
    }
    const now = Date.now();
    const records: Candidate[] = [];
    function checkChunk() {
      if (canceled.current) return;
      const end = Math.min(records.length + 50, rows.length);
      while (records.length < end) records.push(readFlight(rows[records.length], now));
      if (end < rows.length) {
        setProgress(`Checking ${end} of ${rows.length} rows…`);
        window.setTimeout(checkChunk, 0);
      } else {
        setBatch({ name: file.name, records, now });
        setProgress('');
      }
    }
    checkChunk();
  }
  if (batch) return <BatchReview {...props} batch={batch} restart={() => setBatch(undefined)} />;
  return (
    <div className="ti-import stack">
      <p className="muted">
        Bring your history over from Flighty or byAir. Review your flights and resolve duplicates before anything
        is saved.
      </p>
      <label
        className={`ti-drop ${dragging ? 'ti-dragging' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const files = event.dataTransfer.files;
          if (files.length === 1) void load(files[0]);
          else setError('Choose one CSV export at a time.');
        }}
      >
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label="Choose a CSV file"
          disabled={!!progress}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void load(file);
          }}
        />
        <Upload size={26} aria-hidden />
        <strong aria-live="polite">{progress || 'Choose a CSV file'}</strong>
        <span className="muted">
          {progress ? 'Checking dates and airports on this device' : 'or drop your export here'}
        </span>
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <section className="ti-section">
        <strong>Where to find your CSV</strong>
        <p>
          <b>Flighty</b> · Profile › Settings › Account Data › Export Your Flights
        </p>
        <p>
          <b>byAir</b> · Profile › Help › Export data. Use the CSV sent by email.
        </p>
      </section>
      <p className="muted">
        The file is read locally without flight lookups. Booking codes and unsupported columns are not copied.
      </p>
    </div>
  );
}
