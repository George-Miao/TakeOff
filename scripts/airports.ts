import Papa from 'papaparse';

// Run explicitly with `bun scripts/airports.ts` to update the checked-in offline index.
const revision = '2ebe87f9f98f76f6edb084ea51283b85f1b5fe0f';
const base = `https://raw.githubusercontent.com/mborsetti/airportsdata/${revision}`;

async function download(path: string) {
  const response = await fetch(`${base}/${path}`);
  if (!response.ok) throw new Error(`${path}: ${response.status} ${response.statusText}`);
  return response.text();
}

async function table(file: string) {
  const csv = await download(`airportsdata/${file}.csv`);
  const { data, errors } = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
  if (errors.length) throw new Error(`${file}: ${errors[0].message}`);
  return data;
}

const [airports, metros, license] = await Promise.all([
  table('airports'),
  table('iata_macs'),
  download('LICENSE'),
]);
const zones: string[] = [];
const zoneIndex = new Map<string, number>();
const rows = [];
const codes = new Set<string>();
for (const entry of airports) {
  const { iata, name, city, subd, tz, lat, lon } = entry;
  // Omit pseudo-ICAO identifiers assigned to seaplane bases and domestic-only strips.
  const icao = /^[A-Z]{4}$/.test(entry.icao) ? entry.icao : '';
  const code = iata || icao;
  if (!code) continue;
  if (
    (iata && !/^[A-Z]{3}$/.test(iata)) ||
    !name ||
    !entry.country ||
    !tz ||
    !lat ||
    !lon ||
    !(Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180)
  )
    throw new Error(`Invalid airport ${code}`);
  for (const key of [iata, icao]) {
    if (!key) continue;
    if (codes.has(key)) throw new Error(`Duplicate airport code ${key}`);
    codes.add(key);
  }
  // The FAA records use US subdivisions for these two ISO 3166-1 territories.
  let country = entry.country;
  if (country === 'US' && subd === 'Puerto Rico') country = 'PR';
  if (country === 'US' && subd === 'Virgin Islands') country = 'VI';
  if (!zoneIndex.has(tz)) zoneIndex.set(tz, zones.push(tz) - 1);
  rows.push([code, iata ? icao : '', name, city, country, +lat, +lon, zoneIndex.get(tz)!] as const);
}
rows.sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1));

// A metro is a search alias, never a physical airport or a time zone.
const aliases = Object.fromEntries(
  metros.map((row) => [row['Airport Code'], [row['City Code'], row['City Name'], row['Airport Name']]]),
);
const directory = new URL('../shared/data/', import.meta.url);
const metadata = JSON.stringify({ revision, license, zones, aliases });
const json = `${metadata.slice(0, -1)},"rows":[\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n]}\n`;
await Bun.write(new URL('LICENSE', directory), license);
await Bun.write(new URL('airports.json', directory), json);
console.log(`Generated ${rows.length} airports (${codes.size} codes, ${zones.length} zones) from ${revision}`);
