type P = { lat: number; lng: number };
const rad = Math.PI / 180;

const vec = ({ lat, lng }: P) => [
  Math.cos(lat * rad) * Math.cos(lng * rad), Math.cos(lat * rad) * Math.sin(lng * rad), Math.sin(lat * rad),
];
const unvec = ([x, y, z]: number[]): P => ({ lat: Math.atan2(z, Math.hypot(x, y)) / rad, lng: Math.atan2(y, x) / rad });
const angle = (a: number[], b: number[]) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));

export const distanceKm = (a: P, b: P) => angle(vec(a), vec(b)) * 6371.0088;

/** Arc de grand cercle. Les longitudes se suivent sans saut à ±180°. */
export function arc(a: P, b: P, steps = 96): [number, number][] {
  const va = vec(a), vb = vec(b), w = angle(va, vb);
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const k = w < 1e-9 ? [1 - t, t] : [Math.sin((1 - t) * w) / Math.sin(w), Math.sin(t * w) / Math.sin(w)];
    const p = unvec(va.map((v, j) => v * k[0] + vb[j] * k[1]));
    let lng = p.lng;
    if (i) while (lng - out[i - 1][0] > 180) lng -= 360;
    if (i) while (lng - out[i - 1][0] < -180) lng += 360;
    out.push([lng, p.lat]);
  }
  return out;
}

export function bearing(a: [number, number], b: [number, number]): number {
  const dl = (b[0] - a[0]) * rad, p1 = a[1] * rad, p2 = b[1] * rad;
  return Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / rad;
}

/** Zoom qui donne au globe un rayon de `px` pixels, vu depuis cette latitude. */
export const zoomForRadius = (px: number, lat: number) =>
  Math.log2((2 * Math.PI * px * Math.cos(lat * rad)) / 512);

/** Cadre un ensemble de villes sur le globe. */
export function frame(points: P[], w: number, h: number) {
  const vs = points.map(vec);
  const sum = vs.reduce((s, v) => s.map((x, i) => x + v[i]), [0, 0, 0]);
  const c = unvec(Math.hypot(...sum) < 0.05 ? vs[0] : sum);
  c.lat = Math.max(-55, Math.min(55, c.lat));
  const spread = Math.max(0.05, ...vs.map((v) => angle(v, vec(c))));
  const half = Math.min(w, h) / 2;
  const radius = Math.max(half * 0.92, (half * 0.62) / Math.sin(Math.min(spread, Math.PI / 2)));
  return { center: [c.lng, c.lat] as [number, number], zoom: Math.min(5.2, zoomForRadius(radius, c.lat)) };
}
