import { sampleHistory } from '@shared/sample-flights';
import { minutes } from '@/travel/timing';
import { id } from './fixtures';

const flights = sampleHistory(new Date('2026-01-01'), (index) => id(index + 500));

export const logbooks = {
  Frequent: flights,
  FirstFlight: [flights[0]],
  LongDelay: flights.slice(0, 103).map((flight, i) => ({
    ...flight, landing: undefined,
    actualArrival: new Date(Date.parse(flight.arrival!) + (i ? 60 : 67) * 60_000).toISOString(),
  })),
  Diverted: [{ ...flights[0], divertedTo: 'MAN' }],
  UnknownDistance: [{ ...flights[0], to: 'ZZZX' }],
  NoArrivalTimes: flights.slice(-12).map(({ actualArrival, actualDeparture, landing, takeoff, ...f }) => f),
  OnTime: flights.filter((f) => minutes(f.arrival!, f.actualArrival!) < 15),
  AllLate: flights.filter((f) => minutes(f.arrival!, f.actualArrival!) >= 15),
  PartialCoverage: [
    ...flights.slice(0, 2),
    { ...flights[3], divertedTo: 'ZZZX', actualArrival: undefined, landing: undefined },
    { ...flights[6], actualArrival: undefined, landing: undefined, airline: undefined },
  ],
};
