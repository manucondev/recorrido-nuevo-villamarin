import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STADIUM as S } from '../stadium.config';
import type { LoopSample } from '../geometry/loop';
import { sweep } from '../geometry/sweep';
import { facadeBands, roundedFin } from '../geometry/section';
import { FIELD } from './bowl';
import { SURFACES, planarUV } from './surfaces';
import { buildTerraceLife, type Terrace } from './annexLife';

/**
 * Edificio anexo (hotel de más de 300 habitaciones y usos de salud y deporte) en la explanada libre que hay
 * entre la fachada del Fondo (−z) y la calle Doctor Fleming, cerrada por la avenida Padre García Tejero
 * (x ≈ 112) y la glorieta Bebés Robados (x ≈ −90). Es el único solar sin edificios junto al estadio en
 * OpenStreetMap y «llegará aproximadamente hasta la calle Doctor Fleming» (eldiario.es, 04-2024). Con él
 * ahí cuadran los renders: vistos desde Gol Sur, la Palmera queda a la derecha y el anexo a la izquierda,
 * con las terrazas bajando hacia Gol Sur y la plaza en esa esquina.
 *
 * Se construye en un marco propio: x = distancia hacia fuera desde el estadio, z = a lo largo de la
 * fachada (hacia +z bajan las terrazas). ANNEX_MATRIX lo lleva al mundo: x_mundo = −z, z_mundo = −x.
 * En los renders anexo y estadio son una sola pieza: las bandas blancas del anexo son las mismas que
 * las del estadio (misma altura, mismo canto, mismo abombado) y en las dos esquinas del encuentro se
 * curvan y se funden con las del estadio. Por dentro el anexo acaba detrás de la fachada del estadio,
 * sin asomar dentro del cuenco.
 * Según los renders del club (12-2026):
 *  - un bloque alargado con las mismas bandas blancas que el estadio;
 *  - cinco terrazas ajardinadas, con salas acristaladas, que bajan hacia la avenida de la Palmera (+z);
 *  - la «ola»: una banda blanca más gruesa que nace arriba en el extremo lejano, baja en diagonal por
 *    la cara de fuera, dobla la esquina, cruza la plaza como marquesina y se funde con una banda del
 *    estadio;
 *  - un pabellón acristalado en la cubierta;
 *  - delante, una plaza con una escalinata hasta la primera terraza.
 * Datos [urb]: cornisa máxima de 34 m (planta IX). El resto, estimado de los renders.
 */
/**
 * Relieve de la escalinata en el material de la plaza (solo donde la geometría trae `aStair`: el resto de
 * suelos lo lleva a 0 y no cambia). Un peldaño se lee por tres cosas: la tabica (lo vertical) más oscura que
 * la huella, una arista clara donde gasta el pie y la sombra de contacto al fondo de cada huella, donde se
 * junta con la tabica siguiente. aStair = (1, contrahuella, huella, z del primer peldaño).
 */
{
  const m = SURFACES.plaza, prev = m.onBeforeCompile.bind(m), prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aStair; varying vec4 vStair; varying vec3 vStairP; varying vec3 vStairN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStair = aStair; vStairP = position; vStairN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vStair; varying vec3 vStairP; varying vec3 vStairN;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      if (vStair.x > 0.5) {
        float rise = vStair.y, run = vStair.z;
        vec3 sn = normalize(vStairN);
        if (sn.y > 0.5) {
          // huella: f = 0 al pie de la tabica siguiente (fondo), 1 en la arista
          float f = fract((vStairP.z - vStair.w) / run);
          diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 0.22, f));
          diffuseColor.rgb *= 1.0 + 0.18 * smoothstep(0.93, 0.99, f);
        } else if (abs(sn.z) > 0.5) {
          // tabica: más oscura, con la arista clara arriba y algo de suciedad abajo
          float g = fract(vStairP.y / rise);
          diffuseColor.rgb *= 0.74 * mix(0.85, 1.0, smoothstep(0.0, 0.3, g));
          diffuseColor.rgb *= 1.0 + 0.3 * smoothstep(0.9, 0.97, g);
        }
      }`);
  };
  m.customProgramCacheKey = () => prevKey() + '|escalinata';
}

export const ANNEX = {
  floors: 9,
  floorHeight: 34 / 9,
  /** Bloques de dos plantas; cada uno retrocede respecto al de abajo y deja una terraza */
  terraces: 5,
  /** Fondo del anexo desde la fachada del estadio (hasta Doctor Fleming quedan ~55 m) */
  outer: 46,
  /** Extremo lejano (lado de Fondo) y frente de la planta baja hacia la plaza */
  zBack: -75,
  zFront: 46,
  /** Largo de la última planta */
  topLength: 34,
  /** Radio de las curvas con que las bandas del anexo se funden con las del estadio */
  joinRadius: 9,
};

const facadeX = () => FIELD.width / 2 + S.facade.setback.value;

/** Del marco del anexo al mundo: x_mundo = −z, z_mundo = −x (lado del Fondo, terrazas hacia Gol Sur) */
export const ANNEX_MATRIX = new THREE.Matrix4().set(0, 0, -1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1);

/**
 * x (marco del anexo) del contorno de la fachada del estadio en la posición z, a una distancia `off` del
 * borde del área de juego (por defecto, el de la fachada): recta en el centro y curva en las esquinas.
 */
function stadiumFacadeX(z: number, off = S.facade.setback.value) {
  const r = S.cornerRadius.value, R = r + off;
  const a = FIELD.width / 2 - r, b = FIELD.length / 2 - r, dz = Math.abs(z) - b;
  return dz <= 0 ? a + R : dz >= R ? a : a + Math.sqrt(R * R - dz * dz);
}

/**
 * Distancia con signo (en planta, marco del anexo) a la fachada del estadio: negativa dentro. El estadio es
 * un rectángulo de esquinas redondeadas, igual que stadiumFacadeX.
 */
function stadiumSd(x: number, z: number, off = S.facade.setback.value) {
  const R = S.cornerRadius.value + off;
  const qx = Math.abs(x) - (FIELD.width / 2 + off - R), qz = Math.abs(z) - (FIELD.length / 2 + off - R);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - R;
}

/**
 * Quita los triángulos del anexo que quedan del todo dentro del estadio (más de 1,5 m por dentro de la
 * fachada): desde fuera no se ven, pero por la esquina de Gol Norte con Fondo las plantas altas del anexo
 * (30–34 m) asomaban dentro del cuenco, por encima de la grada y bajo la cubierta.
 */
function dropInsideStadium(g: THREE.BufferGeometry) {
  if (g.index) return;
  const pos = g.getAttribute('position'), keep: number[] = [];
  for (let t = 0; t < pos.count; t += 3) {
    let inside = true, cx = 0, cz = 0;
    for (let k = 0; k < 3; k++) {
      cx += pos.getX(t + k) / 3; cz += pos.getZ(t + k) / 3;
      if (stadiumSd(pos.getX(t + k), pos.getZ(t + k)) > -1.5) inside = false;
    }
    // también los grandes (losas) cuyo centro cae dentro: asomaban por encima de la grada
    if (!inside && stadiumSd(cx, cz) < -2.5) inside = true;
    if (!inside) keep.push(t);
  }
  if (keep.length * 3 === pos.count) return;
  for (const name of Object.keys(g.attributes)) {
    const a = g.getAttribute(name) as THREE.BufferAttribute, n = a.itemSize, src = a.array as Float32Array;
    const dst = new Float32Array(keep.length * 3 * n);
    keep.forEach((t, i) => dst.set(src.subarray(t * n, (t + 3) * n), i * 3 * n));
    g.setAttribute(name, new THREE.BufferAttribute(dst, n));
  }
}

type V2 = [number, number];
const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
const unit = (a: V2): V2 => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };

/** Polígono con esquinas redondeadas (convexas o cóncavas): cada vértice lleva su radio (0 = arista viva) */
function filletPolygon(pts: { p: V2; r: number }[], seg = 10): V2[] {
  const out: V2[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]!.p, { p, r } = pts[i]!, next = pts[(i + 1) % n]!.p;
    const d1 = unit(sub(p, prev)), d2 = unit(sub(next, p));
    const cross = d1[0] * d2[1] - d1[1] * d2[0], theta = Math.atan2(Math.abs(cross), d1[0] * d2[0] + d1[1] * d2[1]);
    if (r <= 0 || theta < 1e-3) { out.push(p); continue; }
    const t = r * Math.tan(theta / 2), side = Math.sign(cross);
    const a: V2 = [p[0] - d1[0] * t, p[1] - d1[1] * t];
    const c: V2 = [a[0] - d1[1] * side * r, a[1] + d1[0] * side * r];
    const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
    for (let k = 0; k <= seg; k++) {
      const ang = a0 + (side * theta * k) / seg;
      out.push([c[0] + Math.cos(ang) * r, c[1] + Math.sin(ang) * r]);
    }
  }
  return out.filter((q, i) => { const o = out[(i + 1) % out.length]!; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 1e-3; });
}

/** Polígono antihorario → muestras de contorno para `sweep` (normal en inglete: la paralela no adelgaza en las esquinas) */
function toLoop(pts: V2[]): LoopSample[] {
  const n = pts.length;
  return pts.map((p, i) => {
    const d1 = unit(sub(p, pts[(i - 1 + n) % n]!)), d2 = unit(sub(pts[(i + 1) % n]!, p));
    const n1: V2 = [d1[1], -d1[0]], m = unit([n1[0] + d2[1], n1[1] - d2[0]]);
    const k = 1 / Math.max(0.35, m[0] * n1[0] + m[1] * n1[1]);
    return { c: p, n: [m[0] * k, m[1] * k], r: 0 };
  });
}

/**
 * Planta de un bloque del anexo hasta zMax. Por fuera, esquinas redondeadas; donde toca el estadio, el
 * contorno se curva (radio joinRadius) y sigue unos metros pegado a la fachada del estadio, un poco por
 * detrás de sus bandas, de modo que cada banda del anexo se funde con la del estadio a su misma altura.
 * La vuelta queda dentro del estadio, detrás de su vidrio.
 */
function blockFootprint(zMax: number, xOuter: number) {
  const R = ANNEX.joinRadius, f = S.facade.setback.value;
  const onFacade = (z: number): V2 => [stadiumFacadeX(z, f - 0.25), z];
  const inside = (z: number): V2 => [stadiumFacadeX(z, f - 4), z];
  const zA = zMax + R + 3, zB = ANNEX.zBack - R - 3;
  return filletPolygon([
    { p: [xOuter, ANNEX.zBack], r: 6 },
    { p: [xOuter, zMax], r: 6 },
    { p: onFacade(zMax), r: R },
    { p: onFacade(zA), r: 0 },
    { p: inside(zA), r: 0 },
    { p: inside(zB), r: 0 },
    { p: onFacade(zB), r: 0 },
    { p: onFacade(ANNEX.zBack), r: R },
  ]);
}

export function annexGeometry() {
  // el suelo de las terrazas arranca en la fachada del estadio; las bandas ya se encargan de la junta
  const xInner = facadeX() + 0.5;
  const xOuter = facadeX() + ANNEX.outer;
  const zTop = ANNEX.zBack + ANNEX.topLength;
  const step = (ANNEX.zFront - zTop) / (ANNEX.terraces - 1);
  const floors: { y: number; zMax: number; terrace: number }[] = [];
  for (let k = 0; k < ANNEX.floors; k++) {
    const t = Math.min(ANNEX.terraces - 1, Math.floor(k / 2));
    floors.push({ y: k * ANNEX.floorHeight, zMax: ANNEX.zFront - t * step, terrace: t });
  }
  return { xInner, xOuter, floors, step };
}

/** Banda maciza de sección rectangular a lo largo de una curva (la «ola» blanca y la marquesina) */
function band(curve: THREE.Curve<THREE.Vector3>, width: number, height: (s: number) => number, segments: number) {
  const pos: number[] = [], idx: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i <= segments; i++) {
    const p = curve.getPointAt(i / segments), t = curve.getTangentAt(i / segments);
    const side = new THREE.Vector3(t.z, 0, -t.x).normalize().multiplyScalar(width / 2);
    const h = up.clone().multiplyScalar(height(i / segments) / 2);
    for (const [a, b] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) {
      const v = p.clone().addScaledVector(side, a).addScaledVector(h, b);
      pos.push(v.x, v.y, v.z);
    }
  }
  for (let i = 0; i < segments; i++) for (let k = 0; k < 4; k++) {
    const a = i * 4 + k, b = i * 4 + ((k + 1) % 4), c = a + 4, d = b + 4;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const ng = g.toNonIndexed();
  ng.computeVertexNormals();
  return ng;
}

export function buildAnnex(mats: { fin: THREE.Material; glass: THREE.Material; slab: THREE.Material }): THREE.Group {
  const group = new THREE.Group();
  group.name = 'anexo';
  const { xInner, xOuter, floors, step } = annexGeometry();
  const H = ANNEX.floorHeight;
  const depth = xOuter - xInner, cx = (xInner + xOuter) / 2;
  const fins: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], slabs: THREE.BufferGeometry[] = [], hallGlass: THREE.BufferGeometry[] = [];
  const lifeTerraces: Terrace[] = [];

  // una planta por bloque (dos plantas) y su contorno
  const loops = new Map<number, LoopSample[]>();
  const loopFor = (zMax: number) => {
    let l = loops.get(zMax);
    if (!l) { l = toLoop(blockFootprint(zMax, xOuter)); loops.set(zMax, l); }
    return l;
  };
  floors.forEach(f => glass.push(sweep(loopFor(f.zMax), [[-1.2, f.y + H], [-1.2, f.y]])));
  // las bandas del estadio, a la misma altura y con el mismo abombado (un pelo más finas: por dentro de
  // las del estadio, donde se funden, no hay dos caras en el mismo sitio)
  const annexTop = floors.at(-1)!.y + H;
  for (const { h, bulge, th } of facadeBands()) {
    if (h + th > annexTop + 0.4) break;
    const k = Math.min(floors.length - 1, Math.floor((h + th / 2) / H));
    fins.push(sweep(loopFor(floors[k]!.zMax), roundedFin(-1.2, bulge, h + 0.05, th - 0.1)));
  }

  // Terrazas: lo que queda al aire encima de cada bloque, con jardineras, arbustos, árboles y una sala de cristal
  for (let t = 0; t < ANNEX.terraces; t++) {
    const top = floors.filter(f => f.terrace === t).at(-1)!;
    const y = top.y + H;
    const zFrom = t < ANNEX.terraces - 1 ? top.zMax - step : ANNEX.zBack, zTo = top.zMax;
    if (t === ANNEX.terraces - 1) {
      // la cubierta del último bloque sigue su planta entera (en el extremo lejano el estadio ya se curva)
      const pts = blockFootprint(top.zMax, xOuter - 0.5).map(([x, z]) => new THREE.Vector2(x, -z));
      slabs.push(new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.3, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y, 0).toNonIndexed());
      break;
    }
    slabs.push(new THREE.BoxGeometry(depth - 1, 0.3, zTo - zFrom).translate(cx, y + 0.15, (zFrom + zTo) / 2).toNonIndexed());
    // Lo que hay encima (jardinera del borde, bar, jardines, gente) va en annexLife.ts. Empieza donde acaba
    // la fachada curva del estadio, que entra en la terraza (más en el centro que en las esquinas).
    lifeTerraces.push({ index: t, y: y + 0.3, xFrom: Math.max(xInner + 1.5, stadiumFacadeX(Math.min(Math.abs(zFrom), Math.abs(zTo), zFrom * zTo < 0 ? 0 : Infinity)) + 4), xTo: xOuter - 1.5, zFrom, zTo });
  }

  // Pabellón acristalado en la cubierta
  const roofY = floors.at(-1)!.y + H + 0.3;
  hallGlass.push(new THREE.BoxGeometry(depth * 0.55, 5, 24).translate(cx + 3, roofY + 2.5, ANNEX.zBack + 20).toNonIndexed());
  fins.push(new THREE.BoxGeometry(depth * 0.55 + 5, 0.6, 28).translate(cx + 3, roofY + 5.3, ANNEX.zBack + 20).toNonIndexed());

  // La «ola»: banda gruesa que nace arriba en el extremo lejano, baja en diagonal pegada a la cara de
  // fuera, dobla la esquina, cruza la plaza como marquesina y se funde con la banda del estadio de su
  // altura, por la que sigue
  const join = facadeBands()[1]!; // la de ~4 m
  const joinY = join.h + join.th / 2, onBand = (z: number) => stadiumFacadeX(z, S.facade.setback.value + join.bulge - 0.8);
  const xo = xOuter + 2.5, zj = ANNEX.zFront + 20;
  const wave = new THREE.CatmullRomCurve3([
    new THREE.Vector3(xo - 1.5, roofY + 0.9, ANNEX.zBack + 1),
    new THREE.Vector3(xo, roofY - 5, ANNEX.zBack + 22),
    new THREE.Vector3(xo, 15, ANNEX.zFront - 34),
    new THREE.Vector3(xo, 7.2, ANNEX.zFront - 8),
    new THREE.Vector3(xo - 4, joinY + 0.4, ANNEX.zFront + 12),
    new THREE.Vector3(xo - 18, joinY, zj),
    new THREE.Vector3(onBand(zj + 4) + 9, joinY, zj + 2),
    new THREE.Vector3(onBand(zj + 10), joinY, zj + 10),
    new THREE.Vector3(onBand(zj + 20), joinY, zj + 20),
  ], false, 'centripetal');
  // Se corta donde se mete en la fachada: más allá atravesaría la grada y se vería desde dentro del estadio.
  // Su cara de fuera no puede quedar por dentro del canto de la banda del estadio.
  const tipX = (z: number) => stadiumFacadeX(z, S.facade.setback.value + join.bulge);
  let cut = 1;
  for (let k = 0; k <= 400; k++) {
    const u = 0.6 + (0.4 * k) / 400, p = wave.getPointAt(u);
    if (p.x - 0.7 < tipX(p.z) - 1.2) { cut = u; break; }
  }
  const waveCut = { getPointAt: (u: number, out?: THREE.Vector3) => wave.getPointAt(u * cut, out), getTangentAt: (u: number, out?: THREE.Vector3) => wave.getTangentAt(u * cut, out) } as THREE.Curve<THREE.Vector3>;
  // canto de 2,4 m que adelgaza al final hasta meterse en la banda del estadio
  fins.push(band(waveCut, 1.4, s => 2.4 - 0.95 * THREE.MathUtils.smoothstep(s * cut, 0.74, 0.86), 320));
  // pilares finos bajo la marquesina, solo donde vuela sobre la plaza
  for (let s = 0.5; s <= 0.86; s += 0.03) {
    const p = wave.getPointAt(s);
    if (p.y > 6.5 || p.z < ANNEX.zFront + 4) continue;
    fins.push(new THREE.CylinderGeometry(0.22, 0.22, p.y - 1.2, 8).translate(p.x, (p.y - 1.2) / 2, p.z).toNonIndexed());
  }

  // Plaza y escalinata hasta la primera terraza
  const plaza = new THREE.Shape([new THREE.Vector2(facadeX() - 8, -(ANNEX.zFront + 30)), new THREE.Vector2(xOuter + 4, -(ANNEX.zFront + 30)), new THREE.Vector2(xOuter + 4, -ANNEX.zFront), new THREE.Vector2(facadeX() - 8, -ANNEX.zFront)]);
  const plazaGeo = new THREE.ShapeGeometry(plaza).rotateX(-Math.PI / 2).translate(0, 0.05, 0);
  const stairs: THREE.BufferGeometry[] = [];
  const terrace0 = floors.filter(f => f.terrace === 0).at(-1)!.y + H + 0.3;
  const nSteps = Math.round(terrace0 / 0.36), run = 0.75, stairW = depth * 0.55, sx = cx + depth * 0.1;
  for (let i = 0; i < nSteps; i++) {
    const h = (i + 1) * (terrace0 / nSteps);
    stairs.push(new THREE.BoxGeometry(stairW, h, run).translate(sx, h / 2, ANNEX.zFront + (nSteps - i - 0.5) * run).toNonIndexed());
  }

  const addMerged = (geos: THREE.BufferGeometry[], mat: THREE.Material, name: string, uv = false) => {
    const merged = mergeGeometries(geos.map(x => {
      const n = x.index ? x.toNonIndexed() : x;
      for (const a of Object.keys(n.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'uv') n.deleteAttribute(a);
      if (!n.getAttribute('normal')) n.computeVertexNormals();
      // las bandas llevan la textura de paneles del estadio: sin UV se leía siempre la junta gris del
      // borde de la textura y el anexo salía gris. A lo que no tiene UV (ola, pilares) le toca el centro del panel.
      if (!n.getAttribute('uv')) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.getAttribute('position').count * 2).fill(0.5), 2));
      return n;
    }));
    if (!merged) return;
    const g = uv ? planarUV(merged) : merged;
    dropInsideStadium(g);
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const hallMat = new THREE.MeshStandardMaterial({ color: 0x6f8a96, roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.75, emissive: 0xffe2b8, emissiveIntensity: 0.25, envMapIntensity: 0.8 });
  addMerged(glass, mats.glass, 'anexo-vidrio');
  addMerged(fins, mats.fin, 'anexo-bandas');
  addMerged(slabs, SURFACES.plaza, 'anexo-terrazas', true); // suelo de baldosa, como la plaza
  addMerged(hallGlass, hallMat, 'anexo-salas');
  addMerged([plazaGeo], SURFACES.plaza, 'plaza', true);
  // la escalinata, aparte: lleva el relieve de cada peldaño (ver stairRelief)
  const stairMesh = addMerged(stairs, SURFACES.plaza, 'escalinata', true);
  if (stairMesh) {
    const n = stairMesh.geometry.getAttribute('position').count;
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set([1, terrace0 / nSteps, run, ANNEX.zFront], i * 4);
    stairMesh.geometry.setAttribute('aStair', new THREE.BufferAttribute(a, 4));
  }

  const life = buildTerraceLife(lifeTerraces, ANNEX_MATRIX);
  group.add(life);
  group.userData.ready = life.userData.ready;
  return group;
}
