import { ReactNode, useMemo } from 'react';
import { BellOff, ChevronDown, EyeOff, PlaneTakeoff, Plus } from 'lucide-react';
import type { PublicLeg } from '@shared/http';
import { isUpcoming, journeys } from '@shared/journeys';
import type { Flight, FlightActions } from '@shared/model';
import { Globe } from '@/components/Globe';
import { FlightBoard, FlightRow, Timeline } from '@/travel/Board';
import { flightOverview, publicOverview } from '@/travel/review';
import { useNow } from '@/travel/timing';
import '@/travel/flights.css';

function Welcome({ firstFlight, children }: { firstFlight: boolean; children: ReactNode }) {
  return (
    <div className="tf-welcome-copy">
      <span className="tf-kicker">
        <PlaneTakeoff size={17} aria-hidden="true" />
        {firstFlight ? 'Your first flight' : 'No upcoming flights'}
      </span>
      <h2>
        Where to <span>next?</span>
      </h2>
      <p>{firstFlight ? 'Search by flight number or route.' : 'Add a flight to track your next trip.'}</p>
      <div className="row sky-actions">{children}</div>
    </div>
  );
}

type OwnerFlights = FlightActions & { actions: ReactNode };

export function Flights(props: OwnerFlights | { trips: PublicLeg[][] }) {
  const now = useNow();
  const trips = 'trips' in props ? props.trips : undefined;
  const owner = 'flights' in props ? props : undefined;
  const { flights, reports, actions, inspect } = owner ?? {};
  const groups = useMemo(() => flights && journeys(flights), [flights]);
  const { main, focus, later, review, routes } = useMemo(() => {
    if (!flights || !reports || !groups) return publicOverview(trips ?? [], now);
    const { active, review, routes } = flightOverview(flights, reports, now);
    const isActive = (f: Flight) => active.has(f.id);
    const main = groups.find((legs) => legs.some((f) => isUpcoming(f, now))) ??
      groups.find((legs) => legs.some(isActive));
    const focus = main?.find(isActive) ?? main?.find((f) => isUpcoming(f, now));
    const later = groups.filter((group) => group !== main && group.some(isActive));
    return { main, focus, later, review, routes };
  }, [flights, reports, groups, trips, now]);
  const secondary = later.length > 0 || review.length > 0;
  const globe = <Globe routes={routes} />;
  const reviewLink = review.length > 0 && (
    <a href="#tf-review" className={focus ? 'tf-review-link' : 'btn'}>
      Review ({review.length}) <ChevronDown size={14} aria-hidden />
    </a>
  );
  return (
    <>
      {(owner || !focus) && <h1 className="visually-hidden">{owner ? 'Flights' : 'Upcoming'}</h1>}
      <div className={`map-page tf-layout${focus ? ' tf-columns' : ''}`}>
        {focus ? (
          <section className="tf-section tf-overview" aria-label="Upcoming routes">
            <div className="tf-section-head">
              <h2>Upcoming routes</h2>
              <div>
                {routes.length > 0 && <span>{routes.length} {routes.length === 1 ? 'flight' : 'flights'}</span>}
                {reviewLink}
              </div>
            </div>
            {globe}
          </section>
        ) : (
          <section className="tf-welcome">
            {owner ? (
              <Welcome firstFlight={owner.flights.length === 0}>
                {actions ?? (
                  <button className="btn primary" type="button" onClick={() => owner.edit()}>
                    <Plus size={19} aria-hidden />
                    Add flight
                  </button>
                )}
                {reviewLink}
              </Welcome>
            ) : (
              <div className="tf-welcome-copy"><h2>No upcoming trips</h2></div>
            )}
            <div className="tf-world">{globe}</div>
          </section>
        )}
        <div className="map-content">
          {focus && main && (
            <section className="tf-section tf-next">
              <div className="tf-trip-heading">
                <div className="tf-section-head">
                  {owner ? <h2>Next trip</h2> : <h1>Upcoming</h1>}
                  <div>
                    {main.length > 1 && <span>{main.length} legs</span>}
                    {main.some((f) => 'hidden' in f && f.hidden) && (
                      <span>
                        <EyeOff size={15} aria-hidden="true" />
                        Hidden
                      </span>
                    )}
                    {main.some((f) => 'muted' in f && f.muted) && (
                      <span>
                        <BellOff size={15} aria-hidden="true" />
                        Muted
                      </span>
                    )}
                  </div>
                </div>
                {actions}
              </div>
              <FlightBoard
                key={'id' in focus ? focus.id : undefined}
                provider={owner?.provider}
                flight={focus}
                reports={'id' in focus ? reports?.[focus.id] : undefined}
                online={owner?.online}
                now={now}
                refresh={owner?.refresh}
                open={inspect && 'id' in focus ? () => inspect(focus) : undefined}
              />
              {main.length > 1 && (
                <div className="panel tf-next-legs">
                  <Timeline legs={main} reports={reports} inspect={inspect} now={now} />
                </div>
              )}
            </section>
          )}
          {secondary && (
            <div className="tf-secondary">
              {later.map((group, index) => (
                <div className="panel" key={'id' in group[0] ? group[0].id : index}>
                  <Timeline legs={group} reports={reports} inspect={inspect} now={now} />
                </div>
              ))}
              {owner && review.length > 0 && (
                <section className="tf-section" id="tf-review">
                  <div className="tf-section-head">
                    <h2>Review &amp; cancellations</h2>
                  </div>
                  <div className="panel tf-timeline tf-review-list">
                    {review.map((f) => (
                      <FlightRow key={f.id} flight={f} reports={owner.reports[f.id]} now={now} open={() => owner.inspect(f)} />
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
