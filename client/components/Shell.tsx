import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { BookOpen, PlaneTakeoff, Settings2 } from 'lucide-react';
import { paths, profilePath } from '@shared/navigation';
import { GlobeAccessory, MapCameraProvider } from '@/components/Globe';
import { author, repository } from '../../package.json';

function trackMapOverlap(element: HTMLElement | null) {
  if (!element) return;
  const update = () => element.toggleAttribute('data-scrolled', window.scrollY > 0);
  update();
  window.addEventListener('scroll', update, { passive: true });
  return () => {
    window.removeEventListener('scroll', update);
    element.removeAttribute('data-scrolled');
  };
}

const ownerTabs = [
  [paths.flights, 'Flights', PlaneTakeoff],
  [paths.logbook, 'Logbook', BookOpen],
  [paths.settings, 'Settings', Settings2],
] as const;

function Tabs({ handle }: { handle?: string }) {
  const tabs = handle ? [
    [profilePath(handle), 'Flights', PlaneTakeoff],
    [profilePath(handle, true), 'Logbook', BookOpen],
  ] as const : ownerTabs;
  const location = useLocation();
  const [pending, setPending] = useState<string>();
  useEffect(() => setPending(undefined), [location]);

  return (
    <nav aria-label="Main">
      {tabs.map(([to, label, Icon]) => (
        <NavLink
          key={to}
          to={to}
          end={!!handle}
          aria-label={label}
          title={label}
          data-pending={pending === to || undefined}
          onClick={(event) => {
            if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
              setPending(to);
            }
          }}
        >
          <Icon size={18} aria-hidden />
        </NavLink>
      ))}
    </nav>
  );
}

export function Shell({ mobile, page, detailId, actions, profile, children }: {
  mobile: boolean;
  page: string;
  detailId?: string;
  actions?: ReactNode;
  profile?: { name?: string; avatar?: string; handle?: string; showTabs: boolean };
  children: ReactNode;
}) {
  const shell = useRef<HTMLDivElement>(null);
  // Activity hides the list before effect cleanup, which can already clamp its scroll offset.
  const listTop = useRef(0);
  const origin = useRef<{ page: string; trigger: Element | null }>(null);
  useLayoutEffect(() => {
    const panel = shell.current!;
    const previous = origin.current;
    if (!detailId && previous?.page === page) {
      panel.scrollTop = listTop.current;
      if (previous.trigger instanceof HTMLElement) previous.trigger.focus({ preventScroll: true });
    } else {
      if (!detailId) listTop.current = 0;
      window.scrollTo(0, 0);
      panel.scrollTop = 0;
    }
    if (detailId) return;
    return () => {
      origin.current = { page, trigger: document.activeElement };
    };
  }, [page, detailId]);
  const identity = profile && (profile.name || profile.avatar) ? (
    <>
      {profile.avatar && <img width="34" height="34" src={profile.avatar} alt="" />}
      {profile.name && <span dir="auto">{profile.name}</span>}
    </>
  ) : null;
  const accessory = identity && (profile?.handle ? (
    <Link
      className="profile-link"
      to={profilePath(profile.handle)}
      aria-label={profile.name ? `${profile.name} - Public profile` : 'Public profile'}
      title={profile.name || 'Public profile'}
    >
      {identity}
    </Link>
  ) : <span className="profile-link">{identity}</span>);
  const navigation = (!profile || (profile.showTabs && profile.handle)) && <Tabs handle={profile?.handle} />;
  return (
    <div
      ref={shell}
      className="app-shell"
      data-layout={mobile ? 'mobile' : 'split'}
      onScroll={detailId ? undefined : (event) => { listTop.current = event.currentTarget.scrollTop; }}
    >
      {navigation && (
        <footer className="app-bar">
          {navigation}
          {actions}
        </footer>
      )}
      <main className="wrap main" ref={mobile && page !== paths.settings ? trackMapOverlap : null}>
        <GlobeAccessory value={accessory}>
          <MapCameraProvider wide={!mobile}>{children}</MapCameraProvider>
        </GlobeAccessory>
      </main>
    </div>
  );
}

export function Brand({ variant = 'wordmark', as: Tag = 'footer' }: {
  variant?: 'wordmark' | 'about';
  as?: 'header' | 'footer';
}) {
  const wordmark = (
    <span className="brand">
      <img src="/mark.svg" width="36" height="36" alt="" />
      TakeOff
    </span>
  );
  if (variant === 'wordmark') return wordmark;
  return (
    <Tag className="app-about">
      <a
        href={repository.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="TakeOff on GitHub"
        title="TakeOff on GitHub"
      >
        {wordmark}
      </a>
      <small>by {author}</small>
    </Tag>
  );
}

type StatusPageProps = { variant: 'missing' } | {
  variant?: 'custom';
  title: string;
  children: ReactNode;
  action?: ReactNode;
};

export function StatusPage(props: StatusPageProps) {
  const { title, children, action } = props.variant === 'missing' ? {
    title: 'Page not found',
    children: 'Check the address or ask for a new link.',
    action: <a className="btn primary" href={paths.flights}>Open TakeOff</a>,
  } : props;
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
