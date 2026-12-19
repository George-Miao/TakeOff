import type { Meta, StoryObj } from '@storybook/react-vite';
import type { Flight, Status } from '@shared/model';
import {
  Carrier,
  Direction,
  FlightDate,
  FlightNumber,
  RouteName,
  StatusBadge,
  outcomes,
  statusLabels,
} from '@/travel/Itinerary';
import { flight } from './fixtures';
import { booked, codeshare, routeOnly, shared } from './flightCases';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Flights/Itinerary',
  component: FlightNumber,
  args: { flight: codeshare, compact: false },
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <div className="panel stack tf-detail-body" style={{ maxWidth: 620, padding: 20, marginInline: 'auto' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FlightNumber>;
export default meta;
type Story = StoryObj<typeof meta>;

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
  Codeshare: {},
  CarrierAndTicket: {
    render: ({ compact }) => (
      <>
        {carriers.map((leg) => (
          <div className="tf-detail-row" key={`${leg.number}-${leg.airline}`}>
            <h3 className="tf-carrier"><Carrier flight={leg} /></h3>
            <FlightNumber flight={leg} compact={compact} />
          </div>
        ))}
      </>
    ),
  },
  PublicIdentities: {
    render: () => (
      <>
        {[shared, { ...shared, airline: 'ZZZ' }, routeOnly].map((leg) => (
          <div className="row between" key={leg.airline ?? leg.to}>
            <RouteName from={leg.from} to={leg.to} />
            <FlightNumber flight={leg} />
          </div>
        ))}
      </>
    ),
  },
  StatusAndOutcome: {
    render: () => (
      <>
        <h3>Reported status</h3>
        <div className="tf-badges">
          {(Object.keys(statusLabels) as Status[]).map((status) => <StatusBadge status={status} key={status} />)}
        </div>
        <h3>Saved outcome</h3>
        <div className="tf-badges">
          {(Object.keys(outcomes) as Flight['outcome'][]).map((status) => <StatusBadge status={status} key={status} />)}
        </div>
      </>
    ),
  },
  AirportsAndDates: {
    render: () => (
      <>
        {[
          ['2026-06-15', 'KJFK', 'LHR'],
          ['2026-12-31', 'LHR', 'LGW'],
          ['2027-01-01', 'QXQ', 'CDG'],
          ['2028-02-29', 'ZZZ', 'QXQ'],
        ].map(([day, from, to]) => (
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

export const Playground = { name: 'Itinerary', ...scenarios(examples) };
