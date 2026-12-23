import type { Flight } from './model';

// Origin, destination, flight, carrier, aircraft, scheduled minutes, registration.
export const sectors = [
  ['JFK', 'LHR', 'BA178', 'British Airways', '777-300ER', 420, 'G-STBJ'],
  ['LHR', 'AMS', 'KL1002', 'KLM', 'E190', 80, 'PH-EXD'],
  ['AMS', 'OSL', 'KL1199', 'KLM', '737-800', 110, 'PH-BXB'],
  ['OSL', 'LHR', 'SK805', 'SAS', 'A320neo', 145, 'SE-ROA'],
  ['LHR', 'JFK', 'BA117', 'British Airways', '777-300ER', 480, 'G-STBK'],
  ['JFK', 'SFO', 'B615', 'JetBlue', 'A321', 384, 'N929JB'],
  ['SFO', 'HND', 'NH107', 'ANA', '787-9', 670, 'JA830A'],
  ['HND', 'CTS', 'JL517', 'Japan Airlines', 'A350-900', 95, 'JA04XJ'],
  ['CTS', 'HND', 'NH70', 'ANA', '777-200', 99, 'JA714A'],
  ['HND', 'ICN', 'KE720', 'Korean Air', 'A330-300', 148, 'HL7584'],
  ['ICN', 'TPE', 'BR159', 'EVA Air', 'A330-300', 170, 'B-16337'],
  ['TPE', 'SIN', 'SQ877', 'Singapore Airlines', '787-10', 285, '9V-SCA'],
  ['SIN', 'SYD', 'QF2', 'Qantas', 'A380-800', 475, 'VH-OQA'],
  ['SYD', 'LAX', 'QF11', 'Qantas', 'A380-800', 830, 'VH-OQB'],
  ['LAX', 'JFK', 'DL415', 'Delta Air Lines', '767-300', 335, 'N176DZ'],
] as const;

const itinerary = [
  ...sectors, ...sectors.slice(0, 5), sectors[0], sectors[4],
  ...sectors,
  ['JFK', 'LIS', 'TP210', 'TAP Air Portugal', 'A330-900', 405, 'CS-TUA'],
  ['LIS', 'MAD', 'TP1012', 'TAP Air Portugal', 'A320neo', 80, 'CS-TVA'],
  ['MAD', 'BCN', 'IB412', 'Iberia', 'A321', 75, 'EC-IXD'],
  ['BCN', 'FCO', 'VY6100', 'Vueling', 'A320', 110, 'EC-MLE'],
  ['FCO', 'ZRH', 'LX1727', 'SWISS', 'A220-300', 100, 'HB-JCA'],
  ['ZRH', 'CDG', 'LX638', 'SWISS', 'A220-100', 85, 'HB-JBA'],
  ['CDG', 'JFK', 'AF006', 'Air France', '777-300ER', 510, 'F-GZNA'],
] as const;

const calendar = [
  [3, 2, 0, 6, 2, 4, 3, 1, 4, 1, 0, 4],
  [2, 3, 2, 4, 2, 3, 6, 3, 1, 4, 2, 4],
  [0, 1, 0, 0, 2, 0, 3, 1, 0, 2, 1, 2],
  [2, 0, 1, 3, 2, 4, 0, 2, 1, 0, 2, 3],
  [1, 2, 4, 0, 2, 1, 6, 3, 2, 4, 1, 0],
  [3, 1, 0, 2, 5, 3, 4, 2, 1, 2, 2, 4],
  [2, 4, 2, 0, 3, 5, 2, 4, 7, 5, 5, 6],
];
const delays = [-12, 3, 16, -7, 0, 11, -2, 38, 6, -10, 7, 0, 79, -22, 2, 12, 23, -6, -4];

// End with the last complete month before the preview's recent trips.
export function sampleHistory(before: Date, id: (index: number) => string): Flight[] {
  const firstYear = before.getUTCFullYear() - calendar.length;
  const firstMonth = before.getUTCMonth();
  const flights: Flight[] = [];
  for (const [year, months] of calendar.entries()) {
    for (const [month, count] of months.entries()) {
      for (let day = 0; day < count; day++) {
        const index = flights.length;
        const [from, to, number, airline, aircraft, duration, tail] = itinerary[index % itinerary.length];
        const delay = index === 23 ? 202 : delays[index % delays.length];
        const leave = delay === 12 ? 25 : Math.max(-3, delay - 5);
        // London - Amsterdam - Oslo - London on one day. All departures stay on the origin's calendar date.
        const loop = count === 7 && day >= 2 && day <= 4;
        const start = Date.UTC(firstYear + year, firstMonth + month, loop ? 12 : 1 + day * 4, loop ? 6 + (day - 2) * 5 : 10);
        const time = (minutes: number) => new Date(start + minutes * 60_000).toISOString();
        const departure = time(0);
        flights.push({
          id: id(index), from, to, number, airline, aircraft, registration: index % 5 ? tail : undefined,
          outcome: 'flown', source: 'manual', date: departure.slice(0, 10), departure, arrival: time(duration),
          actualDeparture: time(leave), actualArrival: time(duration + delay),
          takeoff: time(leave + 13), landing: time(duration + delay - 8),
        });
      }
    }
  }
  return flights;
}
