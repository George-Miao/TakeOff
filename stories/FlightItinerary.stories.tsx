import type { ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { Flight, Status } from '@shared/model';
import {
  Carrier,
  Direction,
  FlightDate,
  FlightNumber,
  RouteName,
  FlightStatus,
  outcomes,
  statusLabels,
} from '@/travel/Itinerary';
import { flight } from './fixtures';
import { booked, codeshare, routeOnly, shared } from './flightCases';
import { scenarios } from './scenarios';

type Identity = ComponentProps<typeof FlightNumber>;
type Samples = Identity & {
  carriers?: Flight[];
  identities?: Identity['flight'][];
  statuses?: Status[];
  saved?: Flight['outcome'][];
  dates?: string[][];
};

const meta = {
  title: 'Components/Flights/Itinerary',
  component: FlightNumber,
  args: { flight: codeshare, compact: false },
  parameters: { panel: 'full' },
  decorators: [
    (Story) => (
      <div className="panel stack tf-detail-body" style={{ padding: 'var(--panel-inset)' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<Samples>;
export default meta;
type Story = StoryObj<Samples>;

const carriers = [
  booked,
  flight({ number: 'BA178', airline: 'BA' }),
  flight({ number: 'kal-0717', airline: undefined }),
  flight({ number: '3U 8888', airline: undefined }),
  flight({ number: 'U2123', airline: undefined }),
  codeshare,
  flight({ ...codeshare, airline: 'KE' }),
  flight({ number: 'ZZZ123', airline: 'North Coast Charter' }),
  flight({ number: '', airline: 'DL' }),
  flight({ number: '', airline: undefined }),
];

const examples = {
  Codeshare: { args: meta.args },
  CarrierAndTicket: {
    args: { ...meta.args, carriers },
    render: ({ compact, carriers }) => (
      <>
        {carriers?.map((leg) => (
          <div className="tf-detail-row" key={`${leg.number}-${leg.airline}`}>
            <h3 className="tf-carrier"><Carrier flight={leg} /></h3>
            <FlightNumber flight={leg} compact={compact} />
          </div>
        ))}
      </>
    ),
  },
  PublicIdentities: {
    args: { ...meta.args, identities: [shared, { ...shared, airline: 'ZZZ' }, routeOnly] },
    render: ({ identities, compact }) => (
      <>
        {identities?.map((leg) => (
          <div className="row between" key={leg.airline ?? leg.to}>
            <RouteName from={leg.from} to={leg.to} />
            <FlightNumber flight={leg} compact={compact} />
          </div>
        ))}
      </>
    ),
  },
  StatusAndOutcome: {
    args: { ...meta.args, statuses: Object.keys(statusLabels) as Status[], saved: Object.keys(outcomes) as Flight['outcome'][] },
    render: ({ statuses, saved }) => (
      <>
        <h3>Reported status</h3>
        <div className="tf-badges">
          {statuses?.map((status) => <FlightStatus status={status} key={status} />)}
        </div>
        <h3>Saved outcome</h3>
        <div className="tf-badges">
          {saved?.map((status) => <FlightStatus status={status} key={status} />)}
        </div>
      </>
    ),
  },
  AirportsAndDates: {
    args: { ...meta.args, dates: [
      ['2026-06-15', 'KJFK', 'LHR'],
      ['2026-12-31', 'LHR', 'LGW'],
      ['2027-01-01', 'QXQ', 'CDG'],
      ['2028-02-29', 'ZZZ', 'QXQ'],
    ] },
    render: ({ dates }) => (
      <>
        {dates?.map(([day, from, to]) => (
          <div className="row" key={day}>
            <FlightDate day={day} />
            <div className="stack">
              <RouteName from={from} to={to} />
              <div className="row">
                <span data-side="departure"><Direction side="departure" /> <abbr>{from}</abbr></span>
                <span data-side="arrival"><Direction side="arrival" /> <abbr>{to}</abbr></span>
              </div>
            </div>
          </div>
        ))}
      </>
    ),
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Itinerary', ...scenarios(examples, meta.args) };
