const radians = Math.PI / 180;

// Orthographic projection cannot increase distances between unit vectors. Rank
// vertices once in 3D so rotating or crossing the date line never changes detail.
export function globeLine(line: number[][], ring = false) {
  const points = new Float32Array(line.length * 3);
  const error = new Float32Array(line.length);
  let i = 0;
  for (const [lon, lat] of line) {
    const radius = Math.cos(lat * radians);
    points[i++] = radius * Math.cos(lon * radians);
    points[i++] = radius * Math.sin(lon * radians);
    points[i++] = Math.sin(lat * radians);
  }

  // Douglas-Peucker split errors, capped by their ancestors so that a single
  // threshold selects a whole level of detail. Keep the outline of every island.
  function split(start: number, end: number, limit: number, depth: number) {
    if (end <= start + 1) return;
    const a = start * 3, b = end * 3;
    const dx = points[b] - points[a];
    const dy = points[b + 1] - points[a + 1];
    const dz = points[b + 2] - points[a + 2];
    const length2 = dx * dx + dy * dy + dz * dz;
    let farthest = start, distance2 = 0;
    for (let j = start + 1; j < end; j++) {
      const x = points[3 * j] - points[a];
      const y = points[3 * j + 1] - points[a + 1];
      const z = points[3 * j + 2] - points[a + 2];
      const t = length2 ? Math.max(0, Math.min(1, (x * dx + y * dy + z * dz) / length2)) : 0;
      const d = (x - t * dx) ** 2 + (y - t * dy) ** 2 + (z - t * dz) ** 2;
      if (d > distance2) {
        distance2 = d;
        farthest = j;
      }
    }
    if (farthest === start) return;
    const bound = Math.min(limit, distance2);
    error[farthest] = ring && depth < 2 ? Infinity : bound;
    split(start, farthest, bound, depth + 1);
    split(farthest, end, bound, depth + 1);
  }
  error[0] = error[line.length - 1] = Infinity;
  split(0, line.length - 1, Infinity, 0);
  return { points, error };
}
