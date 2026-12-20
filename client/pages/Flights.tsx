import { ReactNode, useMemo } from 'react';
import { BellOff, ChevronDown, EyeOff, PlaneTakeoff, Plus } from 'lucide-react';
import type { PublicLeg } from '@shared/http';
import { isUpcoming, journeys } from '@shared/journeys';
import type { Flight, FlightActions } from '@shared/model';
import { Button } from '@/components/Button';
import { Globe } from '@/components/Globe';
import { Brand } from '@/components/Shell';
import { TripAlerts } from '@/components/TripAlerts';
import { FlightBoard, FlightUpdates, Timeline } from '@/travel/Board';
import { flightOverview, publicOverview } from '@/travel/review';
import { useNow } from '@/travel/timing';
import '@/travel/flights.css';

function Welcome({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div className="tf-welcome-copy">
      <span className="tf-kicker">
        <PlaneTakeoff size={17} aria-hidden="true" />
        {label}
      </span>
      <h2>
        Where to <span>next?</span>
      </h2>
      {children}
    </div>
  );
}

type PublicFlights = { trips: PublicLeg[][]; link?: { token: string; publicKey?: string } };

export function Flights(props: (FlightActions & { updatesLimited?: boolean }) | PublicFlights) {
  const now = useNow();
  const link = 'trips' in props ? props.link : undefined;
  const single = !!link;
  const trips = 'trips' in props ? props.trips : undefined;
  const owner = 'flights' in props ? props : undefined;
  const { flights, reports, inspect } = owner ?? {};
  const groups = useMemo(() => flights && journeys(flights), [flights]);
  const { main, focus, later, review, routes } = useMemo(() => {
    if (!flights || !reports || !groups) return publicOverview(trips ?? [], now, single);
    const { active, review, routes } = flightOverview(flights, reports, now);
    const isActive = (f: Flight) => active.has(f.id);
    const main = groups.find((legs) => legs.some((f) => isUpcoming(f, now))) ??
      groups.find((legs) => legs.some(isActive));
    const focus = main?.find(isActive) ?? main?.find((f) => isUpcoming(f, now));
    const later = groups.filter((group) => group !== main && group.some(isActive));
    return { main, focus, later, review, routes };
  }, [flights, reports, groups, trips, now, single]);
  const timeline = main && main.length > 1 ? [main, ...later] : later;
  const secondary = timeline.length > 0 || review.length > 0;
  const globe = <Globe routes={routes} viewKey="flights" />;
  const reviewLink = review.length > 0 && (
    <a href="#tf-review" className={focus ? 'tf-review-link' : 'btn'}>
      Review ({review.length}) <ChevronDown size={14} aria-hidden />
    </a>
  );
  return (
    <>
      <h1 className="visually-hidden">Flights</h1>
      <div className="map-page tf-layout">
        {focus ? (
          <section className="tf-section tf-overview" aria-labelledby="tf-routes">
            <div className="tf-section-head">
              <h2 id="tf-routes">Routes</h2>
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
              <Welcome label={owner.flights.length ? 'No upcoming flights' : 'Your first flight'}>
                <p>{owner.flights.length ? 'Add a flight to track your next trip.' : 'Search by flight number or route.'}</p>
                <div>
                  <div className="row sky-actions">
                    <Button variant="primary" onClick={() => owner.edit()}>
                      <Plus size={19} aria-hidden />
                      Add flight
                    </Button>
                    {reviewLink}
                  </div>
                  <FlightUpdates limited={owner.updatesLimited} />
                </div>
              </Welcome>
            ) : (
              <Welcome label="No upcoming trips" />
            )}
            <div className="tf-world">{globe}</div>
          </section>
        )}
        <div className="map-content">
          {focus && main && (
            <section className="tf-section tf-next">
              <div className="tf-section-head">
                <h2>{single ? 'Itinerary' : 'Next trip'}</h2>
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
                {link?.publicKey && <TripAlerts token={link.token} publicKey={link.publicKey} />}
              </div>
              <FlightBoard
                key={'id' in focus ? focus.id : undefined}
                flight={focus}
                reports={'id' in focus ? reports?.[focus.id] : undefined}
                now={now}
                updatesLimited={owner?.updatesLimited}
                open={inspect && 'id' in focus ? () => inspect(focus) : undefined}
              />
            </section>
          )}
          {secondary && (
            <div className="tf-secondary">
              {timeline.length > 0 && <Timeline trips={timeline} reports={reports} inspect={inspect} now={now} />}
              {owner && review.length > 0 && (
                <section className="tf-section" id="tf-review">
                  <div className="tf-section-head">
                    <h2>Review &amp; cancellations</h2>
                  </div>
                  <Timeline trips={review.map(f => [f])} reports={owner.reports} inspect={owner.inspect} now={now} />
                </section>
              )}
            </div>
          )}
        </div>
      </div>
      <Brand variant="about" />
    </>
  );
}
