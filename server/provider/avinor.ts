import type { Element } from '@xmldom/xmldom';
import type { Report } from '../../shared/model';
import { booked, FeedError, interval, movement, numberOf, observation, zoned, type Board, type Download } from './feeds';
import { tag, xml } from './xml';

// Avinor's own airport selector, not every airfield in Norway (notably not Torp).
export const avinorAirports: Record<string, true> = {
  AES: true,
  ALF: true,
  ANX: true,
  BDU: true,
  BJF: true,
  BGO: true,
  BVG: true,
  BOO: true,
  BNN: true,
  FRO: true,
  FDE: true,
  HFT: true,
  EVE: true,
  HAA: true,
  HVG: true,
  KKN: true,
  KRS: true,
  KSU: true,
  LKL: true,
  LKN: true,
  MEH: true,
  MQN: true,
  MOL: true,
  MJF: true,
  OSY: true,
  HOV: true,
  OSL: true,
  RRS: true,
  RVK: true,
  RET: true,
  SDN: true,
  SSJ: true,
  SOG: true,
  SOJ: true,
  SVG: true,
  SKN: true,
  LYR: true,
  SVJ: true,
  TOS: true,
  TRD: true,
  VDS: true,
  VRY: true,
  VAW: true,
};

function aliases(row: Element, name: string) {
  const values: string[] = [];
  for (const node of row.getElementsByTagName(name)) {
    const text = node.textContent?.trim();
    if (text) values.push(...text.split(/\s*[,;|]\s*|\s+/));
  }
  return values;
}

function matchesNumber(row: Element, numbers: string[]) {
  const flight = numberOf(tag(row, 'flight_id') ?? tag(row, 'flightId'));
  if (flight && numbers.includes(flight)) return true;
  const shares = aliases(row, 'codeshareFlightNumbers');
  if (!shares.length) return false;
  const carriers = aliases(row, 'codeshareAirlineDesignators');
  const suffixes = aliases(row, 'codeshareOperationalSuffixs');
  if (suffixes.length && suffixes.length !== shares.length) return false;
  return shares.some((value, i) => {
    const code = /^\d+$/.test(value) && carriers.length === shares.length ? carriers[i] + value : value;
    const share = numberOf(code + (suffixes[i] ?? ''));
    return !!share && numbers.includes(share);
  });
}

// https://partner.avinor.no/en/services/flight-data/ specifies UTC, including older zone-less examples.
function avinorTime(text: string | null | undefined) {
  if (!text) return;
  return zoned(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(text) ? `${text}Z` : text);
}

export async function avinor(download: Download, code: string): Promise<Board> {
  const { text, fetched } = await download(
    `https://asrv.avinor.no/XmlFeed/v1.0?airport=${code}&TimeFrom=6&TimeTo=12&codeshare=Y`,
  );
  const root = xml(text, 'airport');
  const name = root.getAttribute('name');
  if (name && /^[A-Z]{3}$/.test(name) && name !== code) throw new FeedError('Wrong airport in XML response');
  const board = root.getElementsByTagName('flights').item(0);
  const at = avinorTime(board?.getAttribute('lastUpdate'));
  if (!board || at === undefined) throw new FeedError('Missing board update time');
  const flights = board.getElementsByTagName('flight');
  return {
    lookup(leg) {
      const arrival = leg.to === code;
      let result: Report | undefined;
      for (const row of flights) {
        if (tag(row, 'arr_dep') !== (arrival ? 'A' : 'D') || tag(row, 'airport') !== (arrival ? leg.from : leg.to))
          continue;
        if (!matchesNumber(row, leg.numbers)) continue;
        const epoch = avinorTime(tag(row, 'schedule_time'));
        if (epoch === undefined) continue;
        const scheduled = new Date(epoch).toISOString();
        if (!booked(leg, arrival, scheduled)) continue;
        if (result) return;
        const state = row.getElementsByTagName('status').item(0);
        const status = state?.getAttribute('code');
        const time = avinorTime(state?.getAttribute('time'));
        const revised = time === undefined ? undefined : new Date(time).toISOString();
        const actual = status === (arrival ? 'A' : 'D');
        result = movement(observation('Avinor', fetched, at, at + 2 * interval.Avinor), arrival, {
          scheduled,
          gate: tag(row, 'gate'),
          terminal: tag(row, 'terminal'),
          belt: tag(row, 'belt_number'),
          status: status === 'C' ? 'canceled' : actual ? (arrival ? 'arrived' : 'departed') : undefined,
          actual: actual ? revised : undefined,
          // N is the time of another announcement, not the flight's new time.
          estimate: status === 'E' ? revised : undefined,
        });
      }
      return result;
    },
  };
}
