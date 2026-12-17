import Papa from 'papaparse';
import { toInstant } from '../../shared/airports';
import type { Report, Status } from '../../shared/model';
import { booked, FeedError, field, movement, numberOf, observation, type Board, type Download } from './feeds';

const statuses: Record<string, Status> = {
  'on time': 'scheduled',
  scheduled: 'scheduled',
  準時: 'scheduled',
  boarding: 'boarding',
  'final call': 'boarding',
  登機中: 'boarding',
  登機: 'boarding',
  最後登機: 'boarding',
  delayed: 'delayed',
  delay: 'delayed',
  延誤: 'delayed',
  延遲: 'delayed',
  departed: 'departed',
  已離站: 'departed',
  'took off': 'airborne',
  已起飛: 'airborne',
  landed: 'landed',
  已降落: 'landed',
  arrived: 'arrived',
  已抵達: 'arrived',
  已到達: 'arrived',
  diverted: 'diverted',
  轉降: 'diverted',
  canceled: 'canceled',
  cancelled: 'canceled',
  取消: 'canceled',
  已取消: 'canceled',
};

function taipeiTime(date: string, time: string) {
  const day = /^(\d{4})[/-]?(\d{1,2})[/-]?(\d{1,2})$/.exec(date);
  const clock = /^(\d{1,2}):?(\d\d)(?::?(\d\d))?$/.exec(time);
  if (!day || !clock) return;
  return toInstant(
    `${day[1]}-${day[2].padStart(2, '0')}-${day[3].padStart(2, '0')}`,
    `${clock[1]}:${clock[2]}:${clock[3] ?? '00'}`,
    'TPE',
  );
}

// https://data.gov.tw/dataset/26194 (ADIP). The estimated date may roll over after midnight.
export async function taoyuan(download: Download): Promise<Board> {
  const { text, fetched } = await download('https://odp.taoyuan-airport.com/dataset/2023081816?format=csv');
  const { data, errors, meta } = Papa.parse<Record<string, string>>(text, {
    delimiter: ',',
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.normalize('NFKC').trim(),
    transform: (value) => value.trim(),
  });
  const required = ['航空公司代碼', '班次', '表訂日期', '表訂時間', '往來地點'];
  const direction = meta.fields?.includes('種類') ? '種類' : '方向';
  if (errors.length || ![direction, ...required].every((name) => meta.fields?.includes(name))) {
    throw new FeedError('Invalid airport board CSV');
  }
  return {
    lookup(leg) {
      const arrival = leg.to === 'TPE';
      let result: Report | undefined;
      for (const row of data) {
        if (row[direction] !== (arrival ? 'A' : 'D') || row.往來地點 !== (arrival ? leg.from : leg.to)) continue;
        const flight = numberOf(row.班次.startsWith(row.航空公司代碼) ? row.班次 : row.航空公司代碼 + row.班次);
        if (!flight || !leg.numbers.includes(flight)) continue;
        const scheduled = taipeiTime(row.表訂日期, row.表訂時間);
        if (!scheduled || !booked(leg, arrival, scheduled)) continue;
        if (result) return;
        let status: Status | undefined;
        for (const message of [row.航班動態英文, row.航班動態中文, row.航班狀態]) {
          const label = message?.toLowerCase().replace(/\s+/g, ' ');
          if (!label) continue;
          const bilingual = /^([\p{Script=Han}]+)\s*([a-z ]+)$/u.exec(label);
          const key = bilingual ? bilingual[2] : label;
          if (Object.hasOwn(statuses, key)) {
            status = statuses[key];
            break;
          }
        }
        result = movement(observation('TPE', fetched), arrival, {
          status,
          scheduled,
          estimate: taipeiTime(row.預計日期, row.預計時間),
          gate: field(row.機門),
          terminal: field(row.航廈),
          belt: field(row.行李轉盤),
          aircraft: field(row.機型),
        });
      }
      return result;
    },
  };
}
