import * as THREE from 'three';
import { STADIUM as S } from '../stadium.config';
import { FIELD } from '../geometry/field';
import { makeLoop, loopPoint as edgePoint, type LoopSample } from '../geometry/loop';
import { roofLevels, roofUnderside } from '../geometry/section';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Cubierta como en los renders del club (12-2026):
 *  - membrana blanca tensada entre cables radiales: entre cable y cable se abomba, y desde arriba se ven
 *    los pliegues en abanico;
 *  - una banda azul claro en el borde exterior;
 *  - anillo interior de compresión (dos cordones con montantes y diagonales);
 *  - bajo el anillo, una pasarela de mantenimiento colgada con péndolas; de su borde interior cuelgan
 *    los proyectores LED (caja con aletas de disipación, horquilla y cara emisora), dos por vano,
 *    separados de la estructura y apuntando al césped.
 */
/**
 * Punto de la cubierta a una distancia `o` del borde del área de juego. El borde interior vuela 12 m sobre
 * el césped, y una paralela tan metida tendría esquinas vivas (radio 12 + o ≤ 0): el hueco sería un
 * rectángulo. En los renders es un óvalo, así que por dentro de cierta distancia el radio de esquina no
 * baja de ROUND m. Más afuera coincide con la paralela normal, sin costura.
 */
const ROUND = 24;
function loopPoint(s: LoopSample, o: number): [number, number] {
  const R = s.r + o;
  if (R >= ROUND) return edgePoint(s, o);
  const A = Math.max(0, FIELD.length / 2 + o - ROUND), B = Math.max(0, FIELD.width / 2 + o - ROUND);
  const cx = Math.min(A, Math.max(-A, s.c[0])), cz = Math.min(B, Math.max(-B, s.c[1]));
  return [cx + s.n[0] * ROUND, cz + s.n[1] * ROUND];
}

const PLEAT = 10; // m entre cables, medidos en el borde exterior
const AMP = 1.9; // m que se abomba la membrana entre dos cables

export function buildRoof(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cubierta';
  const { inner, outer } = roofLevels();
  const a = inner.offset, b = outer.offset + 2.5; // vuela un poco sobre las bandas de la fachada
  const loop = makeLoop(FIELD.length, FIELD.width, S.cornerRadius.value, 72, 1);
  const N = loop.length;

  // longitud acumulada en el borde exterior; el paso entre cables reparte el perímetro en partes iguales
  const u = new Float64Array(N + 1);
  for (let i = 1; i <= N; i++) {
    const p = loopPoint(loop[i - 1]!, b), q = loopPoint(loop[i % N]!, b);
    u[i] = u[i - 1]! + Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  const L = u[N]!, cables = Math.round(L / PLEAT), period = L / cables;

  // Borde interior (el óvalo del hueco) recorrido por su propia longitud. Cada cable va en línea recta
  // desde el borde exterior hasta el punto del óvalo que está a la misma fracción del perímetro: así los
  // cables apuntan todos al centro, como en los renders, sin retorcerse en las esquinas.
  const ring: [number, number][] = loop.map(sm => loopPoint(sm, a));
  const ui = new Float64Array(N + 1);
  for (let i = 1; i <= N; i++) { const p = ring[i - 1]!, q = ring[i % N]!; ui[i] = ui[i - 1]! + Math.hypot(q[0] - p[0], q[1] - p[1]); }
  const innerAt = (f: number): [number, number] => {
    const target = (((f % 1) + 1) % 1) * ui[N]!;
    let i = 0;
    while (i < N - 1 && ui[i + 1]! < target) i++;
    const seg = ui[i + 1]! - ui[i]!, k = seg > 1e-6 ? (target - ui[i]!) / seg : 0;
    const p = ring[i]!, q = ring[(i + 1) % N]!;
    return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  };

  // --- membrana ---
  const R = 16;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const white = new THREE.Color(0xf2f3f4), blue = new THREE.Color(0x7fb2d6), rimFrom = b - 7.5;
  for (let i = 0; i <= N; i++) {
    const sm = loop[i % N]!;
    const bulge = Math.abs(Math.sin((Math.PI * u[i]!) / period));
    const [xi, zi] = innerAt(u[i]! / L), [xo, zo] = loopPoint(sm, b);
    for (let r = 0; r <= R; r++) {
      const t = r / R, o = a + (b - a) * t;
      const x = xi + (xo - xi) * t, z = zi + (zo - zi) * t;
      const y = roofUnderside(Math.min(o, outer.offset)) + AMP * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08)), 0.8) * bulge;
      pos.push(x, y, z);
      // la membrana se ensucia y se marca a lo largo de cada cable (donde no se abomba) y hacia el borde exterior
      const k = (0.86 + 0.14 * Math.pow(bulge, 0.35)) * (1 - 0.06 * t);
      const c = o > rimFrom ? blue : white;
      col.push(c.r * k, c.g * k, c.b * k);
    }
  }
  for (let i = 0; i < N; i++) for (let r = 0; r < R; r++) {
    const p0 = i * (R + 1) + r, p1 = (i + 1) * (R + 1) + r;
    idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const membrane = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide, emissive: 0xdde3ea, emissiveIntensity: 0.03 });
  // la luz de entorno es la del interior del cuenco: por fuera la cubierta apenas debe recibirla
  membrane.envMapIntensity = 0.15;
  const roof = new THREE.Mesh(g, membrane);
  roof.name = 'membrana';
  group.add(roof);

  // borde exterior: faldón blanco
  const rim = ringBand(loop, b, roofUnderside(outer.offset) - 1.6, roofUnderside(outer.offset) + 0.05);
  group.add(new THREE.Mesh(rim, new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.5, side: THREE.DoubleSide, envMapIntensity: 0.15 })));

  // --- anillo interior de compresión ---
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: 0.45, metalness: 0.5 });
  const topY = roofUnderside(a), lowY = topY - 4.2;
  const ringCurve = (off: number, y: number) =>
    new THREE.CatmullRomCurve3(loop.filter((_, i) => i % 2 === 0).map(sm => { const [x, z] = loopPoint(sm, off); return new THREE.Vector3(x, y, z); }), true);
  group.add(new THREE.Mesh(new THREE.TubeGeometry(ringCurve(a, topY), 900, 0.55, 8, true), steel));
  group.add(new THREE.Mesh(new THREE.TubeGeometry(ringCurve(a + 0.6, lowY), 900, 0.38, 8, true), steel));

  // montantes y diagonales en cada cable
  const strut = new THREE.CylinderGeometry(0.16, 0.16, 1, 6).translate(0, 0.5, 0);
  const struts = new THREE.InstancedMesh(strut, steel, cables * 3);

  // pasarela de mantenimiento bajo el cordón inferior (rejilla + barandilla), colgada con péndolas
  const walkY = lowY - 1.5, walkIn = a - 1.9, walkOut = a + 0.9;
  const grating = new THREE.MeshStandardMaterial({ color: 0x5d6369, roughness: 0.6, metalness: 0.6, side: THREE.DoubleSide });
  group.add(new THREE.Mesh(ringFlat(loop, walkIn, walkOut, walkY), grating));
  group.add(new THREE.Mesh(ringBand(loop, walkIn, walkY, walkY + 1.05), new THREE.MeshStandardMaterial({ color: 0x8d949b, roughness: 0.5, metalness: 0.6, transparent: true, opacity: 0.55, side: THREE.DoubleSide })));

  // proyector LED: cuerpo con aletas, cara emisora delante y horquilla; mira hacia -z local
  const body = new THREE.BoxGeometry(1.1, 0.75, 0.22);
  const fins: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 7; k++) fins.push(new THREE.BoxGeometry(0.04, 0.68, 0.16).translate(-0.45 + k * 0.15, 0, 0.18));
  const yoke = [new THREE.BoxGeometry(0.06, 0.7, 0.1).translate(-0.6, 0.25, 0), new THREE.BoxGeometry(0.06, 0.7, 0.1).translate(0.6, 0.25, 0), new THREE.BoxGeometry(1.26, 0.06, 0.1).translate(0, 0.6, 0)];
  const housingGeo = mergeAll([body, ...fins, ...yoke]);
  const lampGeo = new THREE.PlaneGeometry(0.98, 0.64).rotateY(Math.PI).translate(0, 0, -0.115);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 14 });
  const PER_BAY = 2;
  const lamps = new THREE.InstancedMesh(lampGeo, lampMat, cables * PER_BAY);
  lamps.name = 'floodlight';
  const housings = new THREE.InstancedMesh(housingGeo, new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.45, metalness: 0.6 }), cables * PER_BAY);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const at = (uu: number): LoopSample => {
    let i = 0;
    while (i < N - 1 && u[i + 1]! < uu) i++;
    return loop[i]!;
  };
  const place = (from: THREE.Vector3, to: THREE.Vector3) => {
    const dir = to.clone().sub(from);
    q.setFromUnitVectors(up, dir.clone().normalize());
    return m.compose(from, q, new THREE.Vector3(1, dir.length(), 1));
  };
  const look = new THREE.Matrix4();
  for (let c = 0; c < cables; c++) {
    const [x0, z0] = innerAt((c * period) / L), [x1, z1] = innerAt(((c + 0.5) * period) / L);
    const [xl, zl] = [x0, z0]; // montante vertical bajo el punto del cable
    const top0 = new THREE.Vector3(x0, topY, z0), low0 = new THREE.Vector3(xl, lowY, zl), top1 = new THREE.Vector3(x1, topY, z1);
    struts.setMatrixAt(c * 3, place(low0, top0));
    struts.setMatrixAt(c * 3 + 1, place(low0, top1));
    struts.setMatrixAt(c * 3 + 2, place(new THREE.Vector3(xl, walkY, zl), low0)); // péndola de la pasarela
    // proyectores colgados del borde interior de la pasarela, por debajo de ella: no tocan el anillo
    for (let k = 0; k < PER_BAY; k++) {
      const sk = at((c + (k + 0.5) / PER_BAY) * period);
      const [lx, lz] = loopPoint(sk, walkIn + 0.5);
      const lampPos = new THREE.Vector3(lx, walkY - 0.75, lz);
      // cada uno apunta a un punto distinto del césped (repartidos, como en un estadio real)
      const reach = 0.15 + 0.5 * ((c * PER_BAY + k) % 3) / 2;
      look.lookAt(lampPos, new THREE.Vector3(lx * reach, 0, lz * reach), up);
      q.setFromRotationMatrix(look);
      lamps.setMatrixAt(c * PER_BAY + k, m.compose(lampPos, q, one));
      housings.setMatrixAt(c * PER_BAY + k, m.compose(lampPos, q, one));
    }
  }
  group.add(struts, housings, lamps);

  // tira de luz cálida bajo la cubierta, al fondo del anfiteatro alto
  const last = S.tiers[S.tiers.length - 1]!;
  const backOff = last.setback.value + last.rows.value * S.seat.rowDepth.value + 0.3;
  const strip = ringBand(loop, backOff, roofUnderside(backOff) - 0.45, roofUnderside(backOff) - 0.15);
  group.add(new THREE.Mesh(strip, new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffe2b0, emissiveIntensity: 3, side: THREE.DoubleSide })));

  group.traverse(o => { o.castShadow = true; o.receiveShadow = true; });
  lamps.castShadow = false;
  return group;
}

/** Banda vertical a una distancia fija del contorno */
function ringBand(loop: LoopSample[], off: number, y0: number, y1: number) {
  const pos: number[] = [], idx: number[] = [];
  const N = loop.length;
  for (let i = 0; i <= N; i++) {
    const [x, z] = loopPoint(loop[i % N]!, off);
    pos.push(x, y0, z, x, y1, z);
  }
  for (let i = 0; i < N; i++) { const p = i * 2; idx.push(p, p + 2, p + 1, p + 2, p + 3, p + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function mergeAll(parts: THREE.BufferGeometry[]) {
  return mergeGeometries(parts.map(g => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }))!;
}

/** Banda horizontal entre dos distancias al contorno, a una altura fija (cara hacia abajo y hacia arriba) */
function ringFlat(loop: LoopSample[], o0: number, o1: number, y: number) {
  const pos: number[] = [], idx: number[] = [];
  const N = loop.length;
  for (let i = 0; i <= N; i++) {
    const [x0, z0] = loopPoint(loop[i % N]!, o0), [x1, z1] = loopPoint(loop[i % N]!, o1);
    pos.push(x0, y, z0, x1, y, z1);
  }
  for (let i = 0; i < N; i++) { const p = i * 2; idx.push(p, p + 1, p + 2, p + 2, p + 1, p + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
