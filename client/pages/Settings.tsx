import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Switch } from '@base-ui/react/switch';
import { expiresAt, statusHours } from '@shared/live';
import { paths } from '@shared/navigation';
import {
  BellRing,
  Check,
  CloudDownload,
  CloudUpload,
  Copy,
  Database,
  ExternalLink,
  FileSpreadsheet,
  Globe2,
  History,
  LogOut,
  RefreshCw,
  Smartphone,
  Signal,
} from 'lucide-react';
import { alertEvents, type AlertEvent, type Flight, type Settings } from '@shared/model';
import type { Overview } from '@shared/http';
import { Button } from '@/components/Button';
import { Dropdown } from '@/components/Dropdown';
import { FrequencyPicker } from '@/components/FrequencyPicker';
import { McpSettings } from '@/components/McpSettings';
import { ProfileEditor } from '@/components/ProfileEditor';
import { Brand } from '@/components/Shell';
import { statusLabels } from '@/travel/Itinerary';
import { refreshableFlights } from '@/travel/review';
import { dateLabel, parts, useNow } from '@/travel/timing';
import { api } from '@/utils/api';

const events: Record<AlertEvent, string> = {
  gate: 'Gate updates',
  terminal: 'Terminal change',
  delay: 'Delay',
  canceled: 'Cancellation',
  diverted: 'Diversion',
  boarding: 'Boarding',
  takeoff: 'Takeoff',
  landing: 'Landing',
  baggage: 'Baggage claim',
};

function Toggle({
  children,
  checked,
  change,
  disabled,
}: {
  children: ReactNode;
  checked: boolean;
  change: (on: boolean) => void;
  disabled: boolean;
}) {
  return (
    <label className="switch-row">
      <span>{children}</span>
      <Switch.Root className="switch" checked={checked} disabled={disabled} onCheckedChange={change}>
        <Switch.Thumb className="switch-thumb" />
      </Switch.Root>
    </label>
  );
}

interface Props {
  mobile: boolean;
  data: Overview;
  flights: Flight[];
  onRefresh: (id: string) => Promise<void>;
  online: boolean;
  pending: boolean;
  offlineReady: boolean;
  onChange: (value: Partial<Settings>) => Promise<void>;
  onImport: () => void;
  onLogout: () => Promise<void>;
}

export function StatusRefresh({ flights, data, disabled, onRefresh }: Pick<Props, 'flights' | 'data' | 'onRefresh'> & {
  disabled: boolean;
}) {
  const { usage, reports } = data;
  const now = useNow();
  const [selection, setSelection] = useState('');
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ text: ReactNode; error?: boolean }>();
  const choices = useMemo(() => refreshableFlights(flights, usage.provider, now).map((flight) => {
    const number = flight.number || flight.operatingNumber;
    return {
      flight,
      value: flight.id,
      label: (
        <>
          {number && `${number} · `}<abbr>{flight.from}</abbr> → <abbr>{flight.to}</abbr> · {dateLabel(flight.date)}
        </>
      ),
    };
  }), [flights, usage.provider, now]);
  const selected = choices.find((choice) => choice.value === selection) ?? choices[0];
  const board = selected && reports[selected.value]?.find((r) => r.source === 'Avinor' && expiresAt(r) > now);
  const exhausted = usage.provider === 'FlightAware' && usage.used >= usage.limit;

  async function refresh() {
    if (!selected) return;
    setChecking(true);
    setResult(undefined);
    try {
      await onRefresh(selected.value);
      setResult({ text: <>Checked {selected.label}</> });
    } catch (err) {
      setResult({ text: err instanceof Error ? err.message : 'Unable to check this flight.', error: true });
    } finally {
      setChecking(false);
    }
  }

  return (
    <>
      <div className="row source-refresh">
        {choices.length > 1 ? (
          <Dropdown
            label="Flight to refresh"
            items={choices}
            value={selected.value}
            onChange={(value) => {
              setSelection(value);
              setResult(undefined);
            }}
          />
        ) : selected && <span>{selected.label}</span>}
        <Button disabled={disabled || checking || !selected || exhausted} onClick={refresh}>
          <RefreshCw size={16} className={checking ? 'spin' : undefined} aria-hidden />
          {checking ? 'Checking' : selected ? 'Refresh' : 'Refresh flight status'}
        </Button>
      </div>
      {board && (
        <p>
          {[
            board.status && statusLabels[board.status],
            board.departure && <span key="departure"><abbr>{selected.flight.from}</abbr> {parts(board.departure, selected.flight.from).time}</span>,
            board.terminal && `Departure terminal ${board.terminal}`,
            board.gate && `Departure gate ${board.gate}`,
            board.arrival && <span key="arrival"><abbr>{selected.flight.to}</abbr> {parts(board.arrival, selected.flight.to).time}</span>,
            board.arrivalTerminal && `Arrival terminal ${board.arrivalTerminal}`,
            board.arrivalGate && `Arrival gate ${board.arrivalGate}`,
            board.belt && `Belt ${board.belt}`,
          ].filter(Boolean).map((item, i) => <span key={i}>{i > 0 && ' · '}{item}</span>)}{' '}
          <a href="https://www.avinor.no/">Flight data from Avinor.</a>
        </p>
      )}
      {result && (
        <small role={result.error ? 'alert' : 'status'} className={result.error ? 'error' : 'muted'}>
          {result.text}
        </small>
      )}
    </>
  );
}

export function Preferences({
  mobile, data, flights, onRefresh, online, pending, offlineReady, onChange, onImport, onLogout,
}: Props) {
  const [status, setStatus] = useState('');
  const [working, setWorking] = useState(false);
  const [push, setPush] = useState<PushSubscription | null>(null);
  const [backup, setBackup] = useState<File>();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [copied, setCopied] = useState(false);
  const { settings, health, usage } = data;
  const flightAware = usage.provider === 'FlightAware';
  const allowance = `${usage.used.toLocaleString()} / ${usage.limit.toLocaleString()} units`;
  const locked = !online || working;
  const pushCapable = 'PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator;
  const profileUrl = new URL(paths.profile, location.origin).href;
  const sharing = settings.showTrips || settings.showStats;
  const history = (
    <section className="panel pref stack">
      <h2>
        <History /> Flight history
      </h2>
      <Button onClick={onImport}>
        <FileSpreadsheet size={17} aria-hidden /> Import CSV
      </Button>
    </section>
  );

  useEffect(() => {
    if (pushCapable)
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then(setPush)
        .catch(() => setStatus('Cannot read notification permissions on this device.'));
  }, [pushCapable]);

  async function request(fn: () => Promise<void>) {
    setWorking(true);
    setStatus('');
    try {
      await fn();
      return true;
    } catch (e) {
      setStatus((e as Error).message);
      return false;
    } finally {
      setWorking(false);
    }
  }
  function change(delta: Partial<Settings>) {
    return request(() => onChange(delta));
  }
  async function togglePush() {
    if (push) {
      await api('/api/unsubscribe', { endpoint: push.endpoint });
      await push.unsubscribe();
      setPush(null);
      return;
    }
    if ((await Notification.requestPermission()) !== 'granted')
      throw new Error('Allow notifications for this site in your device settings.');
    const reg = await navigator.serviceWorker.ready;
    const subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: health.publicKey,
    });
    try {
      await api('/api/push', subscription);
    } catch (err) {
      await subscription.unsubscribe();
      throw err;
    }
    setPush(subscription);
  }

  return (
    <section className="preferences">
      <h1 className="visually-hidden">Settings</h1>
      {mobile && <Brand variant="about" as="header" />}
      {!online && <p className="notice">Reconnect to change settings, back up or sign out.</p>}
      {status && (
        <p role="alert" className="notice error">
          {status}
        </p>
      )}
      <div className="settings-grid">
        <div className="stack">
          <section className="panel pref stack">
            <h2>
              <Globe2 /> Public profile
              <span className="pref-state" data-active={sharing}>
                {sharing ? 'Public' : 'Private'}
              </span>
            </h2>
            <ProfileEditor
              displayName={settings.displayName ?? data.name}
              avatar={settings.avatar}
              disabled={locked}
              save={change}
            />
            <div>
              <Toggle checked={settings.showTrips} disabled={locked} change={(showTrips) => change({ showTrips })}>
                Show trips
                <small>
                  {flightAware ? 'Upcoming trips and local times.' : 'Upcoming trips, local times and flight status.'} Hidden trips stay private.
                </small>
              </Toggle>
              <Toggle checked={settings.showStats} disabled={locked} change={(showStats) => change({ showStats })}>
                Show statistics
                <small>Logbook totals, routes and rankings without individual entries.</small>
              </Toggle>
            </div>
            {sharing && (
              <div className="row pref-actions">
                <a className="btn" href={paths.profile} target="_blank" rel="noopener">
                  <ExternalLink size={17} /> Preview
                </a>
                {navigator.clipboard && (
                  <Button
                    onClick={() =>
                      request(async () => {
                        await navigator.clipboard.writeText(profileUrl);
                        setCopied(true);
                      })
                    }
                  >
                    {copied ? <Check size={17} /> : <Copy size={17} />}
                    {copied ? 'Copied' : 'Copy link'}
                  </Button>
                )}
              </div>
            )}
          </section>
          {mobile && history}
          <section className="panel pref stack">
            <h2>
              <BellRing /> Flight alerts
            </h2>
            <p className="muted">Updates start up to {statusHours[usage.provider]} hours before departure.</p>
            {pushCapable ? (
              <Button
                disabled={locked || (!push && !health.publicKey)}
                onClick={() => request(togglePush)}
              >
                {push ? 'Turn off on this device' : 'Enable on this device'}
              </Button>
            ) : (
              <p className="notice">
                Web Push isn’t available here. On iPhone, add TakeOff to the Home Screen and open it there.
              </p>
            )}
            {pushCapable && !health.publicKey && (
              <small className="muted">Configure PUBLIC_URL or CONTACT_EMAIL on your server to enable push.</small>
            )}
            {health.message && <small className="muted">{health.message}</small>}
            <div className="alert-events">
              {alertEvents.map((event) => (
                <Toggle
                  key={event}
                  checked={settings.events.includes(event)}
                  disabled={locked}
                  change={(on) =>
                    change({
                      events: on ? [...settings.events, event] : settings.events.filter((v) => v !== event),
                    })
                  }
                >
                  {events[event]}
                </Toggle>
              ))}
            </div>
            <label className="field">
              Delay threshold (min)
              <input
                key={settings.delayMinutes}
                type="number"
                min="1"
                max="240"
                step="1"
                required
                defaultValue={settings.delayMinutes}
                disabled={locked || !settings.events.includes('delay')}
                onBlur={(e) => {
                  const node = e.currentTarget;
                  if (!node.checkValidity()) {
                    node.value = String(settings.delayMinutes);
                    return;
                  }
                  if (node.valueAsNumber !== settings.delayMinutes) change({ delayMinutes: node.valueAsNumber });
                }}
              />
            </label>
          </section>
          <McpSettings online={online} />
        </div>
        <div className="stack">
          <section className="panel pref stack">
            <h2>
              <Smartphone /> This device
              <span className="pref-state" data-active={offlineReady}>
                {offlineReady && <Check size={14} aria-hidden />}
                {offlineReady ? 'Ready offline' : 'Offline storage not ready'}
              </span>
            </h2>
            <p className="muted">
              Install from your browser, then open once online to sync. On iPhone, use Share → Add to Home Screen.
            </p>
            <div className="pref-sign-out">
              <Button
                disabled={!confirmLogout && (locked || pending)}
                onClick={() => setConfirmLogout(!confirmLogout)}
              >
                {confirmLogout ? 'Cancel' : <><LogOut size={16} /> Sign out</>}
              </Button>
              {confirmLogout && (
                <Button
                  variant="danger"
                  title="Clears offline data on this device. The server copy stays."
                  disabled={locked || pending}
                  onClick={() => request(onLogout)}
                >
                  Sign out
                </Button>
              )}
            </div>
          </section>
          {!mobile && history}
          <section className="panel pref stack" aria-labelledby="settings-sources">
            <h2 id="settings-sources">
              <Signal /> Sources
            </h2>
            <dl className="source-grid">
              <dt><a href="https://www.flightaware.com/commercial/aeroapi/">FlightAware</a></dt>
              <dd>{flightAware ? allowance : 'Off'}</dd>
              {!flightAware && (
                <>
                  <dt><a href="https://aerodatabox.com/">AeroDataBox</a></dt>
                  <dd>{usage.enabled ? allowance : 'Off'}</dd>
                  <dt>VariFlight · China</dt>
                  <dd>{usage.china ? `${usage.chinaCalls} / 20 checks` : 'Off'}</dd>
                  <dt>ODPT · ANA and JAL</dt>
                  <dd>{usage.japan ? 'Configured' : 'Off'}</dd>
                  <dt>US, Taipei</dt>
                  <dd>Regional updates</dd>
                  <dt>Norway</dt>
                  <dd>Settings only</dd>
                </>
              )}
            </dl>
            <FrequencyPicker
              defaultFrequency={settings.checkFrequency}
              provider={usage.provider}
              alerts={health.alerts}
              disabled={locked}
              onChange={(checkFrequency) => change({ checkFrequency })}
            />
            <StatusRefresh flights={flights} data={data} disabled={locked || pending} onRefresh={onRefresh} />
            <details className="source-info">
              <summary>Coverage and setup</summary>
              {flightAware ? (
                <p>Live updates use FlightAware. Each status page uses 1 unit, each schedule page 4. Resets monthly.</p>
              ) : (
                <>
                  <p>
                    Set AERODATABOX_KEY or use a{' '}
                    <a href="https://www.flightaware.com/aeroapi/signup/personal">FlightAware AeroAPI key</a>{' '}
                    (FLIGHTAWARE_KEY) on the server. FlightAware replaces other live feeds.
                  </p>
                  <p>FAA reports cover airports. VariFlight and ODPT require a connection.</p>
                </>
              )}
            </details>
            <details className="source-info">
              <summary>Licenses</summary>
              <p>
                Flight positions: <a href="https://www.adsb.lol/">adsb.lol</a> ·{' '}
                <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License 1.0</a>.
              </p>
              <p>
                <a href="/map-license.txt">Natural Earth maps</a> · <a href="/airport-license.txt">Airport data</a> ·{' '}
                <a href="/font-license.txt">Inter</a> · <a href="/space-grotesk-license.txt">Space Grotesk</a> ·{' '}
                <a href="/victor-mono-license.txt">Victor Mono</a>
              </p>
              <p>
                Airline marks belong to their respective owners. Sources: <a href="/airline-license.txt">Soaring Symbols</a>{' '}
                and <a href="https://www.npmjs.com/package/airlogos">airlogos</a>.
              </p>
              <p>
                US airport events: <a href="https://nasstatus.faa.gov/">FAA NAS Status</a>.
              </p>
              <p>
                Taoyuan International Airport Corporation Ltd. {new Date().getFullYear()},{' '}
                <a href="https://data.gov.tw/en/datasets/26194">Taoyuan International Airport real-time flights</a>.
                Open Data made available to the public under the{' '}
                <a href="https://data.gov.tw/en/license">Open Government Data License 1.0</a>, usable subject to its terms.
              </p>
              {data.contact && (
                <p>
                  Public Transportation Open Data Center: accuracy and completeness not guaranteed. Contact{' '}
                  <a href={`mailto:${data.contact}`}>{data.contact}</a>.
                </p>
              )}
            </details>
          </section>
          <section className="panel pref stack">
            <h2>
              <Database /> Backup and restore
            </h2>
            <p className="muted">
              Save your logbook, settings and tracks without passwords or provider keys.
            </p>
            {pending && (
              <p className="notice">Finish syncing changes before backing up, restoring or signing out.</p>
            )}
            <div className="row pref-actions">
              <Button
                disabled={locked || pending}
                onClick={() =>
                  request(async () => {
                    const response = await fetch('/api/backup', { cache: 'no-store' });
                    if (!response.ok) throw new Error('Could not download the latest backup.');
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(await response.blob());
                    a.download = `TakeOff-${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
                  })
                }
              >
                <CloudDownload size={17} /> Export backup
              </Button>
              <label className="btn file-btn">
                <CloudUpload size={17} /> Choose backup
                <input
                  type="file"
                  disabled={locked || pending}
                  accept=".json,application/json"
                  onChange={(e) => {
                    setBackup(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {backup && (
              <div className="notice stack">
                <p>
                  Replace all server trips and paths with <b>{backup.name}</b> and turn off public sharing? Export
                  a backup first.
                </p>
                <div className="row">
                  <Button onClick={() => setBackup(undefined)}>
                    Cancel
                  </Button>
                  <Button
                    variant="danger"
                    disabled={locked || pending}
                    onClick={() =>
                      request(async () => {
                        const value = JSON.parse(await backup.text());
                        await api('/api/restore', value);
                        location.reload();
                      })
                    }
                  >
                    Replace logbook
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
      {!mobile && <Brand variant="about" />}
    </section>
  );
}
