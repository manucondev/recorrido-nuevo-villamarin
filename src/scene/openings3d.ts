import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STADIUM as S } from '../stadium.config';
import { LOOP } from '../geometry/field';
import { loopPoint } from '../geometry/loop';
import { rowHeight } from '../geometry/section';
import { aisleSpacing, cumulative, openings, sampleAt, type Opening } from '../geometry/openings';
import { premiumBlend } from '../geometry/premium';

/**
 * Lo que va en los huecos de las gradas (ver geometry/openings) y las barreras:
 *  - vomitorio: rampa que baja hacia la boca, muros laterales de hormigón con barandilla de vidrio y boca
 *    oscura (el pasillo que se mete bajo la grada);
 *  - salida de emergencia en cada esquina, a pie de campo, con cartel verde de SALIDA;
 *  - túnel de vestuarios en el centro de Preferencia, con su fuelle telescópico verdiblanco;
 *  - barandilla de vidrio en el frente de cada anfiteatro y pasamanos en las escaleras de los empinados.
 */
const N = LOOP.length;
const d = S.seat.rowDepth.value;

/** Punto del contorno en la muestra i (con módulo) a una distancia dada */
const at = (i: number, off: number) => loopPoint(LOOP[((i % N) + N) % N]!, off);

/** Cuadrilátero (a, b, c, d en orden) como dos triángulos */
function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, dd: THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, dd].flatMap(v => [v.x, v.y, v.z]), 3));
  g.computeVertexNormals();
  return g;
}
const V = (p: [number, number], y: number) => new THREE.Vector3(p[0], y, p[1]);

export interface OpeningMats {
  concrete: THREE.Material;
  glass: THREE.Material;
  steel: THREE.Material;
}

export function buildOpenings(mats: OpeningMats): THREE.Group {
  const group = new THREE.Group();
  group.name = 'huecos';
  const walls: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], rails: THREE.BufferGeometry[] = [], mouths: THREE.BufferGeometry[] = [];
  const signs: { pos: THREE.Vector3; look: THREE.Vector3 }[] = [];

  for (const o of openings()) {
    const t = S.tiers[o.tier]!, s0 = t.setback.value;
    const oF = s0 + o.r0 * d, oB = s0 + o.r1 * d;
    const atFloor = o.r0 === 0; // salidas y túnel: a pie de campo
    const topF = atFloor ? t.baseHeight.value : rowHeight(t, o.r0), topB = rowHeight(t, o.r1);
    const yF = atFloor ? 0 : topF;
    const yB = atFloor ? 0 : Math.min(yF, topB - 2.4);

    // muros laterales (en las muestras que limitan el hueco) y suelo en rampa
    for (const i of [o.i0, o.i1]) {
      walls.push(quad(V(at(i, oF), yF), V(at(i, oB), yB), V(at(i, oB), topB), V(at(i, oF), topF)));
      walls.push(quad(V(at(i, oF), topF), V(at(i, oB), topB), V(at(i, oB), yB), V(at(i, oF), yF)));
      // barandilla de vidrio encima del muro, con pasamanos
      glass.push(quad(V(at(i, oF), topF), V(at(i, oB), topB), V(at(i, oB), topB + 1), V(at(i, oF), topF + 1)));
      rails.push(bar(V(at(i, oF), topF + 1), V(at(i, oB), topB + 1), 0.04));
    }
    for (let i = o.i0; i < o.i1; i++) {
      walls.push(quad(V(at(i, oF), yF), V(at(i + 1, oF), yF), V(at(i + 1, oB), yB), V(at(i, oB), yB)));
      // boca: el pasillo que sigue bajo la grada, oscuro
      mouths.push(quad(V(at(i, oB), yB), V(at(i + 1, oB), yB), V(at(i + 1, oB), topB), V(at(i, oB), topB)));
      // barandilla sobre la boca (la fila de detrás queda encima del hueco)
      glass.push(quad(V(at(i, oB - 0.05), topB), V(at(i + 1, oB - 0.05), topB), V(at(i + 1, oB - 0.05), topB + 1), V(at(i, oB - 0.05), topB + 1)));
      rails.push(bar(V(at(i, oB - 0.05), topB + 1), V(at(i + 1, oB - 0.05), topB + 1), 0.04));
    }

    const mid = (o.i0 + o.i1) / 2, im = Math.floor(mid), f = mid - im;
    const centre = (off: number) => { const a = at(im, off), b = at(im + 1, off); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] as [number, number]; };
    if (o.kind === 'emergencia') {
      signs.push({ pos: V(centre(oB - 0.1), topB + 0.55), look: V(centre(oB - 5), topB + 0.55) });
    }
  }

  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material, name: string) => {
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos)!, mat);
    m.name = name;
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  };
  add(walls, mats.concrete, 'huecos-muros');
  add(glass, mats.glass, 'huecos-vidrio');
  add(rails, mats.steel, 'huecos-barandilla');
  add(mouths, new THREE.MeshBasicMaterial({ color: 0x050607, side: THREE.DoubleSide }), 'huecos-boca');

  // cartel verde de salida sobre cada salida de emergencia
  const signTex = exitTexture();
  for (const s of signs) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.8), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 1.4 }));
    sign.position.copy(s.pos);
    sign.lookAt(s.look);
    group.add(sign);
  }
  return group;
}

/** Barra fina entre dos puntos (pasamanos) */
function bar(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 6, 1, true);
  g.deleteAttribute('uv');
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return g.applyQuaternion(q).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2).toNonIndexed();
}

/** Cartel de salida: fondo verde, texto blanco y flecha */
function exitTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 384; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0a8f3c'; g.fillRect(0, 0, 384, 128);
  g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(6, 6, 372, 116);
  g.fillStyle = '#fff'; g.font = '800 64px system-ui, "Segoe UI", sans-serif'; g.textBaseline = 'middle';
  g.fillText('SALIDA', 30, 68);
  g.beginPath(); g.moveTo(300, 40); g.lineTo(350, 64); g.lineTo(300, 88); g.lineTo(300, 74); g.lineTo(268, 74); g.lineTo(268, 54); g.lineTo(300, 54); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Barreras: vidrio con pasamanos en el frente de cada anfiteatro (cortado en las salidas a pie de campo)
 * y pasamanos centrales en las escaleras de la grada media y la alta, que son las empinadas.
 */
export function buildBarriers(mats: OpeningMats): THREE.Group {
  const group = new THREE.Group();
  group.name = 'barreras';
  const holes = openings().filter(o => o.r0 === 0);
  const glass: THREE.BufferGeometry[] = [], rails: THREE.BufferGeometry[] = [];

  S.tiers.forEach((t, k) => {
    const s0 = t.setback.value - 0.04, b = t.baseHeight.value;
    const h = k === 0 ? 0.6 : 1.0; // el muro del campo ya da altura en la baja
    for (let i = 0; i < N; i++) {
      if (holes.some(o => o.tier === k && i >= o.i0 && i < o.i1)) continue;
      const a = at(i, s0), c = at(i + 1, s0);
      glass.push(quad(V(a, b), V(c, b), V(c, b + h), V(a, b + h)));
      rails.push(bar(V(a, b + h), V(c, b + h), 0.035));
    }
  });

  // pasamanos de escalera: postes cada dos filas y barra que los une, en el eje de cada escalera
  const posts: THREE.BufferGeometry[] = [];
  [1, 2].forEach(k => {
    const t = S.tiers[k]!, s0 = t.setback.value;
    const ref = cumulative(LOOP, s0), sp = aisleSpacing(k);
    const sectors = Math.round(ref[N]! / sp);
    for (let s = 0; s < sectors; s++) {
      const { i, f } = sampleAt(LOOP, ref, s * sp);
      const p = (off: number) => { const a = at(i, off), c = at(i + 1, off); return [a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f] as [number, number]; };
      const A = LOOP[i]!;
      if (premiumBlend(at(i, 0)[0], A.n[1]) > 0) continue; // la zona premium tiene sus propias escaleras
      let prev: THREE.Vector3 | null = null;
      for (let r = 1; r < t.rows.value; r += 2) {
        const off = s0 + r * d + d * 0.5, y = rowHeight(t, r);
        const top = V(p(off), y + 0.9);
        posts.push(bar(V(p(off), y), top, 0.025));
        if (prev) rails.push(bar(prev, top, 0.03));
        prev = top;
      }
    }
  });

  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material, name: string) => {
    const m = new THREE.Mesh(mergeGeometries(geos)!, mat);
    m.name = name;
    m.castShadow = true;
    group.add(m);
  };
  add(glass, mats.glass, 'barreras-vidrio');
  add([...rails, ...posts], mats.steel, 'barreras-acero');
  return group;
}
