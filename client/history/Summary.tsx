import type { ReactNode } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { airport } from '@shared/airports';
import type { Route } from '@shared/model';
import type { Stats } from '@shared/stats';
import { Globe } from '@/components/Globe';
import { compactDuration } from '@/travel/timing';
import { Flag } from './Flag';

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format;
const laps = new Intl.NumberFormat('en', { maximumSignificantDigits: 3 }).format;
const fraction = new Intl.NumberFormat('en', { maximumSignificantDigits: 2 }).format;

function Totals({ stats }: { stats: Stats }) {
  const { actual, scheduled } = stats.duration;
  const timed = actual.flights + scheduled.flights;
  const moonPercent = (stats.distanceKm / 384_400) * 100;
  return (
    <>
      <div className="lb-kicker">Great-circle distance</div>
      <div className="lb-distance">
        {stats.distanceFlights ? (
          <>
            {number(stats.distanceKm)} <span>km</span>
          </>
        ) : (
          'Unknown'
        )}
      </div>
      {stats.distanceFlights > 0 && (
        <section className="row lb-milestones" aria-label="Milestones">
          <span><strong>{laps(stats.distanceKm / 40_075)}×</strong> Around Earth</span>{' '}
          <span><strong>{moonPercent < 10 ? fraction(moonPercent) : number(moonPercent)}%</strong> To the Moon</span>
        </section>
      )}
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

function Fact({ label, value, note }: {
  label: ReactNode;
  value: number;
  note?: string;
}) {
  return (
    <div className="lb-fact">
      <dt>{label}</dt>
      <dd>{value ? number(value) : <span>Unknown</span>}</dd>
      {note && <dd>{note}</dd>}
    </div>
  );
}

function coverage(known: number, total: number, unit: 'flights' | 'airports') {
  if (!known || known === total) return;
  return `${number(known)}/${number(total)} ${unit}`;
}

function Facts({ stats, showDelays }: { stats: Stats; showDelays: boolean }) {
  const { airports, routes, delays } = stats;
  return (
    <section className="lb-facts" aria-label="Travel totals">
      <dl>
        <Fact label="Airports" value={airports.length} />
        <Fact
          label="Countries"
          value={stats.countries}
          note={coverage(stats.countryAirports, airports.length, 'airports')}
        />
        <Fact
          label="Airlines"
          value={stats.airlines}
          note={coverage(stats.airlineFlights, stats.flights, 'flights')}
        />
        {stats.aircraft ? (
          <Fact
            label="Aircraft types"
            value={stats.aircraft}
            note={coverage(stats.aircraftFlights, stats.flights, 'flights')}
          />
        ) : (
          <Fact
            label={<>Routes<span className="visually-hidden"> (both directions)</span></>}
            value={routes.length}
          />
        )}
      </dl>
      {showDelays && (
        <div className="lb-delays">
          <span>Arrivals 15+ min late</span>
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
      )}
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
                    {stop?.country && <Flag country={stop.country} />}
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
  reports,
  entries,
  children = (
    <>
      <h2>A sky unwritten</h2>
      <p>This logbook starts with the first shared arrival.</p>
    </>
  ),
}: {
  year: string;
  stats: Stats;
  routes: Route[];
  controls?: ReactNode;
  reports?: ReactNode;
  entries?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <section className="lb-hero" aria-label="Flight map and totals">
        <div className="lb-map">
          <Globe routes={routes} viewKey={year} />
          <div className="lb-summary">
            {controls && <div className="row lb-tools">{controls}</div>}
            {stats.flights ? (
              <>
                <Totals stats={stats} />
                <Facts stats={stats} showDelays={!reports || !stats.delays.measured} />
              </>
            ) : <div className="lb-empty">{children}</div>}
          </div>
        </div>
      </section>
      <div className="map-content">
        {stats.flights > 0 && (
          <>
            {reports}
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
