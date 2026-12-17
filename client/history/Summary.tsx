import type { ReactNode } from 'react';
import {
  ArrowLeftRight,
  Clock3,
  Earth,
  Layers,
  MapPin,
  Plane,
  Route as RouteIcon,
  type LucideIcon,
} from 'lucide-react';
import { airport } from '@shared/airports';
import type { Route } from '@shared/model';
import type { Stats } from '@shared/stats';
import { Globe } from '@/components/Globe';
import { compactDuration } from '@/travel/timing';

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format;

function Totals({ stats }: { stats: Stats }) {
  const { actual, scheduled } = stats.duration;
  const timed = actual.flights + scheduled.flights;
  const mixed = actual.flights > 0 && scheduled.flights > 0;
  const label = !timed || mixed ? 'Flight time' : actual.flights ? 'Actual time' : 'Scheduled time';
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
          <strong>{number(stats.flights)}</strong>Arrivals
        </div>
        <div>
          <strong>{timed ? compactDuration(actual.minutes + scheduled.minutes) : 'Unknown'}</strong>
          {label}
        </div>
      </div>
      {timed > 0 && (mixed || timed < stats.flights) && (
        <p className="lb-breakdown">
          {mixed && (
            <span>
              {compactDuration(actual.minutes)} actual · {compactDuration(scheduled.minutes)} scheduled
            </span>
          )}
          {timed < stats.flights && (
            <span>
              Time known for {number(timed)} of {number(stats.flights)} flights
            </span>
          )}
        </p>
      )}
    </>
  );
}

function Fact({
  icon: Icon,
  label,
  value,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  children: ReactNode;
}) {
  return (
    <div className="lb-fact">
      <dt>
        <Icon size={17} aria-hidden />
        {label}
      </dt>
      <dd>
        {value ? <strong>{number(value)}</strong> : <span className="lb-unknown">Unknown</span>}
        {value > 0 && <span>{children}</span>}
      </dd>
    </div>
  );
}

function coverage(known: number, total: number, unit: 'flight' | 'airport') {
  const count = known === total ? number(total) : `${number(known)} of ${number(total)}`;
  return `From ${count} ${unit}${total === 1 ? '' : 's'}`;
}

function Facts({ stats }: { stats: Stats }) {
  const { airports, routes, delays } = stats;
  return (
    <section className="panel lb-facts" aria-label="Travel totals">
      <dl>
        <Fact icon={MapPin} label="Airports" value={airports.length}>
          {stats.aircraft ? `${number(routes.length)} ${routes.length === 1 ? 'route' : 'routes'}` : coverage(stats.flights, stats.flights, 'flight')}
        </Fact>
        <Fact icon={Earth} label="Countries" value={stats.countries}>
          {coverage(stats.countryAirports, airports.length, 'airport')}
        </Fact>
        <Fact icon={Plane} label="Airlines" value={stats.airlines}>
          {coverage(stats.airlineFlights, stats.flights, 'flight')}
        </Fact>
        {stats.aircraft ? (
          <Fact icon={Layers} label="Aircraft types" value={stats.aircraft}>
            {coverage(stats.aircraftFlights, stats.flights, 'flight')}
          </Fact>
        ) : (
          <Fact icon={RouteIcon} label="Routes" value={routes.length}>
            Both directions
          </Fact>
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

function Ranking({ title, rows }: { title: string; rows: Stats['routes'] | Stats['airports'] }) {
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
                    {row.code}
                    <span>{stop?.city || stop?.name}</span>
                  </>
                ) : (
                  <>
                    {row.from}
                    <ArrowLeftRight size={15} role="img" aria-label="both ways" />
                    {row.to}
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
  stats,
  routes,
  controls,
  entries,
  children,
  measured,
}: {
  stats: Stats;
  routes: Route[];
  controls?: ReactNode;
  entries?: ReactNode;
  children: ReactNode;
  measured?: { flights: number; km: number };
}) {
  return (
    <>
      <section className="lb-hero" aria-label="Flight map and totals">
        <div className="lb-map">
          <Globe routes={routes} />
        </div>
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
