import { DOMParser, onWarningStopParsing } from '@xmldom/xmldom';
import { z } from 'zod';
import type { Flight, Point, TrackInfo } from '../../shared/model';
import { coordinates, itinerary, km, observed, route, type Choice } from './paths';

const timestamp = z.iso.datetime({ offset: true });
const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/;

function point(lat: string | null, lon: string | null, time?: string | null): Point {
  if (!lat || !lon || !number.test(lat) || !number.test(lon) || !coordinates(+lat, +lon)) {
    throw new Error('Invalid latitude or longitude in track.');
  }
  if (time === undefined) return [+lat, +lon];
  const value = time?.trim();
  if (!value || !timestamp.safeParse(value).success) throw new Error('Use ISO track times with a UTC offset.');
  return [+lat, +lon, Date.parse(value)];
}

export function attachment(f: Flight, xml: string): TrackInfo {
  if (Buffer.byteLength(xml) > 8 * 1024 * 1024) throw new Error('Choose a GPX or KML file up to 8 MiB.');
  if (/<!\s*(?:DOCTYPE|ENTITY)/i.test(xml)) throw new Error('XML document types and entities are not supported.');
  let count = 0,
    depth = 0;
  for (let i = xml.indexOf('<'); i !== -1; i = xml.indexOf('<', i + 1)) {
    if (++count > 400_000) throw new Error('Too many elements in the track file.');
    const end = xml.indexOf('>', i + 1);
    if (end < 0) throw new Error('Incomplete XML track.');
    if (xml[i + 1] === '/') depth--;
    else if (xml[i + 1] !== '!' && xml[i + 1] !== '?' && xml[end - 1] !== '/') depth++;
    if (depth > 128) throw new Error('Too many levels of XML in the track file.');
    i = end;
  }
  let root;
  try {
    root = new DOMParser({ locator: false, onError: onWarningStopParsing }).parseFromString(
      xml,
      'application/xml',
    ).documentElement;
  } catch {
    throw new Error('Cannot read the XML. Choose a valid GPX or KML track file.');
  }
  if (!root || (root.localName !== 'gpx' && root.localName !== 'kml'))
    throw new Error('Expected a GPX or KML document.');
  const source = root.localName === 'gpx' ? 'GPX' : 'KML';
  const paths: Point[][] = [];
  let fixes = 0;
  const elements = root.getElementsByTagNameNS('*', '*');
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    if (
      source === 'GPX'
        ? element.localName !== 'trkseg'
        : element.localName !== 'LineString' && element.localName !== 'Track'
    )
      continue;
    const path: Point[] = [];
    if (source === 'GPX') {
      const children = element.children;
      for (let j = 0; j < children.length; j++) {
        const p = children[j];
        if (p.localName !== 'trkpt') continue;
        const date = p.getElementsByTagNameNS('*', 'time')[0];
        path.push(point(p.getAttribute('lat'), p.getAttribute('lon'), date?.textContent));
      }
    } else if (element.localName === 'LineString') {
      const coords = element.getElementsByTagNameNS('*', 'coordinates')[0]?.textContent;
      if (!coords?.trim()) throw new Error('The KML line has no coordinates.');
      for (const pair of coords.matchAll(/\S+/g)) {
        const parts = pair[0].split(',');
        if (parts.length > 3) throw new Error('Invalid KML coordinate.');
        path.push(point(parts[1], parts[0]));
        if (path.length > 100_000) throw new Error('Choose a track with up to 100,000 points.');
      }
    } else {
      const times = element.getElementsByTagNameNS('*', 'when');
      const coords = element.getElementsByTagNameNS('*', 'coord');
      if (times.length && times.length !== coords.length)
        throw new Error('KML coordinates and times do not line up.');
      for (let j = 0; j < coords.length; j++) {
        const parts = (coords[j].textContent ?? '').trim().split(/\s+/);
        if (parts.length > 3) throw new Error('Invalid KML track coordinate.');
        path.push(point(parts[1], parts[0], times[j]?.textContent));
      }
    }
    if (!path.length) continue;
    fixes += path.length;
    if (fixes > 100_000) throw new Error('Choose a track with up to 100,000 points.');
    let last: number | undefined;
    for (const p of path) {
      if (p[2] == null) continue;
      if (last != null && p[2] < last) throw new Error('Track times run backwards within a segment.');
      last = p[2];
    }
    paths.push(path);
  }
  const leg = route(f);
  const track = observed(paths, source, leg);
  if (
    !track.paths.some((path) => path.length > 1 && path.some((p) => p[0] !== path[0][0] || p[1] !== path[0][1]))
  ) {
    throw new Error('No continuous track found. Choose GPX track segments or a KML LineString or gx:Track.');
  }
  const window = itinerary(f);
  const first = paths[0][0],
    last = paths[paths.length - 1].at(-1)!;
  const wrongTime =
    window &&
    paths.some((path) => {
      const start = path[0][2],
        end = path[path.length - 1][2];
      return (
        (start != null && (start < window.start || start > window.end)) ||
        (end != null && (end < window.start || end > window.end))
      );
    });
  const wrongRoute = leg && (km(first, leg.from) > 75 || km(last, leg.to) > 75);
  if (wrongTime || wrongRoute) {
    const reason = wrongTime
      ? 'File times fall outside this flight.'
      : 'Recorded endpoints are far from the airports.';
    const candidate: Choice = { ...track, key: crypto.randomUUID(), reason };
    return { state: 'review', message: 'Check that this file belongs to this flight.', candidates: [candidate] };
  }
  return { state: 'ready', track };
}
