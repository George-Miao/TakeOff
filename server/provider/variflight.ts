import { createHash } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import type { Report, Status } from '../../shared/model';
import {
  booked,
  FeedError,
  field,
  interval,
  localTime,
  numberOf,
  observation,
  parseJson,
  record,
  type Board,
  type Download,
  type Leg,
} from './feeds';

// Count attempts before dispatch, including timeouts whose actual billing cannot be known.
// No third-party response, key or plaintext itinerary is persisted in the meter.
export function createMeter(db: Database) {
  db.run(`CREATE TABLE IF NOT EXISTS regional_variflight (
    month TEXT NOT NULL, started INTEGER NOT NULL, request_hash TEXT NOT NULL
  )`);
  const count = db.query<{ calls: number }, [string]>(
    'SELECT COUNT(*) AS calls FROM regional_variflight WHERE month = ?',
  );
  const reserve = db.query(`INSERT INTO regional_variflight (month, started, request_hash)
    SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM regional_variflight WHERE month = ?1) < 20
    AND NOT EXISTS (SELECT 1 FROM regional_variflight WHERE request_hash = ?3 AND started > ?4)`);
  const prune = db.query('DELETE FROM regional_variflight WHERE month < ? AND started <= ?');
  return {
    used(now: number) {
      return count.get(new Date(now).toISOString().slice(0, 7))!.calls;
    },
    claim(now: number, request: string) {
      const month = new Date(now).toISOString().slice(0, 7);
      const earliest = now - interval.VariFlight;
      const hash = createHash('sha256').update(request).digest('hex');
      prune.run(month, earliest);
      if (reserve.run(month, now, hash, earliest).changes) return true;
      if (count.get(month)!.calls >= 20) throw new FeedError('Monthly limit of 20 requests reached');
      return false;
    },
  };
}

// Aviation MCP is stateless JSON-RPC over streamable HTTP. One tools/call, no paging,
// retries, balance changes, or credentials in the URL. https://ai.variflight.com/docs/aviation
function numberRequest(key: string, fnum: string, date: string, dep: string, arr: string): RequestInit {
  return {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'X-API-Key': key,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'searchFlightsByNumber', arguments: { fnum, date, dep, arr } },
    }),
  };
}

function flightRows(body: string) {
  const rpc = parseJson(body);
  if (
    !record(rpc) ||
    rpc.jsonrpc !== '2.0' ||
    rpc.id !== 1 ||
    rpc.error ||
    !record(rpc.result) ||
    rpc.result.isError
  ) {
    throw new FeedError('Flight number lookup failed');
  }
  const messages = rpc.result.content;
  if (
    !Array.isArray(messages) ||
    messages.length !== 1 ||
    messages[0]?.type !== 'text' ||
    typeof messages[0].text !== 'string'
  ) {
    throw new FeedError('Unexpected MCP result');
  }
  const text: string = messages[0].text;
  if (/^Error(?: executing tool|:)/i.test(text.trimStart()))
    throw new FeedError('Flight number tool returned an error');
  const data = parseJson(text);
  if (record(data) && Number(data.error_code ?? 0) !== 0) throw new FeedError('Flight data request rejected');
  const flights = record(data) && 'data' in data ? data.data : data;
  const rows = Array.isArray(flights) ? flights.flat() : [flights];
  if (!rows.every(record) || rows.some((row) => !row.FlightNo)) throw new FeedError('Invalid flight number data');
  return rows;
}

// https://dataworks.variflight.com/api-docs/flight-status-query-v3.md, Flight Status Codes.
const states: Record<string, Status> = {
  '0': 'scheduled',
  schedule: 'scheduled',
  计划: 'scheduled',
  '1': 'airborne',
  departure: 'airborne',
  起飞: 'airborne',
  '2': 'arrived',
  arrival: 'arrived',
  到达: 'arrived',
  '3': 'canceled',
  cancel: 'canceled',
  取消: 'canceled',
  '4': 'delayed',
  delay: 'delayed',
  延误: 'delayed',
  '5': 'diverted',
  diversion: 'diverted',
  备降: 'diverted',
  '11': 'diverted',
  return: 'diverted',
  返航: 'diverted',
  '13': 'uncertain',
  'delay alert': 'uncertain',
  可能延误: 'uncertain',
  '14': 'uncertain',
  'cancellation alert': 'uncertain',
  可能取消: 'uncertain',
  '31': 'diverted',
  '32': 'diverted',
  '33': 'diverted',
  '41': 'diverted',
  '42': 'diverted',
  '43': 'diverted',
  '73': 'canceled',
  'cancel in advance': 'canceled',
  提前取消: 'canceled',
};

function value(input: unknown) {
  const text = field(input);
  if (text !== '0') return text;
}

export async function variFlight(download: Download, key: string, fnum: string, flight: Leg): Promise<Board> {
  const init = numberRequest(key, fnum, flight.date, flight.from, flight.to);
  const { text, fetched } = await download('https://ai.variflight.com/servers/aviation/mcp', init);
  const rows = flightRows(text);
  return {
    lookup(leg) {
      let result: Report | undefined;
      for (const row of rows) {
        const { from, to } = leg;
        if (row.FlightDepcode !== from || row.FlightArrcode !== to) continue;
        if (![row.FlightNo, row.ShareFlightNo].some((n) => leg.numbers.includes(numberOf(n) ?? ''))) continue;
        const departure = localTime(row.FlightDeptimePlanDate, from);
        const original = localTime(row.FFlightDeptimePlanDate, from);
        if ((!departure || !booked(leg, false, departure)) && (!original || !booked(leg, false, original)))
          continue;
        if (result) return;
        const report = observation('VariFlight', fetched, fetched, fetched + interval.VariFlight);
        const label = field(row.FlightState)?.toLowerCase();
        const status = label && Object.hasOwn(states, label) ? label : field(row.FlightStateNum);
        if (status && Object.hasOwn(states, status)) report.status = states[status];
        if (
          (!report.status || report.status === 'scheduled' || report.status === 'delayed') &&
          /^(?:boarding|登机|登机中|正在登机)$/i.test(field(row.BoardState) ?? '')
        )
          report.status = 'boarding';
        report.gate = value(row.BoardGate);
        report.terminal = value(row.FlightHTerminal);
        report.arrivalTerminal = value(row.FlightTerminal);
        report.belt = value(row.BaggageID);
        report.aircraft = value(row.ftype) ?? value(row.generic);
        report.registration = value(row.AircraftNumber);
        // The package's takeoff/landing fields are distinct from off-block and on-block.
        report.takeoff = localTime(row.FlightDeptimeDate, from);
        report.landing = localTime(row.FlightArrtimeDate, to);
        report.actualDeparture = localTime(row.FlightOutgateTime, from);
        report.actualArrival = localTime(row.FlightIngateTime, to);
        const depEstimate = localTime(row.FlightDeptimeReadyDate, from);
        const arrEstimate = localTime(row.FlightArrtimeReadyDate, to);
        report.departure = report.actualDeparture ?? (depEstimate !== departure ? depEstimate : undefined);
        report.arrival =
          report.actualArrival ??
          (arrEstimate !== localTime(row.FlightArrtimePlanDate, to) ? arrEstimate : undefined);
        result = report;
      }
      return result;
    },
  };
}
