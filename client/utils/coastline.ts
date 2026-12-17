import type { GeoProjection } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import detailed from 'world-atlas/countries-50m.json';
import { globeLine } from '@/utils/globe-line';

/*!
 * world-atlas: Copyright 2013-2019 Michael Bostock
 * Permission to use, copy, modify, and/or distribute this software for any purpose
 * with or without fee is hereby granted, provided that the above copyright notice
 * and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
 * REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
 * FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
 * INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
 * OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
 * TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
 * THIS SOFTWARE.
 */
type Atlas = Topology<{ land: GeometryCollection; countries: GeometryCollection }>;
const radians = Math.PI / 180;

function coastline(topology: Atlas) {
  const land: ReturnType<typeof globeLine>[] = [];
  for (const { geometry } of feature(topology, topology.objects.land).features) {
    if (geometry.type === 'MultiPolygon') {
      for (const polygon of geometry.coordinates) for (const ring of polygon) land.push(globeLine(ring, true));
    } else if (geometry.type === 'Polygon') {
      for (const ring of geometry.coordinates) land.push(globeLine(ring, true));
    }
  }
  const borders = mesh(topology, topology.objects.countries, (a, b) => a !== b).coordinates.map((line) => globeLine(line));
  return { land, borders };
}

// JSON imports widen TopoJSON's scale and translate coordinate pairs to number[].
const atlas = coastline(detailed as unknown as Atlas);

export function traceCoast(
  ctx: CanvasRenderingContext2D,
  projection: GeoProjection,
  layer: keyof typeof atlas,
  threshold: number,
) {
  const [cx, cy] = projection.translate();
  const [[left, top], [right, bottom]] = projection.clipExtent()!;
  const r = projection.scale();
  const [lon, lat] = projection.rotate();
  const sinLon = Math.sin(-lon * radians),
    cosLon = Math.cos(-lon * radians);
  const sinLat = Math.sin(-lat * radians),
    cosLat = Math.cos(-lat * radians);
  const closed = layer === 'land';
  // Each atlas ring fits in a hemisphere. Join its visible pieces along the short
  // horizon arc, never with a chord across the ocean. Borders are open lines.
  function horizon(from: number, to: number) {
    ctx.arc(cx, cy, r, from, to, Math.sin(to - from) < 0);
  }

  ctx.beginPath();
  for (const { points: line, error } of atlas[layer]) {
    let entry: number | undefined,
      exit: number | undefined;
    let px = 0,
      py = 0,
      pz = 0,
      outside = 0;
    for (let i = 0; i < line.length; i += 3) {
      if (error[i / 3] < threshold) continue;
      // Orthographic camera basis: east, south, toward the viewer.
      const along = cosLon * line[i] + sinLon * line[i + 1];
      const x = cosLon * line[i + 1] - sinLon * line[i];
      const y = sinLat * along - cosLat * line[i + 2];
      const z = cosLat * along + sinLat * line[i + 2];
      if (i && (z >= 0) !== (pz >= 0)) {
        const t = pz / (pz - z);
        const angle = Math.atan2(py + t * (y - py), px + t * (x - px));
        if (z < 0) {
          if (outside) ctx.lineTo(cx + r * px, cy + r * py);
          outside = 0;
          ctx.lineTo(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
          exit = angle;
        } else if (closed && exit !== undefined) {
          horizon(exit, angle);
          exit = undefined;
        } else {
          ctx.moveTo(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
          entry = angle;
        }
      }
      if (z >= 0) {
        const sx = cx + r * x, sy = cy + r * y;
        // A run beyond one edge can be replaced by its chord without changing
        // the winding inside the viewport. Keep both ends where it turns back.
        const side = sx < left ? 1 : sx > right ? 2 : sy < top ? 3 : sy > bottom ? 4 : 0;
        if (i === 0) ctx.moveTo(sx, sy);
        else if (!side || side !== outside) {
          if (outside) ctx.lineTo(cx + r * px, cy + r * py);
          ctx.lineTo(sx, sy);
        }
        outside = side;
      }
      px = x;
      py = y;
      pz = z;
    }
    if (closed && entry !== undefined && exit !== undefined) horizon(exit, entry);
    if (closed && (pz >= 0 || entry !== undefined)) ctx.closePath();
  }
}
