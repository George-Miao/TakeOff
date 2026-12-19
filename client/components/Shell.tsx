import { useEffect, useRef, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { BookOpen, Globe2, PlaneTakeoff, Settings2 } from 'lucide-react';
import { paths } from '@shared/navigation';
import { GlobeAccessory } from '@/components/Globe';
import { author, repository } from '../../package.json';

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
  profile?: { name?: string; avatar?: string; showTabs: boolean };
  children: ReactNode;
}) {
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    shell.current?.scrollTo(0, 0);
  }, [page]);
  const Bar = mobile ? 'footer' : 'header';
  const tabs = profile ? publicTabs : ownerTabs;
  const identity = profile && (profile.name || profile.avatar) ? (
    <Link
      className="profile-tag profile-link"
      to={paths.profile}
      aria-label={profile.name ? `${profile.name} - Public profile` : 'Public profile'}
      title={profile.name || 'Public profile'}
    >
      {profile.avatar && <img width="34" height="34" src={profile.avatar} alt="" />}
      {profile.name && <span dir="auto">{profile.name}</span>}
    </Link>
  ) : null;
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
    <div ref={shell} className="app-shell">
      {(!mobile || navigation) && (
        <Bar className="app-bar" data-compact={mobile || undefined} ref={!mobile && navigation ? trackHeader : null}>
          <div className="wrap row between">
            {!mobile && <Brand />}
            {navigation}
            {profile ? !mobile && (identity ?? (
              <span className="tag profile-tag">
                <Globe2 size={15} /> {page === paths.trip ? 'Shared trip' : 'Public profile'}
              </span>
            )) : actions}
          </div>
        </Bar>
      )}
      <main className="wrap main" ref={mobile && page !== paths.settings ? trackMapOverlap : null}>
        <GlobeAccessory value={mobile ? identity : null}>{children}</GlobeAccessory>
      </main>
    </div>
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

export function StatusPage({ title, children, action }: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <main className="status-page">
      <div className="status-pass">
        <div className="status-copy">
          <div role="status">
            <h1>{title}</h1>
            <p>{children}</p>
          </div>
          {action}
        </div>
        <Brand />
      </div>
    </main>
  );
}

export function MissingPage() {
  return (
    <StatusPage title="Page not found" action={<a className="btn primary" href={paths.flights}>Open TakeOff</a>}>
      Check the address or ask for a new link.
    </StatusPage>
  );
}

export function About({ as: Tag = 'footer' }: { as?: 'header' | 'footer' }) {
  return (
    <Tag className="app-about">
      <a
        href={repository.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="TakeOff on GitHub"
        title="TakeOff on GitHub"
      >
        <Brand />
      </a>
      <small>by {author}</small>
    </Tag>
  );
}
