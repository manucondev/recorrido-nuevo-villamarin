import type { XZ } from './ribbon';

/**
 * Relleno de las manzanas que OpenStreetMap deja vacías (en Heliópolis solo está cartografiada una parte
 * de las casas): chalés de 9–13 m dando a la calle más cercana, sin pisar calles, edificios ni zonas
 * verdes. Es una estimación para que el barrio no parezca un solar; las casas de OSM se dibujan tal cual.
 */
export interface Segment { a: XZ; b: XZ; half: number }
export interface House { x: number; z: number; yaw: number; w: number; d: number }

const CELL = 40;

class Grid<T> {
  private m = new Map<string, T[]>();
  add(x0: number, z0: number, x1: number, z1: number, v: T) {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = `${i},${j}`;
        (this.m.get(k) ?? this.m.set(k, []).get(k)!).push(v);
      }
  }
  near(x: number, z: number): T[] {
    const out = new Set<T>();
    const i0 = Math.floor(x / CELL), j0 = Math.floor(z / CELL);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const v of this.m.get(`${i},${j}`) ?? []) out.add(v);
    return [...out];
  }
}

/** Distancia de un punto a un segmento y el punto más cercano */
export function toSegment(p: XZ, s: Segment) {
  const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dz) / l2));
  const qx = s.a[0] + dx * t, qz = s.a[1] + dz * t;
  return { dist: Math.hypot(p[0] - qx, p[1] - qz), dir: Math.atan2(dz, dx) };
}

export function insidePoly(p: XZ, poly: XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!, [xj, zj] = poly[j]!;
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function infillHouses(opts: {
  roads: Segment[];
  blocked: XZ[][];
  /** Zona del estadio, el anexo y la plaza */
  site: (x: number, z: number) => boolean;
  radius: number;
  rand: () => number;
}): House[] {
  const { roads, blocked, site, radius, rand } = opts;
  const roadGrid = new Grid<Segment>();
  for (const s of roads) roadGrid.add(Math.min(s.a[0], s.b[0]) - s.half, Math.min(s.a[1], s.b[1]) - s.half, Math.max(s.a[0], s.b[0]) + s.half, Math.max(s.a[1], s.b[1]) + s.half, s);
  const polyGrid = new Grid<XZ[]>();
  for (const p of blocked) {
    const xs = p.map(q => q[0]), zs = p.map(q => q[1]);
    polyGrid.add(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), p);
  }
  const placed = new Grid<House>();
  const houses: House[] = [];
  const STEP = 13;
  for (let x = -radius; x <= radius; x += STEP) {
    for (let z = -radius; z <= radius; z += STEP) {
      const px = x + (rand() - 0.5) * 4, pz = z + (rand() - 0.5) * 4;
      if (Math.hypot(px, pz) > radius || site(px, pz)) continue;
      // calle más cercana: la casa da a ella, a una distancia de jardín delantero
      let best = Infinity, dir = 0, clear = true;
      for (const s of roadGrid.near(px, pz)) {
        const r = toSegment([px, pz], s);
        const edge = r.dist - s.half;
        if (edge < 7.5) { clear = false; break; }
        if (edge < best) { best = edge; dir = r.dir; }
      }
      if (!clear || best > 34) continue;
      const w = 9 + rand() * 4, d = 8 + rand() * 3, rad = Math.hypot(w, d) / 2 + 1;
      // ni dentro ni junto a un edificio de OSM, jardín o pista
      const probe: XZ[] = [[px, pz], [px + rad, pz], [px - rad, pz], [px, pz + rad], [px, pz - rad]];
      if (polyGrid.near(px, pz).some(poly => probe.some(q => insidePoly(q, poly)))) continue;
      if (placed.near(px, pz).some(h => Math.hypot(h.x - px, h.z - pz) < (Math.hypot(h.w, h.d) / 2 + rad))) continue;
      const h: House = { x: px, z: pz, yaw: dir, w, d };
      houses.push(h);
      placed.add(px, pz, px, pz, h);
    }
  }
  return houses;
}
