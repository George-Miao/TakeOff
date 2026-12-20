import type { ReactNode } from 'react';
import { useSplitView } from '@/hooks/useSplitView';
import { paths } from '@shared/navigation';
import '@/components/skeleton.css';

function Bar({ width, height = 14 }: { width: number | string; height?: number | string }) {
  return <span className="sk-bar" style={{ width, height }} />;
}

function Stop() {
  return (
    <div className="tf-stop">
      <span className="sk-bar sk-marker" />
      <div className="tf-airport"><Bar width="64%" height={16} /></div>
      <div className="tf-stop-info sk-pair">
        <Bar width="min(80%, 110px)" height={31} />
        <Bar width="min(90%, 132px)" height={12} />
      </div>
      <Bar width="18cqi" height={26} />
    </div>
  );
}

function FlightsSkeleton() {
  return (
    <div className="map-page tf-layout skeleton" aria-hidden>
      <div className="tf-section tf-overview">
        <div className="tf-section-head"><Bar width={70} height={18} /><Bar width={52} /></div>
        <div className="tg-globe sk-map" />
      </div>
      <div className="map-content">
        <div className="tf-section tf-next">
          <div className="tf-section-head"><Bar width={102} height={19} /></div>
          <div className="panel tf-board">
            <div className="tf-banner">
              <div className="row between"><Bar width="42%" /><Bar width={74} height={24} /></div>
              <Bar width="74%" height="clamp(26px, 6cqi, 38px)" />
              <div className="tf-headline"><Bar width="min(42%, 124px)" height={14} /><Bar width="min(36%, 96px)" height={18} /></div>
            </div>
            <div className="tf-body">
              <div className="tf-stops">
                <Stop />
                <div className="tf-connection"><Bar width="48%" height={12} /></div>
                <Stop />
              </div>
            </div>
          </div>
        </div>
        <div className="tf-secondary">
          {[0, 1].map(i => (
            <div key={i} className="panel row sk-leg">
              <Bar width={36} height={54} />
              <div className="sk-pair"><Bar width="38%" height={12} /><Bar width="80%" height={18} /></div>
              <Bar width="24%" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function LogbookSkeleton() {
  return (
    <div className="lb map-page skeleton" aria-hidden>
      <div className="lb-hero">
        <div className="lb-map">
          <div className="tg-globe sk-map" />
          <div className="lb-summary">
            <Bar width={104} height={23} />
            <Bar width="53%" height={12} />
            <Bar width="80%" height="clamp(40px, 14cqi, 65px)" />
            <div className="lb-totals">
              <div className="sk-pair"><Bar width={50} height={26} /><Bar width={54} height={12} /></div>
              <div className="sk-pair"><Bar width="36cqi" height={26} /><Bar width={62} height={12} /></div>
            </div>
          </div>
        </div>
      </div>
      <div className="map-content">
        <div className="panel lb-facts">
          <dl>
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="lb-fact">
                <dt><Bar width="56%" /></dt>
                <dd><Bar width="37%" height={30} /></dd>
              </div>
            ))}
          </dl>
          <div className="lb-delays"><Bar width="38%" /><Bar width="21%" /></div>
        </div>
        <div className="lb-rankings">
          {[0, 1].map(i => (
            <div key={i} className="panel lb-ranking stack">
              <Bar width="43%" height={20} />
              {[33, 28, 21, 17, 12].map(width => (
                <div key={width} className="row between"><Bar width="39%" /><Bar width={`${width}%`} height={8} /></div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SettingsSkeleton() {
  return (
    <div className="preferences skeleton" aria-hidden>
      <div className="sk-about"><Bar width={64} height={64} /><Bar width={98} height={22} /><Bar width={58} /></div>
      <div className="settings-grid">
        {[[2, 4], [1, 2, 3]].map(column => (
          <div key={column.length} className="stack">
            {column.map(count => (
              <div key={count} className="panel pref stack">
                <div className="row"><Bar width={36} height={36} /><Bar width="37%" height={19} /></div>
                <Bar width="84%" />
                {Array.from({ length: count }, (_, i) => (
                  <div key={i} className="row between sk-setting">
                    <div className="sk-pair"><Bar width="48%" /><Bar width="86%" height={12} /></div>
                    <Bar width={42} height={25} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PageSkeleton({ page, variant = 'embedded' }: {
  page: string;
  variant?: 'embedded' | 'opening';
}) {
  const logbook = page === paths.logbook || page === paths.profileLogbook;
  const settings = page === paths.settings;
  const content = (
    <>
      <span className="visually-hidden" role="status">Loading {logbook ? 'logbook' : settings ? 'settings' : 'flights'}...</span>
      {logbook ? <LogbookSkeleton /> : settings ? <SettingsSkeleton /> : <FlightsSkeleton />}
    </>
  );
  return variant === 'opening' ? <OpeningFrame>{content}</OpeningFrame> : content;
}

function OpeningFrame({ children }: { children: ReactNode }) {
  const split = useSplitView();
  return (
    <div className="app-shell" data-layout={split ? 'split' : 'mobile'}>
      <main className="wrap main">{children}</main>
    </div>
  );
}

export function SignInSkeleton() {
  return (
    <>
      <span className="visually-hidden" role="status">Loading sign-in options...</span>
      <div aria-hidden>
        <div className="field"><Bar width={114} /><Bar width="100%" height={52} /></div>
        <Bar width="100%" height={50} />
      </div>
    </>
  );
}
