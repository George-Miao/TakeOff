import { useEffect, useState, type ReactNode } from 'react';
import { Collapsible } from '@base-ui/react/collapsible';
import { Switch } from '@base-ui/react/switch';
import { statusHours } from '@shared/live';
import { profilePath } from '@shared/navigation';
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
  Smartphone,
  Signal,
} from 'lucide-react';
import { alertEvents, type AlertEvent, type Settings } from '@shared/model';
import type { Overview, SourceChange, SourceResult } from '@shared/http';
import { Button } from '@/components/Button';
import { McpSettings } from '@/components/McpSettings';
import { ProfileEditor } from '@/components/ProfileEditor';
import { ProfileHandle } from '@/components/ProfileHandle';
import { Brand } from '@/components/Shell';
import { SourceEditor } from '@/components/SourceEditor';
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

async function subscribed(subscription: PushSubscription) {
  return (await api<{ subscribed: boolean }>('/api/push/status', subscription)).subscribed;
}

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
  online: boolean;
  pending: boolean;
  offlineReady: boolean;
  sync: () => Promise<void>;
  onChange: (value: Partial<Settings>) => Promise<void>;
  onImport: () => void;
  onLogout: () => Promise<void>;
}

export function Preferences({
  mobile, data, online, pending, offlineReady, sync, onChange, onImport, onLogout,
}: Props) {
  const [status, setStatus] = useState('');
  const [working, setWorking] = useState(false);
  const [push, setPush] = useState<PushSubscription | null>();
  const [backup, setBackup] = useState<File>();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [copied, setCopied] = useState<string>();
  const { settings, health, usage } = data;
  const flightAware = usage.provider === 'FlightAware';
  const locked = !online || working;
  const pushCapable = 'PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator;
  const sharing = settings.showTrips || settings.showStats;
  const profile = settings.handle && profilePath(settings.handle);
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
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(undefined), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!pushCapable || !online) return;
    let current = true;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then(async (subscription) => {
        const own = subscription && await subscribed(subscription);
        if (current) setPush(own ? subscription : null);
      })
      .catch(() => {
        if (!current) return;
        setPush(null);
        setStatus('Cannot read notification permissions on this device.');
      });
    return () => { current = false; };
  }, [pushCapable, online, data.account]);

  async function perform<T,>(fn: () => Promise<T>) {
    setWorking(true);
    setStatus('');
    try {
      return await fn();
    } finally {
      setWorking(false);
    }
  }
  async function request(fn: () => Promise<void>) {
    try {
      await perform(fn);
      return true;
    } catch (e) {
      setStatus((e as Error).message);
      return false;
    }
  }
  function saveSource(value: SourceChange) {
    return perform(async () => {
      try {
        return await api<SourceResult>('/api/source', value);
      } finally {
        await sync();
      }
    });
  }
  function change(delta: Partial<Settings>) {
    return request(() => onChange(delta));
  }
  async function togglePush() {
    if (push) {
      await api('/api/unsubscribe', { endpoint: push.endpoint });
      setPush(null);
      return;
    }
    if ((await Notification.requestPermission()) !== 'granted')
      throw new Error('Allow notifications for this site in your device settings.');
    const reg = await navigator.serviceWorker.ready;
    // The browser has one private subscription. Transfer it on explicit
    // opt-in, without invalidating a different account on a failed save.
    const subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: health.publicKey,
    });
    await api('/api/push', subscription);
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
            <ProfileHandle
              handle={settings.handle}
              disabled={locked}
              save={(handle) => perform(() => onChange({ handle }))}
            />
            <div>
              <Toggle checked={settings.showTrips} disabled={locked || !settings.handle} change={(showTrips) => change({ showTrips })}>
                Show trips
                <small>
                  {flightAware ? 'Upcoming trips and local times.' : 'Upcoming trips, local times and flight status.'} Hidden trips stay private.
                </small>
              </Toggle>
              <Toggle checked={settings.showStats} disabled={locked || !settings.handle} change={(showStats) => change({ showStats })}>
                Show statistics
                <small>Monthly activity, routes, rankings, arrivals and records. Entries and tail numbers stay private.</small>
              </Toggle>
              {profile && (
                <Collapsible.Root open={sharing}>
                  <Collapsible.Panel className="collapsible-panel" inert={!sharing}>
                    <div className="row pref-actions profile-links">
                      <a className="btn" href={profile} target="_blank" rel="noopener">
                        <ExternalLink size={17} /> Preview
                      </a>
                      {settings.showStats && settings.handle && (
                        <a className="btn" href={profilePath(settings.handle, true)} target="_blank" rel="noopener">
                          <ExternalLink size={17} /> Public logbook
                        </a>
                      )}
                      {navigator.clipboard && (
                        <Button
                          confirmed={copied === profile}
                          aria-label={copied === profile ? 'Copied' : 'Copy link'}
                          onClick={() =>
                            request(async () => {
                              await navigator.clipboard.writeText(new URL(profile, location.origin).href);
                              setCopied(profile);
                            })
                          }
                        >
                          <Copy size={17} /> Copy link
                        </Button>
                      )}
                    </div>
                  </Collapsible.Panel>
                </Collapsible.Root>
              )}
            </div>
          </section>
          {mobile && history}
          <section className="panel pref stack">
            <h2>
              <BellRing /> Flight alerts
            </h2>
            {usage.provider !== 'None' && (
              <p className="muted">Updates start up to {statusHours[usage.provider]} hours before departure.</p>
            )}
            {pushCapable ? (
              <Button
                disabled={locked || push === undefined || (!push && !health.publicKey)}
                onClick={() => request(togglePush)}
              >
                {push ? 'Turn off on this device' : push === undefined && online ? 'Checking notifications…' : 'Enable on this device'}
              </Button>
            ) : (
              <p className="notice">
                Web Push isn’t available here. On iPhone, add TakeOff to the Home Screen and open it there.
              </p>
            )}
            {pushCapable && !health.publicKey && (
              <small className="muted">Push notifications are unavailable on this server.</small>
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
              <span className="pref-state" data-active={usage.enabled} aria-hidden>
                {usage.enabled ? usage.provider : 'Manual'}
              </span>
            </h2>
            <SourceEditor active={usage.provider} sources={data.sources}
              disabled={locked} pending={pending} save={saveSource}
              defaultFrequency={settings.checkFrequency} alerts={health.alerts}
              onFrequencyChange={(checkFrequency) => change({ checkFrequency })} />
            <details className="source-info">
              <summary>Usage, keys and coverage</summary>
              <p>TakeOff tracks monthly usage per provider. Counts may differ from your bill and don’t reset when you change keys or restore a backup.</p>
              <p>TakeOff encrypts keys on the server for background checks and excludes them from backups.</p>
              <p>FlightAware uses 1 unit per live page or 4 per schedule page and replaces regional feeds. AeroDataBox uses 2 units per flight number lookup.</p>
              {!flightAware && (
                <>
                  <p>Regional updates and aircraft tracking can make external requests even without a key. Coverage and server limits apply.</p>
                  <dl className="source-grid">
                    <dt>VariFlight · China</dt>
                    <dd>{usage.china ? `${usage.chinaCalls} / 20 checks` : 'Off'}</dd>
                    <dt>ODPT · ANA and JAL</dt>
                    <dd>{usage.japan ? 'Configured' : 'Off'}</dd>
                    <dt>US, Taipei</dt>
                    <dd>Regional updates</dd>
                    <dt>Norway</dt>
                    <dd>Flight details only</dd>
                  </dl>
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
              Save your logbook, settings and tracks without your profile handle or provider key.
            </p>
            {pending && (
              <p className="notice">Finish syncing changes before backing up, restoring or signing out.</p>
            )}
            <div className="row pref-actions">
              <Button
                disabled={locked || pending}
                onClick={() =>
                  request(async () => {
                    const backup = await api<Blob>('/api/backup');
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(backup);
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
