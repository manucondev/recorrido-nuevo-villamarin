import * as THREE from 'three';
import { LOOP } from './bowl';
import { loopPoint } from '../geometry/loop';
import { STADIUM as S } from '../stadium.config';
import { MATCH_SHIRTS, peopleMesh, standingPerson } from './people';

/**
 * Día de partido en la explanada: gente que llega andando hacia las puertas del estadio y gente que pasea a
 * lo largo de la fachada. Salen con el público. Cada persona es una instancia de la figura de calle
 * (people.ts) con ropa al azar; las piernas y los brazos se mueven en el shader (paso de unos 75 cm, a
 * 1,2–1,5 m/s) y la posición se actualiza en cada fotograma. No entran en el anexo (explanada del Fondo).
 */
const N_PLAZA = 190, N_STREET = 270, N = N_PLAZA + N_STREET;
type XZ = [number, number];

interface Path { p: XZ[]; cum: number[]; len: number; closed: boolean }
const pathOf = (p: XZ[], closed = false): Path => {
  const pts = closed ? [...p, p[0]!] : p, cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  return { p: pts, cum, len: cum.at(-1)!, closed };
};
function sample(path: Path, s: number, o: { x: number; z: number; dx: number; dz: number }) {
  let lo = 1, hi = path.p.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (path.cum[mid]! < s) lo = mid + 1; else hi = mid; }
  const a = path.p[lo - 1]!, b = path.p[lo]!, L = path.cum[lo]! - path.cum[lo - 1]! || 1, t = Math.max(0, Math.min(1, (s - path.cum[lo - 1]!) / L));
  o.dx = (b[0] - a[0]) / L; o.dz = (b[1] - a[1]) / L; o.x = a[0] + (b[0] - a[0]) * t; o.z = a[1] + (b[1] - a[1]) * t;
  return o;
}
const inAnnex = (x: number, z: number) => z < -80 && x > -95 && x < 120;

/**
 * Tres clases de gente: la que cruza la explanada hacia las puertas, la que pasea a lo largo de la fachada y
 * la que va por las aceras de todo el barrio de alrededor (hasta ~350 m), por su lado de la calle y dando la
 * vuelta al final del tramo. Nadie anda por la calzada: quien la pisaría se da la vuelta.
 */
export function buildWalkers() {
  const fac = S.facade.setback.value;
  let seed = 1907;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const o = { x: 0, z: 0, dx: 0, dz: 0 };

  // calzadas, para no pisarlas (rejilla de 25 m con los tramos que la tocan)
  const grid = new Map<string, { a: XZ; b: XZ; h: number }[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 25)},${Math.floor(z / 25)}`;
  const onRoad = (x: number, z: number) => {
    for (const sgm of grid.get(key(x, z)) ?? []) {
      const dx = sgm.b[0] - sgm.a[0], dz = sgm.b[1] - sgm.a[1], L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - sgm.a[0]) * dx + (z - sgm.a[1]) * dz) / L2));
      if (Math.hypot(x - sgm.a[0] - dx * t, z - sgm.a[1] - dz * t) < sgm.h + 0.4) return true;
    }
    return false;
  };
  const blocked = (x: number, z: number) => inAnnex(x, z) || onRoad(x, z);

  // explanada: contornos a varias distancias de la fachada, recorridos por longitud (reparto uniforme)
  const ring = (off: number) => pathOf(LOOP.map(l => loopPoint(l, fac + off)), true);
  const rings = [2.5, 5, 8, 11].map(ring);
  const outer = ring(13), inner = ring(1.2);

  type W = { path: Path | null; s: number; dir: 1 | -1; off: number; speed: number; kind: 'in' | 'along' | 'street'; t: number };
  const walkers: W[] = [];
  const spawnPlaza = (first: boolean): W => {
    for (let tries = 0; tries < 40; tries++) {
      if (rnd() < 0.55) {
        // hacia la puerta: de 13 m a 1,2 m de la fachada, en línea recta
        const s = rnd() * outer.len;
        sample(outer, s, o);
        if (blocked(o.x, o.z)) continue;
        return { path: null, s, dir: 1, off: 0, speed: 1.2 + rnd() * 0.3, kind: 'in', t: first ? rnd() : 0 };
      }
      const path = rings[Math.floor(rnd() * rings.length)]!, s = rnd() * path.len;
      sample(path, s, o);
      if (blocked(o.x, o.z)) continue;
      return { path, s, dir: rnd() < 0.5 ? 1 : -1, off: 0, speed: 1.1 + rnd() * 0.35, kind: 'along', t: 0 };
    }
    return { path: null, s: 0, dir: 1, off: 0, speed: 1.3, kind: 'in', t: 0 };
  };
  for (let i = 0; i < N_PLAZA; i++) walkers.push(spawnPlaza(true));
  // las de las aceras esperan a que lleguen las calles (setStreets)
  for (let i = 0; i < N_STREET; i++) walkers.push({ path: null, s: 0, dir: 1, off: 0, speed: 1.2, kind: 'street', t: -1 });

  let streets: { path: Path; w: number }[] = [];
  let streetCum: number[] = [];
  const spawnStreet = (w: W) => {
    for (let tries = 0; tries < 40; tries++) {
      // tramo al azar, con más gente en los tramos más largos
      const r = rnd() * streetCum.at(-1)!;
      let k = streetCum.findIndex(c => c >= r);
      if (k < 0) k = streets.length - 1;
      const st = streets[k]!, side = rnd() < 0.5 ? 1 : -1;
      const off = side * (st.w / 2 + 0.8 + rnd() * 1.1), s = 4 + rnd() * (st.path.len - 8);
      sample(st.path, s, o);
      const x = o.x - o.dz * off, z = o.z + o.dx * off;
      if (blocked(x, z)) continue;
      Object.assign(w, { path: st.path, s, off, dir: rnd() < 0.5 ? 1 : -1, speed: 1.1 + rnd() * 0.4, t: 0 });
      return;
    }
  };
  const setStreets = (calles: { p: XZ[]; w: number }[]) => {
    for (const c of calles) for (let i = 1; i < c.p.length; i++) {
      const a = c.p[i - 1]!, b = c.p[i]!;
      const x0 = Math.min(a[0], b[0]) - c.w, x1 = Math.max(a[0], b[0]) + c.w, z0 = Math.min(a[1], b[1]) - c.w, z1 = Math.max(a[1], b[1]) + c.w;
      for (let gx = Math.floor(x0 / 25); gx <= Math.floor(x1 / 25); gx++) for (let gz = Math.floor(z0 / 25); gz <= Math.floor(z1 / 25); gz++) {
        const k = `${gx},${gz}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k)!.push({ a, b, h: c.w / 2 });
      }
    }
    streets = calles
      .filter(c => c.p.length >= 2 && c.p.every(([x, z]) => Math.hypot(x, z) < 360))
      .map(c => ({ path: pathOf(c.p), w: c.w }))
      .filter(st => st.path.len > 20);
    let acc = 0;
    streetCum = streets.map(st => (acc += st.path.len));
    // reubicar a quien ya estaba en la explanada encima de una calzada, y sacar a la gente de las aceras
    walkers.forEach(w => {
      if (w.kind === 'street') { if (streets.length) spawnStreet(w); }
      else if (w.kind === 'along' && w.path) { sample(w.path, w.s, o); if (blocked(o.x, o.z)) Object.assign(w, spawnPlaza(true)); }
    });
  };
  const mats = walkers.map(() => new THREE.Matrix4().makeScale(0, 0, 0));
  const mesh = peopleMesh(standingPerson(), mats, 1311, MATCH_SHIRTS);
  mesh.name = 'gente-explanada';
  mesh.frustumCulled = false;

  // Andar: piernas y brazos oscilan sobre cadera y hombro, en contrafase, y el cuerpo sube un poco en cada paso
  const uTime = { value: 0 };
  const m = mesh.material as THREE.MeshStandardMaterial, prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    sh.uniforms.uWalkT = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWalkT;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float ph = uWalkT * 5.6 + float(gl_InstanceID) * 1.37;
        float sw = sin(ph);
        float side = transformed.x < 0.0 ? 1.0 : -1.0;
        bool leg = (part > 1.5 && part < 2.5 || part > 3.5) && transformed.y < 0.95;
        bool arm = (part < 1.5) && abs(transformed.x) > 0.19 && transformed.y < 1.36 && transformed.y > 0.7;
        float a = 0.0, py = 0.0;
        if (leg) { a = 0.42 * sw * side; py = 0.92; }
        if (arm) { a = -0.32 * sw * side; py = 1.36; }
        if (a != 0.0) {
          float dy = transformed.y - py, dz = transformed.z, c = cos(a), s = sin(a);
          transformed.y = py + dy * c - dz * s;
          transformed.z = dy * s + dz * c;
        }
        transformed.y += abs(sw) * 0.035;
      }`);
  };
  m.customProgramCacheKey = () => 'personas-andando';

  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0);
  const show = (i: number, x: number, z: number, dx: number, dz: number) => {
    // la figura mira a +z: girarla hacia donde va
    q.setFromAxisAngle(up, Math.atan2(dx, dz));
    mats[i]!.compose(v.set(x, 0.05, z), q, one);
    mesh.setMatrixAt(i, mats[i]!);
  };
  const place = (i: number, w: W, dt: number) => {
    if (w.kind === 'in') {
      // t: 0 en el borde de fuera de la explanada, 1 en la puerta
      w.t += (w.speed * dt) / (13 - 1.2);
      if (w.t >= 1) { Object.assign(w, spawnPlaza(false)); return place(i, w, 0); }
      const a = sample(outer, w.s, { x: 0, z: 0, dx: 0, dz: 0 });
      const fr = w.s / outer.len, b = sample(inner, fr * inner.len, { x: 0, z: 0, dx: 0, dz: 0 });
      return show(i, a.x + (b.x - a.x) * w.t, a.z + (b.z - a.z) * w.t, b.x - a.x, b.z - a.z);
    }
    if (!w.path) { mats[i]!.compose(v, q, zero); mesh.setMatrixAt(i, mats[i]!); return; }
    const p = w.path;
    let s = w.s + w.dir * w.speed * dt;
    if (p.closed) s = (s + p.len) % p.len;
    else if (s < 3 || s > p.len - 3) { w.dir = (w.dir * -1) as 1 | -1; s = Math.max(3, Math.min(p.len - 3, s)); }
    sample(p, s, o);
    const x = o.x - o.dz * w.off, z = o.z + o.dx * w.off;
    if (blocked(x, z) && dt > 0) { w.dir = (w.dir * -1) as 1 | -1; return; } // iba a pisar la calzada o el anexo: media vuelta
    w.s = s;
    show(i, x, z, o.dx * w.dir, o.dz * w.dir);
  };
  walkers.forEach((w, i) => place(i, w, 0));
  const update = (time: number, dt: number) => {
    uTime.value = time;
    walkers.forEach((w, i) => place(i, w, Math.min(dt, 0.1)));
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, update, setStreets };
}
