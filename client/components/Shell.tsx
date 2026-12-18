import { useEffect, type ReactNode } from 'react';
import { NavLink } from 'react-router';
import { BookOpen, Globe2, PlaneTakeoff, Settings2 } from 'lucide-react';
import { paths } from '@shared/navigation';

function trackScroll(attribute: string, threshold: number) {
  return (element: HTMLElement | null) => {
    if (!element) return;
    const update = () => element.toggleAttribute(attribute, window.scrollY > threshold);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update);
      element.removeAttribute(attribute);
    };
  };
}

const trackMapOverlap = trackScroll('data-scrolled', 0);
const trackHeader = trackScroll('data-compact', 24);

const ownerTabs = [
  [paths.flights, 'Flights', PlaneTakeoff],
  [paths.logbook, 'Logbook', BookOpen],
  [paths.settings, 'Settings', Settings2],
] as const;

const publicTabs = [
  [paths.profile, 'Flights', PlaneTakeoff],
  [paths.profileLogbook, 'Logbook', BookOpen],
] as const;

export function Shell({ mobile, page, actions, profile, children }: {
  mobile: boolean;
  page: string;
  actions?: ReactNode;
  profile?: { name?: string; showTabs: boolean };
  children: ReactNode;
}) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [page]);
  const Bar = mobile ? 'footer' : 'header';
  const tabs = profile ? publicTabs : ownerTabs;
  const navigation = (!profile || profile.showTabs) && (
    <nav aria-label="Main">
      {tabs.map(([to, label, Icon]) => (
        <NavLink key={to} to={to} end={to === paths.profile} aria-label={label} title={label}>
          <Icon size={18} aria-hidden />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
  return (
    <>
      {(!mobile || navigation) && (
        <Bar className="app-bar" data-compact={mobile || undefined} ref={!mobile && navigation ? trackHeader : null}>
          <div className="wrap row between">
            {!mobile && <Brand />}
            {navigation}
            {profile ? !mobile && (
              <span className="tag profile-tag" title={profile.name}>
                <Globe2 size={15} /> {page === paths.trip ? 'Shared trip' : 'Public profile'}
              </span>
            ) : actions}
          </div>
        </Bar>
      )}
      <main className="wrap main" ref={mobile && page !== paths.settings ? trackMapOverlap : null}>
        {children}
      </main>
    </>
  );
}

export function Brand() {
  return (
    <span className="brand">
      <img src="/mark.svg" width="36" height="36" alt="" />
      TakeOff
    </span>
  );
}

export function SourceName({ source }: { source: string }) {
  switch (source) {
    case 'AeroDataBox':
      return <a href="https://aerodatabox.com/">{source}</a>;
    case 'FlightAware':
      return <a href="https://www.flightaware.com/commercial/aeroapi/">{source}</a>;
    case 'TPE':
      return <a href="https://data.gov.tw/en/datasets/26194">{source}</a>;
    default:
      return source;
  }
}
