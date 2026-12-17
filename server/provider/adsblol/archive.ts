import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { extract } from 'tar-stream';
import { collect, type Matches } from './match';
import { minute, type Itinerary } from '../../tracks/paths';

const MiB = 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });
export interface Cursor {
  release: string;
  offset: number;
  sizes: number[];
  valid: number;
  corrupt: number;
}

// Only small control documents use this. The release itself never goes into a
// response buffer, temporary file, or SQLite blob.
export async function smallBody(response: Response) {
  if (!response.body) throw new Error('Missing response body.');
  const reader = response.body.getReader();
  let text = '',
    size = 0;
  const utf8 = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + utf8.decode();
      size += value.byteLength;
      if (size > 2 * MiB) throw new Error('Oversized response.');
      text += utf8.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
}

// The annual directory is keyed by publication year, not necessarily by the
// UTC date inside the release tag. Never follow a URL supplied by a backup.
export function parseReleases(text: string, year: number) {
  const releases = new Map<string, string[]>();
  const prefix = `https://github.com/adsblol/globe_history_${year}/releases/download/`;
  for (const line of text.split(/\r?\n/)) {
    const links = line
      .trim()
      .split(',')
      .filter((link) => /\.tar(?:\.[a-z]{2})?$/.test(link))
      .sort();
    if (!links.length || !links[0].startsWith(prefix)) continue;
    const tag = links[0].slice(prefix.length).split('/')[0];
    const match = /^v(\d{4}\.\d{2}\.\d{2})-planes-readsb-(prod|staging|test)-\d+$/.exec(tag);
    if (!match) continue;
    const date = match[1].replaceAll('.', '-');
    if (match[2] === 'test' && date >= '2023-03-11') continue;
    const base = `${prefix}${tag}/${tag}.tar`;
    if (
      !(links.length === 1 && links[0] === base) &&
      !links.every((link, i) => link === `${base}.${String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))}`)
    )
      continue;
    if (!releases.has(date)) releases.set(date, links);
  }
  return releases;
}

export function archiveDirectory() {
  const cache = new Map<string, { expires: number; releases: Map<string, string[]> }>();
  return async (date: string, signal: AbortSignal) => {
    const year = Number(date.slice(0, 4));
    const years = date.slice(5, 7) === '12' && year < new Date().getUTCFullYear() ? [year, year + 1] : [year];
    for (const y of years) {
      for (const file of ['PREFERRED_RELEASES', 'ALL_RELEASES']) {
        const url = `https://raw.githubusercontent.com/adsblol/globe_history_${y}/main/${file}.txt`;
        let page = cache.get(url);
        if (!page || page.expires <= Date.now()) {
          const response = await fetch(url, {
            redirect: 'error',
            signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
          });
          let releases: Map<string, string[]>;
          if (response.status === 404) {
            await response.body?.cancel();
            releases = new Map();
          } else {
            if (!response.ok) {
              await response.body?.cancel();
              throw new Error(`Archive directory unavailable (${response.status}).`);
            }
            releases = parseReleases(await smallBody(response), y);
            if (!releases.size) throw new Error('Unrecognized archive directory.');
          }
          page = { expires: Date.now() + 6 * 60 * minute, releases };
          cache.set(url, page);
        }
        const urls = page.releases.get(date);
        if (urls) return { urls, release: createHash('sha256').update(urls.join(',')).digest('hex') };
      }
    }
  };
}

// Resume from the next tar header, not the last network chunk. A single gzip
// member, or even the 512-byte header itself, may straddle two GitHub assets.
export async function* parts(urls: string[], cursor: Cursor, signal: AbortSignal) {
  let skip = cursor.offset;
  for (let i = 0; i < urls.length; i++) {
    const known = cursor.sizes[i];
    if (known && skip >= known) {
      skip -= known;
      continue;
    }
    const idle = new AbortController();
    const timer = setTimeout(() => idle.abort(), 2 * minute);
    const headers = new Headers({ 'Accept-Encoding': 'identity' });
    if (skip) headers.set('Range', `bytes=${skip}-`);
    const init: RequestInit = { headers, redirect: 'manual', signal: AbortSignal.any([signal, idle.signal]) };
    try {
      let response = await fetch(urls[i], init);
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('Location');
        await response.body?.cancel();
        if (!location) throw new Error('Archive redirect has no location.');
        const target = new URL(location);
        if (
          target.protocol !== 'https:' ||
          !['release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(target.host)
        ) {
          throw new Error('Unexpected archive host.');
        }
        response = await fetch(target, init);
      }
      if (!response.body || (response.status !== 200 && response.status !== 206)) {
        await response.body?.cancel();
        throw new Error(`Archive part unavailable (${response.status}).`);
      }
      let read = 0;
      const reader = response.body.getReader();
      try {
        if (response.status === 206) {
          const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '');
          if (!range || Number(range[1]) !== skip || +range[2] + 1 !== +range[3])
            throw new Error('Incorrect archive range.');
          read = skip;
          skip = 0;
          cursor.sizes[i] = +range[3];
        } else {
          const size = Number(response.headers.get('Content-Length'));
          if (Number.isSafeInteger(size) && size > 0) cursor.sizes[i] = size;
        }
        if (known && cursor.sizes[i] !== known) throw new Error('Archive part changed size.');
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          timer.refresh();
          read += value.length;
          // Some mirrors ignore Range. Consume the prefix without parsing it twice.
          if (skip >= value.length) {
            skip -= value.length;
            continue;
          }
          const block = skip ? value.subarray(skip) : value;
          skip = 0;
          yield block;
        }
      } finally {
        await reader.cancel();
      }
      if (!read || (cursor.sizes[i] && read !== cursor.sizes[i])) throw new Error('Truncated archive part.');
      cursor.sizes[i] = read;
    } finally {
      clearTimeout(timer);
    }
  }
  if (skip) throw new Error('Archive ended before checkpoint.');
}

function traceData(buffer: Uint8Array): unknown {
  const data =
    buffer[0] === 0x1f && buffer[1] === 0x8b ? gunzipSync(buffer, { maxOutputLength: 16 * MiB }) : buffer;
  return JSON.parse(decoder.decode(data));
}

export async function scan(
  input: AsyncIterable<Uint8Array>,
  date: string,
  cursor: Cursor,
  legs: Map<Itinerary, Matches>,
  checkpoint: () => void,
) {
  const tar = extract();
  const midnight = Date.parse(date);
  const base = cursor.offset;
  let received = base,
    saved = base;
  let failure: Error | undefined;
  tar.on('error', (error) => {
    failure = error;
  });
  tar.on('entry', (header, stream, next) => {
    const { name, size, type } = header;
    const match =
      type === 'file' &&
      !name.startsWith('/') &&
      !name.includes('..') &&
      /(?:^|\/)traces\/([a-f\d]{2})\/trace_full_([a-f\d]{6})\.json(?:\.gz)?$/i.exec(name);
    const trace = match && match[2].toLowerCase().endsWith(match[1].toLowerCase()) && match[2].toLowerCase();
    let bytes: Uint8Array | undefined;
    let length = 0;
    if (trace && size > 0 && size <= 8 * MiB) {
      stream.on('data', (chunk) => {
        if (!(chunk instanceof Uint8Array)) return;
        if (chunk.length === size) bytes = chunk;
        else {
          bytes ??= Buffer.allocUnsafe(size);
          bytes.set(chunk, length);
        }
        length += chunk.length;
      });
    }
    stream.on('end', () => {
      if (trace) {
        let doc: unknown;
        if (bytes && length === size) {
          try {
            doc = traceData(bytes);
          } catch {
            cursor.corrupt++;
          }
        } else cursor.corrupt++;
        if (doc !== undefined) {
          if (collect(doc, trace, midnight, legs)) cursor.valid++;
          else cursor.corrupt++;
        }
      }
      cursor.offset = base + stream.offset + 512 + Math.ceil(size / 512) * 512;
      if (cursor.offset - saved >= 32 * MiB) {
        try {
          checkpoint();
        } catch (error) {
          next(error instanceof Error ? error : new Error('Checkpoint failed.'));
          return;
        }
        saved = cursor.offset;
      }
      next();
    });
    stream.resume();
  });
  const wait = (event: 'drain' | 'finish') => {
    if (failure) throw failure;
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    tar.once('error', reject);
    tar.once(event, () => {
      tar.off('error', reject);
      resolve();
    });
    return promise;
  };
  try {
    for await (const block of input) {
      if (failure) throw failure;
      received += block.length;
      if (!tar.write(block)) await wait('drain');
    }
    if (failure) throw failure;
    const finished = wait('finish');
    tar.end(null);
    await finished;
    if (received < cursor.offset + 1024 || !cursor.valid)
      throw new Error('Incomplete or unrecognized trace archive.');
  } finally {
    tar.destroy();
  }
}
