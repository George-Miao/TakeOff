import { useState, type ComponentProps } from 'react';
import { expect, waitFor, within } from 'storybook/test';
import type { Flight } from '@shared/model';
import { Dialog, DialogPresence } from '@/components/Dialog';
import { FlightDetail, FlightTitle, MissingFlight } from '@/travel/FlightDetail';
import { now } from './fixtures';
import { BoardCard, useTrackUpdates } from './FlightFrames';

export function FlightDialog({ flight, flights, inspect, save, ...props }: ComponentProps<typeof FlightDetail>) {
  const [open, setOpen] = useState(true);
  const [selected, setSelected] = useState<string>();
  const [updates, setUpdates] = useState<Record<string, Flight>>({});
  const logbook = flights.map((leg) => updates[leg.id] ?? (leg.id === flight.id ? flight : leg));
  const current = logbook.find((leg) => leg.id === (selected ?? flight.id));
  const card = current ?? flight;
  const { tracks, refresh } = useTrackUpdates(card.id, props.sync);

  async function record(next: Flight[]) {
    await save(next);
    setUpdates((saved) => ({ ...saved, ...Object.fromEntries(next.map((leg) => [leg.id, leg])) }));
  }

  return (
    <>
      <BoardCard
        flight={card}
        reports={props.reports[card.id]}
        now={now}
        open={() => setOpen(true)}
      />
      <DialogPresence>
        {open && (
          <Dialog key={current?.id} title={<FlightTitle flight={current} />} close={() => setOpen(false)}>
            {current ? (
              <FlightDetail
                {...props}
                flight={current}
                flights={logbook}
                tracks={{ ...props.tracks, ...tracks }}
                sync={refresh}
                save={record}
                inspect={(leg) => {
                  inspect(leg);
                  setSelected(leg.id);
                }}
              />
            ) : <MissingFlight />}
          </Dialog>
        )}
      </DialogPresence>
    </>
  );
}

export async function showSection(canvasElement: HTMLElement, name: string | RegExp) {
  const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog');
  const panel = within(dialog);
  const heading = await panel.findByRole('heading', { name });
  await waitFor(() => expect(heading).toBeVisible());
  heading.scrollIntoView({ block: 'center' });
  return panel;
}
