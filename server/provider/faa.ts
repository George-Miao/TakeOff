import { FeedError, field, interval, observation, type Board, type Download } from './feeds';
import { tag, xml } from './xml';

export async function faa(download: Download): Promise<Board> {
  const { text, fetched } = await download('https://nasstatus.faa.gov/api/airport-status-information');
  const root = xml(text, 'AIRPORT_STATUS_INFORMATION');
  // NAS Status Update_Time is Java-style "Wed Dec 16 23:58:43 2026 GMT", not ISO.
  const stamp = tag(root, 'Update_Time') ?? '';
  const at = Date.parse(stamp.replace(/^\w{3} (\w{3}) +(\d+) ([\d:]+) (\d{4}) GMT$/, '$2 $1 $4 $3 GMT'));
  if (!Number.isFinite(at)) throw new FeedError('Missing NAS update time');
  const notices = new Map<string, Set<string>>();
  for (const group of root.getElementsByTagName('Delay_type')) {
    const name = tag(group, 'Name');
    if (!name) continue;
    for (const airport of group.getElementsByTagName('ARPT')) {
      const code = field(airport.textContent);
      const event = airport.parentElement;
      if (!code || !event) continue;
      const reason = tag(event, 'Reason');
      const events = notices.get(code) ?? new Set<string>();
      events.add(`${code}: ${name}${reason ? ` (${reason})` : ''}`);
      notices.set(code, events);
    }
  }
  return {
    lookup({ from, to }) {
      const events = [...(notices.get(from) ?? []), ...(notices.get(to) ?? [])];
      if (!events.length) return;
      // An airport-wide average or closure with exceptions is never an individual delay or cancellation.
      return {
        ...observation('FAA', fetched, at, at + 2 * interval.FAA),
        context: `Airport conditions only. ${events.join('; ')}`,
      };
    },
  };
}
