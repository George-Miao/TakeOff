import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Dialog } from '@base-ui/react/dialog';
import {
  geoCentroid,
  geoDistance,
  geoGraticule,
  geoInterpolate,
  geoOrthographic,
  geoPath,
  type GeoPath,
  type GeoProjection,
} from 'd3-geo';
import { LocateFixed, Maximize2, Minimize2, Plane } from 'lucide-react';
import { airport } from '@shared/airports';
import type { Point, Route } from '@shared/model';
import { traceCoast } from '@/utils/coastline';
import { globeLine } from '@/utils/globe-line';
import { durationMs } from '@/styles/motion';
import '@/components/globe.css';

const grid = geoGraticule().stepMinor([15, 15])();
const fineGrid = geoGraticule().stepMinor([5, 5])();
const minZoom = 0.72;
const maxZoom = 44;
const degrees = 180 / Math.PI;
const tau = 2 * Math.PI;

type FlightPalette = {
  route: string;
  pin: string;
  marker: string;
  ring: string;
  halo: string;
  aircraft: string;
};

function flightPalette(style: CSSStyleDeclaration): FlightPalette {
  return {
    route: style.getPropertyValue('--color-flight-route'),
    pin: style.getPropertyValue('--color-flight-pin'),
    marker: style.getPropertyValue('--color-text-inverse'),
    ring: style.getPropertyValue('--color-border-inverse'),
    halo: style.getPropertyValue('--color-flight-halo'),
    aircraft: style.getPropertyValue('--color-flight-aircraft'),
  };
}

type Coord = [longitude: number, latitude: number];
type View = { center: Coord; zoom: number };
type Camera = View & { adjusted: boolean; turn?: Turn; scene?: Scene };
type Turn = {
  start: number;
  center: Coord;
  longitudeDelta: number;
  zoom: number;
  fade?: RouteFade;
};
type Viewport = { width: number; height: number; insetTop: number };
type Pin = { code: string; at: Coord; count: number };
type Lines = { type: 'MultiLineString'; coordinates: Coord[][] };
type Scene = {
  viewKey?: string;
  pins: Pin[];
  direct: Lines;
  tracks: Lines;
  tracksAt?: (detailScale: number) => Lines;
  samples: Coord[];
  planes: Coord[];
  populated: boolean;
  home: View;
};

const lonLat = ([lat, lon]: Point): Coord => [lon, lat];
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// Grow a spherical cap, not a longitude box. All points already covered stay inside
// when the cap moves halfway towards an outlier, including across the date line.
function frame(pins: Pin[], planes: Coord[], samples: Coord[], tracks: Lines): View {
  const anchors = pins.map((pin) => pin.at).concat(planes, samples);
  for (const line of tracks.coordinates) anchors.push(line[0], line[line.length - 1]);
  if (!anchors.length) return { center: [21, 26], zoom: 1 };
  let center = anchors[0];
  let angle = 0;
  function include(point: Coord) {
    const distance = geoDistance(center, point);
    if (distance <= angle) return;
    const shift = (distance - angle) / 2;
    center = geoInterpolate(center, point)(shift / distance);
    angle += shift;
  }
  for (const point of anchors) include(point);
  for (const line of tracks.coordinates) for (const point of line) include(point);
  if (angle > Math.PI / 2) {
    // A whole logbook can span both hemispheres. Start near its airports, not over an empty ocean.
    const centroid = geoCentroid({ type: 'MultiPoint', coordinates: anchors });
    return { center: Number.isFinite(centroid[0]) ? centroid : anchors[0], zoom: 1 };
  }
  if (angle < 1e-6) return { center, zoom: 2 };
  if (pins.length === 2) {
    // Look slightly across the great circle, rather than exactly edge-on.
    const tilt = Math.min(angle * 0.28, Math.max(0, Math.PI / 2 - angle - 0.01), 0.24) * degrees;
    center = [center[0], center[1] + (center[1] < 0 ? tilt : -tilt)];
  }
  return { center, zoom: clamp(0.74 / Math.sin(angle), 1, 18) };
}

// Reuse the same track geometry throughout a drag and across nearby zoom levels.
// Each recording segment retains its own endpoints, including gaps in coverage.
function trackLevels(tracks: Lines) {
  if (!tracks.coordinates.length) return;
  const errors = tracks.coordinates.map((line) => globeLine(line).error);
  const result: Lines = { type: 'MultiLineString', coordinates: [] };
  let scale = 0;
  return (detailScale: number) => {
    if (detailScale > scale || detailScale <= scale / 2) {
      scale = 2 ** Math.ceil(Math.log2(detailScale));
      const threshold = 1 / (scale * scale);
      result.coordinates = tracks.coordinates.map((line, index) =>
        line.filter((_, i) => errors[index][i] >= threshold),
      );
    }
    return result;
  };
}

function prepare(routes: Route[], viewKey?: string): Scene {
  const pins = new Map<string, Pin>();
  const connections = new Set<string>();
  const direct: Lines = { type: 'MultiLineString', coordinates: [] };
  const tracks: Lines = { type: 'MultiLineString', coordinates: [] };
  const samples: Coord[] = [];
  const planes: Coord[] = [];
  function pin(code: string) {
    const a = airport(code);
    if (!a) return;
    let entry = pins.get(a.code);
    if (!entry) {
      entry = { code: a.code, at: [a.lon, a.lat], count: 0 };
      pins.set(a.code, entry);
    }
    entry.count++;
    return entry;
  }
  for (const route of routes) {
    const from = pin(route.from);
    const to = pin(route.to);
    if (route.position) planes.push(lonLat(route.position));
    let recorded = false;
    let previous: Coord | undefined;
    if (route.paths) {
      for (const path of route.paths) {
        if (!path.length) continue;
        const line = path.map(lonLat);
        // Bridge gaps in the same stroke, without adding fixes to the recording.
        // The two sides of a date-line split already meet on the sphere.
        if (previous && geoDistance(previous, line[0]) > 1e-6) {
          direct.coordinates.push([previous, line[0]]);
          recorded = true;
        }
        previous = line[line.length - 1];
        if (line.length === 1) samples.push(line[0]);
        else {
          tracks.coordinates.push(line);
          recorded = true;
        }
      }
    }
    if (recorded || !from || !to || from === to) continue;
    const key = from.code < to.code ? `${from.code}:${to.code}` : `${to.code}:${from.code}`;
    if (connections.has(key)) continue;
    connections.add(key);
    direct.coordinates.push([from.at, to.at]);
  }
  const ordered = [...pins.values()].sort((a, b) => b.count - a.count);
  const populated = !!(pins.size || planes.length || tracks.coordinates.length || samples.length);
  return {
    viewKey,
    pins: ordered,
    direct,
    tracks,
    tracksAt: trackLevels(tracks),
    samples,
    planes,
    populated,
    home: frame(ordered, planes, samples, tracks),
  };
}

const emptyScene = prepare([]);

type RouteFade = {
  routes: Scene;
  initialOpacity: number;
  opacity: number;
  progress: number;
  shared: ReturnType<typeof sharedGeometry>;
  initial: Map<Coord[] | string, number>;
  groups: Set<number>;
};

function routeOpacity(fade: RouteFade, item: Coord[] | string) {
  const shared = typeof item === 'string' ? fade.shared.codes.has(item) : fade.shared.lines.has(item);
  if (fade.progress >= 1) return shared ? 1 : fade.opacity;
  const start = fade.initial.get(item) ?? 1;
  return start + ((shared ? 1 : 0) - start) * fade.progress;
}

function startFade(routes: Scene, target: Scene, previous?: RouteFade): RouteFade {
  const initial = new Map<Coord[] | string, number>();
  const groups = new Set([1]);
  // Snapshot the actual visible alpha, including a partially reversed turn.
  if (previous) {
    for (const group of [routes.direct, routes.tracks]) {
      for (const line of group.coordinates) {
        const alpha = routeOpacity(previous, line);
        initial.set(line, alpha);
        groups.add(alpha);
      }
    }
    for (const pin of routes.pins) initial.set(pin.code, routeOpacity(previous, pin.code));
  }
  const opacity = previous?.opacity ?? 1;
  return { routes, initialOpacity: opacity, opacity, progress: 0, shared: sharedGeometry(routes, target), initial, groups };
}

// Compare unsimplified paths once per turn. A return flight can trace the same arc.
function sharedGeometry(before: Scene, after: Scene) {
  const lines = new Set<Coord[]>();
  const index = new Map<string, Coord[][]>();
  function key(line: Coord[]) {
    const a = String(line[0]), b = String(line[line.length - 1]);
    return a < b ? `${a}:${b}:${line.length}` : `${b}:${a}:${line.length}`;
  }
  for (const group of [before.direct, before.tracks]) {
    for (const line of group.coordinates) {
      const id = key(line);
      const bucket = index.get(id);
      if (bucket) bucket.push(line);
      else index.set(id, [line]);
    }
  }
  for (const group of [after.direct, after.tracks]) {
    for (const line of group.coordinates) {
      const candidates = index.get(key(line));
      if (!candidates) continue;
      for (const candidate of candidates) {
        const matches = (reverse: boolean) => line.every(([x, y], i) => {
          const point = candidate[reverse ? line.length - 1 - i : i];
          return x === point[0] && y === point[1];
        });
        if (matches(false) || matches(true)) {
          lines.add(candidate);
          lines.add(line);
        }
      }
    }
  }
  const codes = new Set(before.pins.map(pin => pin.code));
  return { lines, codes: new Set(after.pins.map(pin => pin.code).filter(code => codes.has(code))) };
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, tau);
  ctx.fill();
}

function drawEarth(ctx: CanvasRenderingContext2D, projection: GeoProjection, path: GeoPath, detailScale: number) {
  const threshold = 1 / (detailScale * detailScale);
  const [x, y] = projection.translate();
  const r = projection.scale();
  const sea = ctx.createRadialGradient(x + 0.53 * r, y - 0.25 * r, 0, x, y, r * 1.1);
  sea.addColorStop(0, '#1b9adb');
  sea.addColorStop(0.65, '#0a64ae');
  sea.addColorStop(1, '#063a76');
  ctx.fillStyle = sea;
  disc(ctx, x, y, r);
  ctx.save();
  ctx.clip();

  traceCoast(ctx, projection, 'land', threshold);
  const land = ctx.createLinearGradient(x + r * 0.45, y - r, x - r * 0.45, y + r);
  land.addColorStop(0, '#b5dca4');
  land.addColorStop(0.5, '#6dc39c');
  land.addColorStop(1, '#36998d');
  ctx.fillStyle = land;
  ctx.fill();
  ctx.strokeStyle = '#ccfff6a6';
  ctx.lineWidth = 0.72;
  ctx.stroke();
  traceCoast(ctx, projection, 'borders', threshold);
  ctx.lineWidth = 0.62;
  ctx.strokeStyle = '#14596899';
  ctx.stroke();
  const detail = clamp((r - 550) / 200, 0, 1);
  ctx.strokeStyle = '#ffffff29';
  ctx.lineWidth = 0.55;
  if (detail < 1) {
    ctx.beginPath();
    path(grid);
    ctx.globalAlpha = 1 - detail;
    ctx.stroke();
  }
  if (detail > 0) {
    ctx.beginPath();
    path(fineGrid);
    ctx.globalAlpha = detail;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const light = ctx.createRadialGradient(x + r * 0.72, y - r * 0.24, 0, x + r * 0.72, y - r * 0.24, 1.9 * r);
  light.addColorStop(0, '#dbfcff2e');
  light.addColorStop(0.36, '#dbfcff00');
  light.addColorStop(0.65, '#052f593d');
  light.addColorStop(1, '#041633c9');
  ctx.fillStyle = light;
  disc(ctx, x, y, r);
  const rim = ctx.createRadialGradient(x, y, 0.81 * r, x, y, r);
  rim.addColorStop(0, '#c3e2f800');
  rim.addColorStop(0.78, '#c3e2f814');
  rim.addColorStop(1, '#c3e2f86b');
  ctx.fillStyle = rim;
  disc(ctx, x, y, r);
  ctx.restore();
  ctx.strokeStyle = '#d7e7f8a3';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function airportLabels(layer: HTMLDivElement, style: CSSStyleDeclaration) {
  const duration = durationMs(style, '--duration-feedback');
  const easing = style.getPropertyValue('--ease-repeat');
  const tags = new Map<string, { node: HTMLSpanElement; at: Coord; fade: Animation; placed: boolean }>();
  // One real glyph tracks font loading, variable width and spacing without layout reads during rotation.
  const glyph = document.createElement('abbr');
  glyph.className = 'tg-glyph';
  layer.replaceChildren(glyph);

  function remove(code: string) {
    const { node, fade } = tags.get(code)!;
    fade.onfinish = null;
    fade.cancel();
    node.remove();
    tags.delete(code);
  }

  function place(pin: Pin, x: number, y: number, dx: number, dy: number, opacity: number) {
    let tag = tags.get(pin.code);
    if (!tag) {
      const node = document.createElement('span');
      const code = document.createElement('abbr');
      code.textContent = pin.code;
      node.append(code);
      layer.append(node);
      const fade = node.animate(
        [{ opacity: 0, scale: 0.9 }, { opacity: 'var(--route-opacity, 1)', scale: 1 }],
        { duration, easing, fill: 'both' },
      );
      fade.onfinish = () => {
        if (fade.playbackRate < 0) remove(pin.code);
      };
      tag = { node, at: pin.at, fade, placed: false };
      tags.set(pin.code, tag);
    }
    // Follow the pin immediately. Only the offset chosen by collision detection eases.
    tag.node.style.setProperty('--route-opacity', String(opacity));
    tag.node.style.translate = `${x}px ${y}px`;
    tag.node.style.transform = `translate(${dx}px, ${dy}px)`;
    tag.placed = true;
  }

  function finish(projection: GeoProjection, instant: boolean) {
    for (const [code, tag] of tags) {
      const { placed, fade } = tag;
      if (!placed && (instant || fade.currentTime === 0)) {
        remove(code);
        continue;
      }
      // Set the direction synchronously: reverse() queues a change until the next animation tick.
      const rate = placed ? 1 : -1;
      if (fade.playbackRate !== rate) {
        fade.playbackRate = rate;
        fade.play();
      }
      if (instant && fade.playState !== 'finished') fade.finish();
      if (!placed) {
        const point = projection(tag.at);
        if (point) tag.node.style.translate = `${point[0]}px ${point[1]}px`;
      }
      tag.placed = false;
    }
  }

  return { place, finish, glyph, advance: 0 };
}

function drawFlights(
  ctx: CanvasRenderingContext2D,
  projection: GeoProjection,
  path: GeoPath,
  scene: Scene,
  labels: ReturnType<typeof airportLabels>,
  palette: FlightPalette,
  width: number,
  height: number,
  viewport: Viewport,
  detailScale: number,
  fade: Turn['fade'],
) {
  const [lon, lat] = projection.rotate();
  const center: Coord = [-lon, -lat];
  const dense = scene.pins.length > 40;
  function visible(at: Coord) {
    if (geoDistance(center, at) > Math.PI / 2) return;
    const p = projection(at);
    if (p && p[0] >= 0 && p[0] <= width && p[1] >= 0 && p[1] <= height) return p;
  }
  if (scene.direct.coordinates.length || scene.tracksAt) {
    ctx.strokeStyle = palette.route;
    ctx.lineWidth = dense ? 3 : 5;
    const tracks = scene.tracksAt?.(detailScale);
    if (fade && (fade.shared.lines.size || fade.initial.size && fade.progress < 1)) {
      // Simplification preserves line order, but replaces the coordinate arrays.
      const trace = (original: Lines, drawn: Lines, shared: boolean, start: number) => {
        original.coordinates.forEach((line, i) => {
          if (fade.shared.lines.has(line) === shared && (fade.initial.get(line) ?? 1) === start) {
            ctx.globalAlpha = routeOpacity(fade, line);
            path({ type: 'LineString', coordinates: drawn.coordinates[i] });
          }
        });
      };
      for (const start of fade.groups) {
        for (const shared of [true, false]) {
          ctx.beginPath();
          trace(scene.direct, scene.direct, shared, start);
          if (tracks) trace(scene.tracks, tracks, shared, start);
          ctx.stroke();
        }
      }
    } else {
      ctx.globalAlpha = fade?.opacity ?? 1;
      ctx.beginPath();
      path(scene.direct);
      if (tracks) path(tracks);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = fade?.opacity ?? 1;
  for (const point of scene.samples) {
    const p = visible(point);
    if (!p) continue;
    ctx.fillStyle = palette.route;
    disc(ctx, ...p, 3);
  }

  const dots: { x: number; y: number; pin: Pin }[] = [];
  const occupied: [number, number, number, number][] = [];
  for (const pin of scene.pins) {
    const p = visible(pin.at);
    if (!p) continue;
    const [x, y] = p;
    if (fade) ctx.globalAlpha = routeOpacity(fade, pin.code);
    const size = dense ? 2.4 : 4.2;
    ctx.fillStyle = palette.ring;
    disc(ctx, x, y, size * 2.35);
    ctx.fillStyle = palette.pin;
    disc(ctx, x, y, size + 1.6);
    ctx.fillStyle = palette.marker;
    disc(ctx, x, y, size);
    dots.push({ x, y, pin });
    occupied.push([x - 6, y - 6, x + 6, y + 6]);
  }
  ctx.globalAlpha = fade?.opacity ?? 1;
  for (const at of scene.planes) {
    const p = visible(at);
    if (!p) continue;
    const [x, y] = p;
    occupied.push([x - 16, y - 16, x + 16, y + 16]);
    ctx.fillStyle = palette.halo;
    disc(ctx, x, y, 19);
    ctx.fillStyle = palette.marker;
    disc(ctx, x, y, 14);
    ctx.fillStyle = palette.aircraft;
    disc(ctx, x, y, 12);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.quadraticCurveTo(1.7, -9, 1.7, -2.5);
    ctx.lineTo(8, 1.4);
    ctx.lineTo(8, 3.4);
    ctx.lineTo(1.5, 1.6);
    ctx.lineTo(1, 5.4);
    ctx.lineTo(3.5, 7.6);
    ctx.lineTo(3.5, 8.6);
    ctx.lineTo(0, 7.8);
    ctx.lineTo(-3.5, 8.6);
    ctx.lineTo(-3.5, 7.6);
    ctx.lineTo(-1, 5.4);
    ctx.lineTo(-1.5, 1.6);
    ctx.lineTo(-8, 3.4);
    ctx.lineTo(-8, 1.4);
    ctx.lineTo(-1.7, -2.5);
    ctx.quadraticCurveTo(-1.7, -9, 0, -9);
    ctx.fillStyle = palette.marker;
    ctx.fill();
    ctx.restore();
  }

  if (!labels.advance) return;
  const insetLeft = width - viewport.width;
  const middle = insetLeft + viewport.width / 2;
  let remaining = clamp(Math.floor((viewport.width * viewport.height) / 18000), 2, 10);
  for (const { x, y, pin } of dots) {
    if (x < insetLeft || y > viewport.height) continue;
    const w = Math.ceil(labels.advance * pin.code.length) + 14;
    const choices = [
      [x < middle ? -w - 10 : 10, -10],
      [-w / 2, -31],
      [-w / 2, 11],
      [x < middle ? 10 : -w - 10, -10],
    ];
    for (const [dx, dy] of choices) {
      const left = x + dx, top = y + dy;
      if (left < insetLeft + 5 || left + w > width - 5) continue;
      if (top < viewport.insetTop + 5 || top + 20 > viewport.height - 5) continue;
      if (left + w > width - 56 && (top < 56 || top + 20 > viewport.height - 56)) continue;
      if (occupied.some(([l, t, r, b]) => left < r && left + w > l && top < b && top + 20 > t)) continue;
      occupied.push([left - 3, top - 3, left + w + 3, top + 23]);
      labels.place(pin, x, y, dx, dy, fade ? routeOpacity(fade, pin.code) : 1);
      remaining--;
      break;
    }
    if (!remaining) break;
  }
}

interface Controls {
  update(scene: Scene): void;
  reset(): void;
  dispose(): void;
}

function mount(canvas: HTMLCanvasElement, labelLayer: HTMLDivElement, view: Camera): Controls {
  const ctx = canvas.getContext('2d')!;
  const style = getComputedStyle(canvas);
  const palette = flightPalette(style);
  const labels = airportLabels(labelLayer, style);
  const projection = geoOrthographic().clipAngle(90).precision(0.35);
  const path = geoPath(projection, ctx);
  const pointers = new Map<number, Coord>();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  // Paint behind the panel or totals, but fit routes and labels in the unobstructed frame.
  const frame = canvas.parentElement!;
  const viewport: Viewport = {
    width: 0,
    height: 0,
    insetTop: parseFloat(style.getPropertyValue('--tg-inset-top')) || 0,
  };
  let scene: Scene;
  let fadingRoutes: Scene | undefined;
  let width = 0,
    height = 0,
    density = 0,
    base = 0;
  let frameId = 0;
  let settleTimer = 0;
  let moving = false;
  let motion: { target: number; focus?: Coord; last: number } | undefined;

  function fit() {
    const { width: w, height: h, insetTop } = viewport;
    const size = scene.populated ? Math.min(w - 42, h - 32) : Math.min(w, h);
    base = Math.max(1, size * 0.447);
    if (insetTop && scene.populated) {
      // Fill the backdrop unless doing so would cut off the route or put it under the title.
      const { home, pins, direct, tracks, planes, samples } = scene;
      const cover = Math.hypot(width, height) / 2;
      const radius = Math.max(base * home.zoom, cover);
      projection
        .clipExtent(null)
        .translate([0, 0])
        .rotate([-home.center[0], -home.center[1]])
        .scale(radius);
      const [[left, top], [right, bottom]] = path.bounds({
        type: 'GeometryCollection',
        geometries: [
          direct,
          tracks,
          { type: 'MultiPoint', coordinates: pins.map((p) => p.at).concat(planes, samples) },
        ],
      });
      const pad = 22;
      const scale = Math.min(1, (width - 2 * pad) / (right - left), (height - insetTop - 2 * pad) / (bottom - top));
      base = (radius * scale) / home.zoom;
      // Center the route below the overlay using only the globe's spare coverage.
      const slack = Math.max(0, radius * scale - cover);
      const shift = clamp((insetTop - (top + bottom) * scale) / 2, -slack, slack);
      projection.translate([
        clamp(width / 2, pad - left * scale, width - pad - right * scale),
        clamp(height / 2 + shift, insetTop + pad - top * scale, height - pad - bottom * scale),
      ]);
    } else {
      projection.translate([width - w / 2, h / 2]);
    }
    projection.clipExtent([
      [-6, -6],
      [width + 6, height + 6],
    ]);
  }
  function project() {
    const [lon, lat] = view.center;
    projection.rotate([-lon, -lat]).scale(base * view.zoom);
  }
  function snapHome() {
    view.turn = undefined;
    motion = undefined;
    clearTimeout(settleTimer);
    settleTimer = 0;
    Object.assign(view, scene.home);
    view.adjusted = false;
    schedule();
  }
  function startTurn(previous?: Scene) {
    if (!previous && !view.adjusted) return;
    if (reducedMotion.matches) return snapHome();

    motion = undefined;
    view.adjusted = false;
    const delta = scene.home.center[0] - view.center[0];
    const fade = view.turn?.fade;
    const routes = fade?.routes ?? previous;
    view.turn = {
      start: performance.now(),
      center: view.center,
      // Take the short way across the date line, even after manual spins.
      longitudeDelta: delta - 360 * Math.round(delta / 360),
      zoom: view.zoom,
      fade: routes && startFade(routes, scene, fade),
    };
    schedule();
  }
  function advanceTurn(turn: Turn, time: number) {
    const t = clamp((time - turn.start) / 720, 0, 1);
    if (t === 1 || reducedMotion.matches) {
      Object.assign(view, scene.home);
      view.turn = undefined;
      return;
    }
    const eased = t * t * (3 - 2 * t);
    const [lon, lat] = turn.center;
    view.center = [lon + turn.longitudeDelta * eased, lat + (scene.home.center[1] - lat) * eased];
    view.zoom = turn.zoom * (scene.home.zoom / turn.zoom) ** eased;

    // Only a change of routes needs a fade. Keep the same labels visible while homing.
    if (turn.fade) {
      turn.fade.progress = Math.min(1, 2 * eased);
      if (eased < 0.5) {
        turn.fade.opacity = turn.fade.initialOpacity * (1 - 2 * eased);
      } else {
        turn.fade.routes = scene;
        turn.fade.opacity = 2 * eased - 1;
      }
    }
    schedule();
  }
  function paint(time: number) {
    frameId = 0;
    if (!width || !height) return;
    if (view.turn) {
      advanceTurn(view.turn, time);
    } else if (motion) {
      // Ease in log space so a given wheel step feels the same at every scale.
      const { target, focus, last } = motion;
      const remaining = Math.log(view.zoom / target) * Math.exp(-Math.max(0, time - last) / 55);
      if (reducedMotion.matches || Math.abs(remaining) < 0.0005) {
        scaleTo(target, focus);
        motion = undefined;
      } else {
        scaleTo(target * Math.exp(remaining), focus);
        motion.last = time;
        schedule();
      }
    }
    const active = !!view.turn || !!motion || !!settleTimer;
    if (active !== moving) {
      moving = active;
      resolution();
    }
    project();
    ctx.clearRect(0, 0, width, height);
    // One CSS pixel of geometric error in motion, one eighth once the view settles.
    const detailScale = projection.scale() * (moving ? 1 : 8);
    drawEarth(ctx, projection, path, detailScale);
    const fade = view.turn?.fade;
    const overlay = fade?.routes ?? scene;
    if (overlay.populated) {
      drawFlights(ctx, projection, path, overlay, labels, palette, width, height, viewport, detailScale, fade);
      if (fade) ctx.globalAlpha = 1;
    }
    // A drag can interrupt the fade before its midpoint. Retire the last painted tags either way.
    const swapped = fadingRoutes !== undefined && fadingRoutes !== overlay;
    fadingRoutes = fade?.routes;
    labels.finish(projection, reducedMotion.matches || swapped);
  }
  function schedule() {
    if (!frameId) frameId = requestAnimationFrame(paint);
  }
  function resolution() {
    // Bound fill cost on large, high-density windows. Labels and hit targets
    // stay in CSS pixels; the settled frame uses the full resolution again.
    const budget = moving ? 1_250_000 : 4_000_000;
    const ratio = Math.min(density, 2.5, Math.sqrt(budget / (width * height)));
    const pixelWidth = Math.round(width * ratio),
      pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    ctx.lineCap = ctx.lineJoin = 'round';
  }
  function resize() {
    const { clientWidth, clientHeight } = canvas;
    const { clientWidth: w, clientHeight: h } = frame;
    if (
      clientWidth === width && clientHeight === height &&
      w === viewport.width && h === viewport.height && density === devicePixelRatio
    ) return;
    width = clientWidth;
    height = clientHeight;
    viewport.width = w;
    viewport.height = h;
    density = devicePixelRatio;
    if (!width || !height) return;
    resolution();
    fit();
    project();
    schedule();
  }
  function settle() {
    settleTimer = 0;
    schedule();
  }
  function interact() {
    view.turn = undefined;
    view.adjusted = true;
    clearTimeout(settleTimer);
    settleTimer = window.setTimeout(settle, 150);
    schedule();
  }
  function rotate(dx: number, dy: number) {
    const step = degrees / (base * view.zoom);
    const [lon, lat] = view.center;
    view.center = [lon - (dx * step) / Math.max(0.22, Math.cos(lat / degrees)), clamp(lat + dy * step, -90, 90)];
    interact();
  }
  function scaleTo(next: number, focus?: Coord) {
    if (view.zoom === next) return;
    if (focus) {
      project();
      const [x, y] = projection.translate();
      if (Math.hypot(focus[0] - x, focus[1] - y) < base * Math.min(view.zoom, next)) {
        const before = projection.invert!(focus)!;
        const after = projection.scale(base * next).invert!(focus)!;
        const lat = clamp(view.center[1] + before[1] - after[1], -90, 90);
        const [lon] = projection.rotate([-view.center[0], -lat]).invert!(focus)!;
        view.center = [view.center[0] + before[0] - lon, lat];
      }
    }
    view.zoom = next;
  }
  function zoom(factor: number, focus?: Coord) {
    // Retarget the pending scale rather than dropping input between frames.
    const start = motion?.target ?? view.zoom;
    const target = clamp(start * factor, minZoom, maxZoom);
    if (target === start) return;
    motion = { target, focus, last: motion?.last ?? performance.now() };
    interact();
  }
  function down(event: PointerEvent) {
    if (event.button !== 0 || pointers.size >= 2) return;
    motion = undefined;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, [event.offsetX, event.offsetY]);
  }
  function move(event: PointerEvent) {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const x = event.offsetX,
      y = event.offsetY;
    const dx = x - previous[0],
      dy = y - previous[1];
    if (pointers.size === 2) {
      const [a, b] = pointers.values();
      const other = a === previous ? b : a;
      const distance = Math.hypot(other[0] - previous[0], other[1] - previous[1]);
      if (distance > 0) {
        // Pinches follow the fingers directly, without trailing motion after release.
        const factor = Math.hypot(other[0] - x, other[1] - y) / distance;
        scaleTo(clamp(view.zoom * factor, minZoom, maxZoom), [
          (previous[0] + other[0]) / 2,
          (previous[1] + other[1]) / 2,
        ]);
      }
    }
    rotate(dx / pointers.size, dy / pointers.size);
    pointers.set(event.pointerId, [x, y]);
  }
  function release(event: PointerEvent) {
    pointers.delete(event.pointerId);
  }
  function wheel(event: WheelEvent) {
    if (event.ctrlKey || event.metaKey) return;
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1);
    if ((view.zoom === minZoom && delta > 0) || (view.zoom === maxZoom && delta < 0)) return;
    event.preventDefault();
    zoom(Math.exp(-clamp(delta, -240, 240) * 0.002), [event.offsetX, event.offsetY]);
  }
  function key(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = base * 0.2;
    switch (event.key) {
      case 'ArrowRight':
        rotate(-step, 0);
        break;
      case 'ArrowLeft':
        rotate(step, 0);
        break;
      case 'ArrowUp':
        rotate(0, step);
        break;
      case 'ArrowDown':
        rotate(0, -step);
        break;
      case '+':
      case '=':
        zoom(1.4);
        break;
      case '-':
        zoom(1 / 1.4);
        break;
      case 'Home':
      case '0':
        startTurn();
        break;
      default:
        return;
    }
    event.preventDefault();
  }
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target !== labels.glyph) continue;
      labels.advance = entry.contentRect.width;
      if (scene.pins.length) schedule();
    }
    resize();
  });
  observer.observe(canvas);
  observer.observe(frame);
  observer.observe(labels.glyph);
  const controller = new AbortController();
  const options = { signal: controller.signal };
  canvas.addEventListener('pointerdown', down, options);
  canvas.addEventListener('pointermove', move, options);
  canvas.addEventListener('pointerup', release, options);
  canvas.addEventListener('pointercancel', release, options);
  canvas.addEventListener('lostpointercapture', release, options);
  canvas.addEventListener('wheel', wheel, { ...options, passive: false });
  canvas.addEventListener('keydown', key, options);
  window.addEventListener('resize', resize, options);
  return {
    update(next) {
      const previous = view.scene;
      view.scene = scene = next;
      if (previous && previous.viewKey !== next.viewKey) {
        startTurn(previous);
      } else {
        const preserve = (view.adjusted || view.turn) && (!previous || (
          previous.pins.length === next.pins.length && previous.pins.every((p, i) => p.code === next.pins[i].code)
        ));
        if (!preserve) snapHome();
      }
      if (base) {
        fit();
        schedule();
      } else resize();
    },
    reset: startTurn,
    dispose() {
      observer.disconnect();
      controller.abort();
      clearTimeout(settleTimer);
      cancelAnimationFrame(frameId);
    },
  };
}

function GlobeSurface({
  scene,
  camera,
  description,
  active,
}: {
  scene: Scene;
  camera: RefObject<Camera | null>;
  description: string;
  active: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labelLayer = useRef<HTMLDivElement>(null);
  const controls = useRef<Controls | null>(null);
  useLayoutEffect(() => {
    // Leave the last frame in place while the other surface takes over the camera.
    if (!active) return;
    camera.current ??= { ...scene.home, adjusted: false };
    const globe = mount(canvas.current!, labelLayer.current!, camera.current);
    controls.current = globe;
    return () => {
      controls.current = null;
      globe.dispose();
    };
  }, [active, camera]);
  useLayoutEffect(() => {
    controls.current?.update(scene);
  }, [active, scene]);
  const reset = description ? 'Fit routes' : 'Reset globe';
  return (
    <>
      {!description && (
        <svg className="tg-orbit" viewBox="0 0 200 200" aria-hidden="true">
          <g>
            <circle cx="100" cy="100" r="96" fill="none" stroke="currentColor" strokeWidth=".25" opacity=".3" />
            <path
              d="M4 100a96 96 0 0 1 87-95.6"
              fill="none"
              stroke="currentColor"
              strokeWidth=".55"
              strokeDasharray="1.5 2"
            />
            <circle cx="4" cy="100" r="1.3" fill="currentColor" />
            <g transform="translate(100 4) rotate(45)">
              <Plane x={-5.5} y={-5.5} size={11} strokeWidth={1} fill="white" color="white" />
            </g>
          </g>
        </svg>
      )}
      <canvas
        ref={canvas}
        role="img"
        tabIndex={0}
        aria-label={`World globe${description}. Drag or use arrow keys to rotate. Pinch, scroll or use the plus and minus keys to zoom. Home resets the view.`}
      />
      <div className="tg-labels" ref={labelLayer} aria-hidden="true" />
      <button type="button" className="tg-control tg-reset" aria-label={reset} title={reset} onClick={() => controls.current?.reset()}>
        <LocateFixed size={18} aria-hidden />
      </button>
    </>
  );
}

function fullscreenOrigin(inline: HTMLElement): CSSProperties | undefined {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const { left, top, width, height } = inline.getBoundingClientRect();
  const dx = left + (width - innerWidth) / 2;
  const dy = top + (height - innerHeight) / 2;
  // Scale uniformly and crop the excess so the globe stays round across aspect ratios.
  const x = width / innerWidth;
  const y = height / innerHeight;
  const scale = Math.max(x, y);
  return {
    transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
    clipPath: `inset(${50 * (1 - y / scale)}% ${50 * (1 - x / scale)}% round var(--radius-hero))`,
    opacity: 0,
  };
}

export const GlobeAccessory = createContext<ReactNode>(null);

const MapCamera = createContext<RefObject<Camera | null> | null>(null);
const MapBackdrop = createContext(false);

export function MapCameraProvider({ children, wide }: { children: ReactNode; wide: boolean }) {
  const camera = useRef<Camera | null>(null);
  return (
    <MapCamera value={camera}>
      <MapBackdrop value={wide}>{children}</MapBackdrop>
    </MapCamera>
  );
}

export function Globe({ routes, viewKey }: { routes: Route[]; viewKey?: string }) {
  const inline = useRef<HTMLDivElement>(null);
  const accessory = useContext(GlobeAccessory);
  const [{ expanded, origin }, setDisplay] = useState<{ expanded: boolean; origin?: CSSProperties }>({ expanded: false });
  const scene = useMemo(() => (routes.length || viewKey ? prepare(routes, viewKey) : emptyScene), [routes, viewKey]);
  const shared = useContext(MapCamera);
  const backdrop = useContext(MapBackdrop) && viewKey !== undefined;
  const local = useRef<Camera | null>(null);
  const camera = viewKey !== undefined && shared ? shared : local;
  const description = routes.length === 1
    ? `: ${routes[0].from} to ${routes[0].to}`
    : routes.length ? `: ${scene.pins.length} airports` : '';
  const surface = { scene, camera, description };
  const globe = (
    <div
      className={backdrop ? 'tg-globe tg-backdrop' : 'tg-globe'}
      role={backdrop ? 'region' : undefined}
      aria-label={backdrop ? 'Route map' : undefined}
      ref={inline}
    >
      <Dialog.Root
        open={expanded}
        onOpenChange={(open) => setDisplay({ expanded: open, origin: fullscreenOrigin(inline.current!) })}
      >
        <GlobeSurface {...surface} active={!expanded} />
        {accessory}
        <Dialog.Trigger className="tg-control tg-expand" aria-label="Expand globe" title="Expand globe">
          <Maximize2 size={18} aria-hidden />
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Popup
            className="tg-expanded"
            aria-label="Expanded globe"
            style={({ transitionStatus }) => transitionStatus === 'starting' || transitionStatus === 'ending' ? origin : undefined}
          >
            <div className="tg-globe">
              <GlobeSurface {...surface} active={expanded} />
              <Dialog.Close className="tg-control tg-expand" aria-label="Collapse globe" title="Collapse globe">
                <Minimize2 size={18} aria-hidden />
              </Dialog.Close>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
  // Escape the scrolling panel's clipping and stacking context.
  return backdrop ? createPortal(globe, document.body) : globe;
}
