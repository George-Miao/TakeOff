import type { ReactNode } from 'react';
import { ArrowLeftRight, Clock3, Route as RouteIcon } from 'lucide-react';
import { airport } from '@shared/airports';
import type { Route } from '@shared/model';
import type { Stats } from '@shared/stats';
import { Globe } from '@/components/Globe';
import { compactDuration } from '@/travel/timing';

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format;

function Totals({ stats }: { stats: Stats }) {
  const { actual, scheduled } = stats.duration;
  const timed = actual.flights + scheduled.flights;
  return (
    <>
      <div className="lb-kicker">
        <RouteIcon size={18} aria-hidden />
        Great-circle distance
      </div>
      <div className="lb-distance">
        {stats.distanceFlights ? (
          <>
            {number(stats.distanceKm)} <span>km</span>
          </>
        ) : (
          'Unknown'
        )}
      </div>
      {stats.distanceFlights < stats.flights && (
        <p className="lb-coverage">
          {stats.distanceFlights
            ? `Airport coordinates available for ${number(stats.distanceFlights)} of ${number(stats.flights)} flights`
            : 'Not enough airport coordinates to calculate distance'}
        </p>
      )}
      <div className="lb-totals">
        <div>
          <strong>{number(stats.flights)}</strong>Flights
        </div>
        <div>
          <strong>{timed ? compactDuration(actual.minutes + scheduled.minutes) : 'Unknown'}</strong>
          Air Time
        </div>
      </div>
      {timed > 0 && timed < stats.flights && (
        <p className="lb-coverage">
          Time known for {number(timed)} of {number(stats.flights)} flights
        </p>
      )}
    </>
  );
}

function Fact({ scene, label, value, note }: {
  scene: 'tower' | 'atlas' | 'tails' | 'route' | 'jet';
  label: ReactNode;
  value: number;
  note?: string;
}) {
  return (
    <div className="lb-fact" data-scene={scene}>
      <dt>{label}</dt>
      <dd>{value ? number(value) : <span>Unknown</span>}</dd>
      {note && <dd>{note}</dd>}
    </div>
  );
}

function coverage(known: number, total: number, unit: 'flights' | 'airports') {
  if (!known || known === total) return;
  return `From ${number(known)} of ${number(total)} ${unit}`;
}

function Facts({ stats }: { stats: Stats }) {
  const { airports, routes, delays } = stats;
  return (
    <section className="panel lb-facts" aria-label="Travel totals">
      <dl>
        <Fact scene="tower" label="Airports" value={airports.length} />
        <Fact
          scene="atlas"
          label="Countries"
          value={stats.countries}
          note={coverage(stats.countryAirports, airports.length, 'airports')}
        />
        <Fact
          scene="tails"
          label="Airlines"
          value={stats.airlines}
          note={coverage(stats.airlineFlights, stats.flights, 'flights')}
        />
        {stats.aircraft ? (
          <Fact
            scene="jet"
            label="Aircraft types"
            value={stats.aircraft}
            note={coverage(stats.aircraftFlights, stats.flights, 'flights')}
          />
        ) : (
          <Fact
            scene="route"
            label={<>Routes<span className="visually-hidden"> (both directions)</span></>}
            value={routes.length}
          />
        )}
      </dl>
      <div className="lb-delays">
        <span>
          <Clock3 size={17} aria-hidden />
          Arrivals 15+ min late
        </span>
        {delays.measured ? (
          <>
            <div className="lb-delay-rate">
              <span className="lb-bar" aria-hidden>
                <span style={{ width: `${(100 * delays.count) / delays.measured}%` }} />
              </span>
              <b>{number((100 * delays.count) / delays.measured)}%</b>
              <span>{number(delays.count)} of {number(delays.measured)} measured</span>
            </div>
            {delays.count > 0 && <b>{compactDuration(delays.minutes)} total delay</b>}
          </>
        ) : (
          <span>No comparable arrival times</span>
        )}
      </div>
    </section>
  );
}

export function Ranking({ title, rows }: { title: string; rows: Stats['routes'] | Stats['airports'] }) {
  return (
    <section className="panel lb-ranking">
      <div className="lb-rank-header">
        <h3>{title}</h3>
        <small>{number(rows.length)}</small>
        <span>Flights</span>
      </div>
      <ol aria-label={title} tabIndex={0}>
        {rows.map((row, index) => {
          const stop = 'code' in row ? airport(row.code) : undefined;
          return (
            <li key={'code' in row ? row.code : `${row.from}-${row.to}`}>
              <span className="lb-rank">{String(index + 1).padStart(2, '0')}</span>
              <span className="lb-rank-label">
                {'code' in row ? (
                  <>
                    <abbr>{row.code}</abbr>
                    <span>{stop?.city || stop?.name}</span>
                  </>
                ) : (
                  <>
                    <abbr>{row.from}</abbr>
                    <ArrowLeftRight size={15} role="img" aria-label="both ways" />
                    <abbr>{row.to}</abbr>
                  </>
                )}
              </span>
              <span className="lb-bar" aria-hidden>
                <span style={{ width: `${(100 * row.count) / rows[0].count}%` }} />
              </span>
              <b>{number(row.count)}</b>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function Summary({
  year,
  stats,
  routes,
  controls,
  entries,
  children = (
    <>
      <h2>A sky unwritten</h2>
      <p>This logbook starts with the first shared arrival.</p>
    </>
  ),
  measured,
}: {
  year: string;
  stats: Stats;
  routes: Route[];
  controls?: ReactNode;
  entries?: ReactNode;
  children?: ReactNode;
  measured?: { flights: number; km: number };
}) {
  return (
    <>
      <section className="lb-hero" aria-label="Flight map and totals">
        <div className="lb-map">
          <Globe routes={routes} viewKey={year} />
          <div className="lb-summary">
            {controls}
            {stats.flights ? <Totals stats={stats} /> : <div className="lb-empty">{children}</div>}
            {measured && (
              <p className="lb-coverage">
                Recorded distance: {number(measured.km)} km across {number(measured.flights)} complete{' '}
                {measured.flights === 1 ? 'track' : 'tracks'}
              </p>
            )}
          </div>
        </div>
      </section>
      <div className="map-content">
        {stats.flights > 0 && (
          <>
            <Facts stats={stats} />
            <div className="lb-rankings">
              <Ranking title="Top routes" rows={stats.routes} />
              <Ranking title="Top airports" rows={stats.airports} />
            </div>
          </>
        )}
        {entries}
      </div>
    </>
  );
}
