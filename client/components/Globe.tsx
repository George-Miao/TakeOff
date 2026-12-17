import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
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
import '@/components/globe.css';

const grid = geoGraticule().stepMinor([15, 15])();
const fineGrid = geoGraticule().stepMinor([5, 5])();
const minZoom = 0.72;
const maxZoom = 44;
const degrees = 180 / Math.PI;
const tau = 2 * Math.PI;
const routeColor = '#e0e0e080';

type Coord = [longitude: number, latitude: number];
type View = { center: Coord; zoom: number };
type Camera = View & { adjusted: boolean };
type Pin = { code: string; at: Coord; count: number };
type Lines = { type: 'MultiLineString'; coordinates: Coord[][] };
type Scene = {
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

function prepare(routes: Route[]): Scene {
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
    if (route.paths)
      for (const path of route.paths) {
        if (!path.length) continue;
        if (path.length === 1) samples.push(lonLat(path[0]));
        else {
          // Independent line strings deliberately leave holes where coverage was lost.
          tracks.coordinates.push(path.map(lonLat));
          recorded = true;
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

function drawFlights(
  ctx: CanvasRenderingContext2D,
  projection: GeoProjection,
  path: GeoPath,
  scene: Scene,
  width: number,
  height: number,
  insetTop: number,
  detailScale: number,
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
    // Stroke once so overlapping routes keep the same opacity.
    ctx.beginPath();
    path(scene.direct);
    if (scene.tracksAt) path(scene.tracksAt(detailScale));
    ctx.strokeStyle = routeColor;
    ctx.lineWidth = dense ? 3 : 5;
    ctx.stroke();
  }
  for (const point of scene.samples) {
    const p = visible(point);
    if (!p) continue;
    ctx.fillStyle = routeColor;
    disc(ctx, ...p, 3);
  }

  const dots: { x: number; y: number; code: string }[] = [];
  const occupied: [number, number, number, number][] = [];
  for (const pin of scene.pins) {
    const p = visible(pin.at);
    if (!p) continue;
    const [x, y] = p;
    const size = dense ? 2.4 : 4.2;
    ctx.fillStyle = '#ffffff35';
    disc(ctx, x, y, size * 2.35);
    ctx.fillStyle = '#101923';
    disc(ctx, x, y, size + 1.6);
    ctx.fillStyle = '#fff';
    disc(ctx, x, y, size);
    dots.push({ x, y, code: pin.code });
    occupied.push([x - 6, y - 6, x + 6, y + 6]);
  }
  for (const at of scene.planes) {
    const p = visible(at);
    if (!p) continue;
    const [x, y] = p;
    occupied.push([x - 16, y - 16, x + 16, y + 16]);
    ctx.fillStyle = '#ffb07966';
    disc(ctx, x, y, 19);
    ctx.fillStyle = '#ffffff';
    disc(ctx, x, y, 14);
    ctx.fillStyle = '#994765';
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
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();
  }

  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  let labels = clamp(Math.floor((width * height) / 18000), 2, 10);
  for (const { x, y, code } of dots) {
    const w = Math.ceil(ctx.measureText(code).width) + 14;
    const outside = x < width / 2 ? x - w - 10 : x + 10;
    const inside = x < width / 2 ? x + 10 : x - w - 10;
    const choices = [
      [outside, y - 10],
      [x - w / 2, y - 31],
      [x - w / 2, y + 11],
      [inside, y - 10],
    ];
    for (const [left, top] of choices) {
      if (left < 5 || left + w > width - 5 || top < insetTop + 5 || top + 20 > height - 5) continue;
      if (left + w > width - 56 && (top < 56 || top + 20 > height - 56)) continue;
      if (occupied.some(([l, t, r, b]) => left < r && left + w > l && top < b && top + 20 > t)) continue;
      occupied.push([left - 3, top - 3, left + w + 3, top + 23]);
      ctx.beginPath();
      ctx.roundRect(left, top, w, 20, 6);
      ctx.fillStyle = '#101923f2';
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(code, left + w / 2, top + 10);
      labels--;
      break;
    }
    if (!labels) break;
  }
}

interface Controls {
  update(scene: Scene): void;
  reset(): void;
  dispose(): void;
}

function mount(canvas: HTMLCanvasElement, view: Camera, wheelZoom: boolean): Controls {
  const ctx = canvas.getContext('2d')!;
  const projection = geoOrthographic().clipAngle(90).precision(0.35);
  const path = geoPath(projection, ctx);
  const pointers = new Map<number, Coord>();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const insetTop = parseFloat(getComputedStyle(canvas).getPropertyValue('--tg-inset-top')) || 0;
  let scene: Scene;
  let width = 0,
    height = 0,
    density = 0,
    base = 0;
  let frameId = 0;
  let settleTimer = 0;
  let moving = false;
  let motion: { target: number; focus?: Coord; last: number } | undefined;

  function fit() {
    const size = scene.populated ? Math.min(width - 42, height - 32) : Math.min(width, height);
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
      projection.translate([width / 2, height / 2]);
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
  function paint(time: number) {
    frameId = 0;
    if (!width || !height) return;
    if (motion) {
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
    const active = !!motion || !!settleTimer;
    if (active !== moving) {
      moving = active;
      resolution();
    }
    project();
    ctx.clearRect(0, 0, width, height);
    // One CSS pixel of geometric error in motion, one eighth once the view settles.
    const detailScale = projection.scale() * (moving ? 1 : 8);
    drawEarth(ctx, projection, path, detailScale);
    if (scene.populated) drawFlights(ctx, projection, path, scene, width, height, insetTop, detailScale);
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
    if (clientWidth === width && clientHeight === height && density === devicePixelRatio) return;
    width = clientWidth;
    height = clientHeight;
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
    view.adjusted = true;
    clearTimeout(settleTimer);
    settleTimer = window.setTimeout(settle, 150);
    schedule();
  }
  function reset() {
    motion = undefined;
    clearTimeout(settleTimer);
    settleTimer = 0;
    Object.assign(view, scene.home);
    view.adjusted = false;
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
        reset();
        break;
      default:
        return;
    }
    event.preventDefault();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  const controller = new AbortController();
  const options = { signal: controller.signal };
  canvas.addEventListener('pointerdown', down, options);
  canvas.addEventListener('pointermove', move, options);
  canvas.addEventListener('pointerup', release, options);
  canvas.addEventListener('pointercancel', release, options);
  canvas.addEventListener('lostpointercapture', release, options);
  if (wheelZoom) canvas.addEventListener('wheel', wheel, { ...options, passive: false });
  canvas.addEventListener('keydown', key, options);
  window.addEventListener('resize', resize, options);
  return {
    update(next) {
      const preserve =
        view.adjusted &&
        (!scene || (scene.pins.length === next.pins.length && scene.pins.every((p, i) => p.code === next.pins[i].code)));
      scene = next;
      if (!preserve) reset();
      if (base) {
        fit();
        schedule();
      } else resize();
    },
    reset,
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
  wheelZoom,
}: {
  scene: Scene;
  camera: RefObject<Camera>;
  description: string;
  wheelZoom: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const controls = useRef<Controls | null>(null);
  useLayoutEffect(() => {
    const globe = mount(canvas.current!, camera.current, wheelZoom);
    controls.current = globe;
    return () => {
      controls.current = null;
      globe.dispose();
    };
  }, [camera, wheelZoom]);
  useLayoutEffect(() => {
    controls.current?.update(scene);
  }, [scene, wheelZoom]);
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
        aria-label={`World globe${description}. Drag or use arrow keys to rotate. Pinch${wheelZoom ? ', scroll' : ''} or use the plus and minus keys to zoom. Home resets the view.`}
      />
      <button type="button" className="tg-control tg-reset" aria-label={reset} title={reset} onClick={() => controls.current?.reset()}>
        <LocateFixed size={18} aria-hidden />
      </button>
    </>
  );
}

export function Globe({ routes, wheelZoom = true }: { routes: Route[]; wheelZoom?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const scene = useMemo(() => (routes.length ? prepare(routes) : emptyScene), [routes]);
  // Keep one camera across both surfaces, but only one canvas rendering at a time.
  const camera = useRef<Camera>({ ...scene.home, adjusted: false });
  const description = routes.length === 1
    ? `: ${routes[0].from} to ${routes[0].to}`
    : routes.length ? `: ${scene.pins.length} airports` : '';
  const surface = (
    <GlobeSurface scene={scene} camera={camera} description={description} wheelZoom={expanded || wheelZoom} />
  );
  return (
    <div className="tg-globe">
      <Dialog.Root open={expanded} onOpenChange={setExpanded}>
        {!expanded && surface}
        <Dialog.Trigger className="tg-control tg-expand" aria-label="Expand globe" title="Expand globe">
          <Maximize2 size={18} aria-hidden />
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Popup className="tg-expanded" aria-label="Expanded globe">
            <div className="tg-globe">
              {expanded && surface}
              <Dialog.Close className="tg-control tg-expand" aria-label="Collapse globe" title="Collapse globe">
                <Minimize2 size={18} aria-hidden />
              </Dialog.Close>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
