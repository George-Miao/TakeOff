import { useState, type ComponentProps } from 'react';
import type { FlightActions } from '@shared/model';
import { TrackPanel } from '@/components/TrackPanel';
import { FlightBoard } from '@/travel/Board';
import { session } from './store';

export function BoardCard(props: ComponentProps<typeof FlightBoard>) {
  return (
    <div className="tf-layout" style={{ maxWidth: 640, marginInline: 'auto' }}>
      <FlightBoard {...props} />
    </div>
  );
}

const detailFrame = {
  maxWidth: 680,
  marginInline: 'auto',
  '--detail-head': '68px',
  '--detail-pad': 'clamp(16px, 4.4vw, 28px)',
};

export function useTrackUpdates(id: string, sync: FlightActions['sync']) {
  const [tracks, setTracks] = useState<FlightActions['tracks']>({});
  async function refresh() {
    await sync();
    const info = session.data.tracks[id];
    setTracks((previous) => ({ ...previous, [id]: info }));
  }
  return { tracks, refresh };
}

export function TrackCard(props: ComponentProps<typeof TrackPanel>) {
  const { tracks, refresh } = useTrackUpdates(props.flight.id, props.sync);
  return (
    <div className="panel tf-detail-body" style={detailFrame}>
      <TrackPanel {...props} info={tracks[props.flight.id] ?? props.info} sync={refresh} />
    </div>
  );
}

export { detailFrame };
