import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STADIUM as S } from '../stadium.config';
import { LOOP } from './bowl';
import { sweep } from '../geometry/sweep';
import { ribbon, ribbonIndices, type XZ } from '../geometry/ribbon';
import { infillHouses, type Segment } from '../geometry/infill';
import { SURFACES, planarUV } from './surfaces';
import { loopPoint } from '../geometry/loop';
import { paintStreetLight, applyStreetLight } from './streetLight';
import { leafCrown, leafMaterial } from './foliage';
import { buildCars } from './cars';

/**
 * El entorno real del estadio, sacado de OpenStreetMap (© OpenStreetMap contributors, ODbL):
 * la avenida de la Palmera, las glorietas, las calles de Heliópolis, sus casas y bloques, árboles,
 * jardines y pistas. Lo prepara scripts/build_entorno.py en public/data/entorno.json (coordenadas
 * de la escena, en decímetros).
 */
interface Entorno {
  roads: { w: number; k: 'calle' | 'acera' | 'bici'; p: number[] }[];
  areas: { k: 'verde' | 'pista' | 'agua' | 'peatonal'; p: number[] }[];
  buildings: { h: number; k: 'casa' | 'bloque'; p: number[] }[];
  trees: [number, number][];
  fuente: string;
}

/** Generador pseudoaleatorio con semilla: el barrio sale igual en cada carga */
function rng(seed: number) {
  return () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x6d2b79f5) >>> 0) / 4294967296;
}

/**
 * Material de fachada con ventanas calculadas en el shader a partir de la posición en el mundo:
 * plantas de 3 m, huecos de 2,6 m y unas cuantas encendidas al azar.
 */
function windowsMaterial(lit: number, litRatio: number) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85, envMapIntensity: 0.15 });
  const uRatio = { value: litRatio };
  m.userData.uRatio = uRatio;
  m.userData.litRatio = litRatio;
  m.onBeforeCompile = sh => {
    sh.uniforms.uLit = { value: new THREE.Color(lit) };
    sh.uniforms.uRatio = uRatio;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz; vN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vW; varying vec3 vN; uniform vec3 uLit; uniform float uRatio;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n21(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }`)
      // Fachada envejecida: manchas grandes y suaves, chorretones bajo cada ventana, zócalo más sucio y
      // un poco de sombra bajo el alero. Sin esto cada casa es un bloque de color de maqueta.
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (abs(vN.y) < 0.5) {
          float alongC = dot(vW.xz, normalize(vec2(-vN.z, vN.x)));
          float blot = n21(vec2(alongC, vW.y) * 0.18) * 0.6 + n21(vec2(alongC, vW.y) * 0.9) * 0.4;
          float streak = n21(vec2(alongC * 2.2, vW.y * 0.15)) * smoothstep(0.86, 0.2, fract(vW.y / 3.1));
          float plinth = 1.0 - smoothstep(0.0, 1.2, vW.y);
          diffuseColor.rgb *= (0.86 + 0.22 * blot) * (1.0 - 0.1 * streak) * (1.0 - 0.28 * plinth);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float winR = 0.0;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (abs(vN.y) < 0.5) {
          float along = dot(vW.xz, normalize(vec2(-vN.z, vN.x)));
          vec2 cell = vec2(floor(along / 2.6), floor(vW.y / 3.1));
          vec2 f = vec2(fract(along / 2.6), fract(vW.y / 3.1));
          float win = step(0.24, f.x) * step(f.x, 0.76) * step(0.28, f.y) * step(f.y, 0.86) * step(1.0, vW.y);
          // marco y travesaño: la ventana es de dos hojas
          float frame = 1.0 - step(0.485, f.x) * step(f.x, 0.515);
          float hc = h21(cell + floor(vW.xz / 40.0));
          float on = step(1.0 - uRatio, hc);
          // cada casa tiene su luz: cálida de bombilla, blanca de led o azulada de televisor; con cortina o
          // persiana a media altura (más luz abajo) y nunca todas igual de fuertes
          float tone = h21(cell * 3.1 + 7.0);
          vec3 tint = tone < 0.62 ? uLit : tone < 0.9 ? vec3(1.0, 0.93, 0.8) : vec3(0.55, 0.7, 1.0);
          float blind = mix(1.0, smoothstep(0.86, 0.5, f.y), step(0.55, h21(cell * 5.3)));
          float glowW = (0.25 + 0.75 * h21(cell * 1.7)) * blind;
          totalEmissiveRadiance += tint * win * frame * on * glowW * 0.85;
          // apagada: vidrio oscuro que refleja el cielo, no un cuadrado gris
          // (de día el cristal se ve gris azulado, del cielo que refleja; de noche, casi negro)
          vec3 glassC = mix(vec3(0.2, 0.24, 0.29), vec3(0.03, 0.035, 0.045), clamp(uRatio * 5.0, 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, glassC, win * mix(1.0, 0.85, on));
          winR = win * (1.0 - on);
        }`)
      .replace('#include <lights_fragment_begin>', `material.roughness = mix(material.roughness, 0.12, winR);
        #include <lights_fragment_begin>`);
  };
  return m;
}

const pts = (flat: number[]): XZ[] => {
  const out: XZ[] = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i]! / 10, flat[i + 1]! / 10]);
  return out;
};

/** Polígono en planta → forma de three (la y de la forma es −z, por el rotateX de después) */
const shapeOf = (p: XZ[]) => new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)));

function flatPolys(polys: XZ[][], y: number) {
  const geos = polys.filter(p => p.length >= 3).map(p => new THREE.ShapeGeometry(shapeOf(p)).rotateX(-Math.PI / 2).translate(0, y, 0));
  return geos.length ? mergeGeometries(geos) : null;
}

/**
 * Cintas a lo largo de cada vía. Con `caps`, cada extremo lleva un disco del ancho de la vía: OpenStreetMap
 * corta las calles en tramos que se tocan en los cruces y, sin él, cada cruce queda con una muesca.
 */
function ribbons(lines: { p: XZ[]; w: number }[], y: number, caps = false) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const cap = (c: XZ, r: number) => {
    const base = pos.length / 3, n = 14;
    pos.push(c[0], y, c[1]); uv.push(c[0], c[1]);
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2, x = c[0] + Math.cos(a) * r, z = c[1] + Math.sin(a) * r;
      pos.push(x, y, z); uv.push(x, z);
      if (k > 0) idx.push(base, base + k + 1, base + k);
    }
  };
  for (const { p, w } of lines) {
    if (p.length < 2) continue;
    if (caps) { cap(p[0]!, w / 2); cap(p[p.length - 1]!, w / 2); }
    const { left, right } = ribbon(p, w);
    const base = pos.length / 3;
    let along = 0;
    for (let i = 0; i < p.length; i++) {
      if (i > 0) along += Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]);
      pos.push(left[i]![0], y, left[i]![1], right[i]![0], y, right[i]![1]);
      uv.push(0, along, w, along);
    }
    idx.push(...ribbonIndices(p.length, base));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Marcas de los cruces: paso de cebra al llegar a cada cruce (pasada la acera de la otra calle), línea de
 * detención en el carril que llega y, en las calles anchas, una flecha por carril. Un cruce es donde el
 * extremo de una calle cae sobre otra; si solo empalma con la continuación de sí misma (otro tramo casi
 * en línea), no es cruce. Las glorietas (tramos cerrados) no llevan cebra en el anillo.
 */
function junctionMarks(calles: { p: XZ[]; w: number }[]) {
  const strips: { p: XZ[]; w: number }[] = [];
  const arrowTris: number[] = [];
  const near = (q: XZ, a: XZ, b: XZ) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / L2));
    return { d: Math.hypot(q[0] - a[0] - dx * t, q[1] - a[1] - dz * t), t };
  };
  const dirAt = (p: XZ[], fromEnd: boolean): XZ => {
    const a = fromEnd ? p[p.length - 1]! : p[0]!, b = fromEnd ? p[p.length - 2]! : p[1]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  };
  /** punto a `s` metros del extremo, hacia dentro de la calle, y la dirección ahí (hacia dentro) */
  const walk = (p: XZ[], fromEnd: boolean, s: number): { q: XZ; d: XZ } | null => {
    const pp = fromEnd ? [...p].reverse() : p;
    for (let i = 1; i < pp.length; i++) {
      const a = pp[i - 1]!, b = pp[i]!, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 1e-6) continue;
      if (s <= L) return { q: [a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L], d: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] };
      s -= L;
    }
    return null;
  };
  const closed = (p: XZ[]) => Math.hypot(p[0]![0] - p[p.length - 1]![0], p[0]![1] - p[p.length - 1]![1]) < 1;
  const placed: XZ[] = [], arrowsAt: XZ[] = [];
  const free = (list: XZ[], q: XZ, r: number) => list.every(o => Math.hypot(o[0] - q[0], o[1] - q[1]) > r);
  const lengthOf = (p: XZ[]) => p.reduce((L, q, i) => (i ? L + Math.hypot(q[0] - p[i - 1]![0], q[1] - p[i - 1]![1]) : 0), 0);
  calles.forEach((c, ci) => {
    if (c.w < 6 || c.p.length < 2 || closed(c.p)) return;
    const len = lengthOf(c.p);
    for (const fromEnd of [false, true]) {
      const E = fromEnd ? c.p[c.p.length - 1]! : c.p[0]!, dIn = dirAt(c.p, fromEnd);
      let crossW = 0, isJunction = false, endTouch = 0;
      calles.forEach((o, oi) => {
        if (oi === ci) return;
        for (let i = 1; i < o.p.length; i++) {
          const { d, t } = near(E, o.p[i - 1]!, o.p[i]!);
          if (d > 0.8) continue;
          const atEnd = (i === 1 && t < 0.01) || (i === o.p.length - 1 && t > 0.99);
          if (!atEnd || closed(o.p)) { isJunction = true; crossW = Math.max(crossW, o.w); }
          else {
            endTouch++;
            const od = dirAt(o.p, i !== 1);
            // otro tramo que sale casi en línea recta es la misma calle; si dobla, es una esquina
            if (dIn[0] * od[0] + dIn[1] * od[1] > -0.82) { isJunction = true; crossW = Math.max(crossW, o.w); }
          }
          break;
        }
      });
      if (endTouch >= 2) isJunction = true;
      // solo cruces con otra calle de verdad, en tramos rectos y largos (no los arcos de las glorietas)
      if (!isJunction || crossW < 6) continue;
      const s0 = crossW / 2 + 2.25 + 0.8;
      if (len < s0 + 14) continue;
      const far = walk(c.p, fromEnd, s0 + 12);
      if (!far || dIn[0] * far.d[0] + dIn[1] * far.d[1] < 0.94) continue;
      const at0 = walk(c.p, fromEnd, s0), at1 = walk(c.p, fromEnd, s0 + 3 + 1.2 + 0.4);
      if (!at0 || !at1 || !free(placed, at0.q, 14)) continue;
      placed.push(at0.q);
      const [dx, dz] = at0.d, nx = -dz, nz = dx;
      // cebra: franjas de 50 cm, en el sentido de la calle, cada metro
      for (let o = -c.w / 2 + 0.6; o <= c.w / 2 - 0.5; o += 1) {
        const bx = at0.q[0] + nx * (o + 0.25), bz = at0.q[1] + nz * (o + 0.25);
        strips.push({ w: 0.5, p: [[bx, bz], [bx + dx * 3, bz + dz * 3]] });
      }
      // línea de detención en la mitad que llega al cruce (la de la derecha de quien va hacia él)
      const tdx = -at1.d[0], tdz = -at1.d[1], rx = -tdz, rz = tdx;
      strips.push({ w: 0.4, p: [[at1.q[0] + rx * 0.15, at1.q[1] + rz * 0.15], [at1.q[0] + rx * (c.w / 2 - 0.4), at1.q[1] + rz * (c.w / 2 - 0.4)]] });
      if (c.w < 12 || len < 60) continue;
      const atA = walk(c.p, fromEnd, s0 + 3 + 1.6 + 8);
      if (!atA || !free(arrowsAt, atA.q, 40)) continue;
      arrowsAt.push(atA.q);
      const ux = -atA.d[0], uz = -atA.d[1], vx = -uz, vz = ux; // u: hacia el cruce; v: a la derecha
      const lanes = Math.max(1, Math.floor(c.w / 2 / 3.2)), laneW = c.w / 2 / lanes;
      for (let k = 0; k < lanes; k++) {
        const off = (k + 0.5) * laneW, cx = atA.q[0] + vx * off, cz = atA.q[1] + vz * off;
        const P = (a: number, b: number) => [cx + ux * a + vx * b, 0.125, cz + uz * a + vz * b];
        // flecha recta de 5 m: asta de 15 cm y punta de 1,2 m
        // (orden de vértices para que miren hacia arriba)
        arrowTris.push(...P(-2.5, -0.08), ...P(1.3, 0.08), ...P(1.3, -0.08), ...P(-2.5, -0.08), ...P(-2.5, 0.08), ...P(1.3, 0.08));
        arrowTris.push(...P(1.3, -0.45), ...P(1.3, 0.45), ...P(2.5, 0));
      }
    }
  });
  let arrows: THREE.BufferGeometry | null = null;
  if (arrowTris.length) {
    arrows = new THREE.BufferGeometry();
    arrows.setAttribute('position', new THREE.Float32BufferAttribute(arrowTris, 3));
    arrows.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((arrowTris.length / 3) * 2), 2));
    arrows.setIndex([...Array(arrowTris.length / 3).keys()]);
    arrows.computeVertexNormals();
  }
  return { strips, arrows };
}

/** Materiales del entorno: los de suelo y cubiertas, compartidos (surfaces.ts), más las fachadas con ventanas */
export const CITY_MATS = { ...SURFACES, wall: windowsMaterial(0xffcf8a, 0.22) };

/**
 * Bordillo y rigola a partir de un mapa de la calzada visto desde arriba (CURB_MASK): todas las calzadas
 * dibujadas juntas en blanco y difuminadas, así que el valor 0,5 cae justo en el borde del asfalto y crece
 * hacia dentro. El bordillo sale solo en el borde de la unión de todas las calzadas: donde dos calles se
 * juntan o se solapan no queda ninguna raya suelta por medio (lo que pasaba al pintarlo calle a calle).
 *  - acera y suelo: granito gris de 25 cm por fuera del borde, con su cara en sombra y la arista clara;
 *  - asfalto: rigola de hormigón de 30 cm por dentro, y algo de polvo junto a ella.
 * Lejos (cuando un píxel abarca más que el bordillo) se apaga, para que no salga una banda gris.
 */
export const CURB_MASK = { map: { value: null as THREE.Texture | null }, box: { value: new THREE.Vector4(0, 0, 1, 1) } };

function paintCurbMask(calles: { p: XZ[]; w: number }[]) {
  const half = 460, res = 0.3, size = Math.ceil((2 * half) / res / 4) * 4; // múltiplo de 4: filas alineadas
  const c1 = document.createElement('canvas'); c1.width = c1.height = size;
  const g1 = c1.getContext('2d')!;
  g1.strokeStyle = '#fff'; g1.fillStyle = '#fff'; g1.lineCap = 'round'; g1.lineJoin = 'round';
  const px = (x: number) => (x + half) / res;
  for (const c of calles) {
    if (c.p.length < 2) continue;
    g1.lineWidth = c.w / res;
    g1.beginPath();
    c.p.forEach(([x, z], i) => (i ? g1.lineTo(px(x), px(z)) : g1.moveTo(px(x), px(z))));
    g1.stroke();
  }
  const c2 = document.createElement('canvas'); c2.width = c2.height = size;
  const g2 = c2.getContext('2d')!;
  g2.filter = 'blur(2px)'; // σ = 0,6 m: de 0,5 en el borde a ~0,34 a 25 cm por fuera y ~0,69 a 30 cm por dentro
  g2.drawImage(c1, 0, 0);
  const rgba = g2.getImageData(0, 0, size, size).data, r = new Uint8Array(size * size);
  for (let i = 0; i < r.length; i++) r[i] = rgba[i * 4 + 3]!; // canal alfa: el color, sin premultiplicar, es blanco en todo el difuminado
  const tex = new THREE.DataTexture(r, size, size, THREE.RedFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.unpackAlignment = 1; // un byte por píxel: sin esto las filas se desplazan y el bordillo sale torcido
  tex.needsUpdate = true;
  CURB_MASK.map.value = tex;
  CURB_MASK.box.value.set(-half, -half, size * res, size * res);
}

function curbs(m: THREE.MeshStandardMaterial, kind: 'acera' | 'calzada') {
  const prev = m.onBeforeCompile.bind(m), prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev(sh, r); // el desgaste (surfaces.ts) ya declara vWxz, la posición en planta
    sh.uniforms.uCurbMap = CURB_MASK.map;
    sh.uniforms.uCurbBox = CURB_MASK.box;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uCurbMap; uniform vec4 uCurbBox;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec2 cuv = (vWxz - uCurbBox.xy) / uCurbBox.zw;
        if (all(greaterThan(cuv, vec2(0.0))) && all(lessThan(cuv, vec2(1.0)))) {
          float v = texture2D(uCurbMap, cuv).r;
          float fade = 1.0 - smoothstep(0.08, 0.2, fwidth(v)); // lejos, nada
          ${kind === 'acera' ? `
          if (v > 0.33 && v < 0.52) {
            float d = (0.5 - v) / 0.16 * 0.25; // metros por fuera del borde
            float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            vec3 curb = vec3(0.47, 0.47, 0.455) * (0.85 + 0.3 * luma);
            curb *= mix(0.45, 1.0, smoothstep(0.0, 0.05, d));
            curb *= 1.0 + 0.25 * smoothstep(0.05, 0.08, d) * (1.0 - smoothstep(0.1, 0.14, d));
            curb *= mix(1.0, 0.8, smoothstep(0.21, 0.25, d));
            diffuseColor.rgb = mix(diffuseColor.rgb, curb, fade * smoothstep(0.33, 0.35, v));
          }` : `
          if (v > 0.48 && v < 0.72) {
            float d = (v - 0.5) / 0.19 * 0.3; // metros hacia dentro desde el bordillo
            vec3 rigola = vec3(0.5, 0.5, 0.48) * (0.8 + 0.4 * dot(diffuseColor.rgb, vec3(0.33)));
            vec3 c = mix(rigola, diffuseColor.rgb, smoothstep(0.26, 0.3, d)) * mix(0.7, 1.0, smoothstep(0.0, 0.12, d));
            diffuseColor.rgb = mix(diffuseColor.rgb, c, fade);
          }`}
        }
      }`);
  };
  m.customProgramCacheKey = () => prevKey() + '|bordillo';
}
curbs(SURFACES.sidewalk, 'acera');
curbs(SURFACES.ground, 'acera');
curbs(SURFACES.asphalt, 'calzada');

export function buildCity(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'entorno';

  // Suelo (más allá de los datos, el barrio se funde con la niebla)
  // uv en metros, como el resto de suelos (la textura se repite igual que en la explanada)
  const groundGeo = new THREE.PlaneGeometry(4000, 4000);
  const guv = groundGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < guv.count; i++) guv.setXY(i, guv.getX(i) * 4000, guv.getY(i) * 4000);
  const ground = new THREE.Mesh(groundGeo, CITY_MATS.ground);
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05;
  ground.receiveShadow = true;
  group.add(ground);

  // Explanada pavimentada alrededor del estadio
  const fac = S.facade.setback.value;
  // mismo pavimento que el suelo de alrededor: sin un anillo de otro color rodeando el estadio
  const plaza = new THREE.Mesh(sweep(LOOP, [[fac - 1, 0.03], [fac + 16, 0.03]]), CITY_MATS.ground);
  plaza.receiveShadow = true;
  plaza.name = 'explanada';
  group.add(plaza);

  group.userData.ready = fetch('/data/entorno.json')
    .then(r => r.json() as Promise<Entorno>)
    .then(data => fill(group, data))
    .catch(err => console.warn('Sin entorno de OpenStreetMap:', err));
  return group;
}

function fill(group: THREE.Group, data: Entorno) {
  const rand = rng(1907);
  const add = (g: THREE.BufferGeometry | null, m: THREE.Material, name: string, shadow = true) => {
    if (!g) return undefined;
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.receiveShadow = shadow;
    group.add(mesh);
    return mesh;
  };

  // Zonas: jardines, pistas, piscinas, plazas peatonales
  const byKind = (k: string) => data.areas.filter(a => a.k === k).map(a => pts(a.p));
  add(flatPolys(byKind('verde'), 0.02), CITY_MATS.green, 'jardines');
  add(flatPolys(byKind('peatonal'), 0.05), CITY_MATS.sidewalk, 'plazas');
  add(flatPolys(byKind('pista'), 0.06), CITY_MATS.court, 'pistas');
  add(flatPolys(byKind('agua'), 0.07), CITY_MATS.water, 'piscinas');

  // Calles: calzada, aceras y carril bici, cada una a su altura para que no se pisen
  const lines = (k: string) => data.roads.filter(r => r.k === k).map(r => ({ p: pts(r.p), w: r.w }));
  const calles = lines('calle');
  add(ribbons(calles.map(c => ({ ...c, w: c.w + 4.5 })), 0.08, true), CITY_MATS.sidewalk, 'aceras-calle');
  add(ribbons(calles, 0.1, true), CITY_MATS.asphalt, 'calzadas');
  // sendas y carriles bici: acera gris, por debajo de la calzada (si cruzan una calle no la pintan encima,
  // que es lo que dejaba franjas sueltas atravesando el asfalto)
  add(ribbons([...lines('acera'), ...lines('bici')], 0.07, true), CITY_MATS.sidewalk, 'aceras');

  // Línea discontinua en el eje de las calles anchas
  const dashes: { p: XZ[]; w: number }[] = [];
  for (const c of calles.filter(c => c.w >= 8)) {
    let carry = 0;
    for (let i = 1; i < c.p.length; i++) {
      const a = c.p[i - 1]!, b = c.p[i]!, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let s = carry; s + 3 <= L; s += 9) {
        const t0 = s / L, t1 = (s + 3) / L;
        dashes.push({ w: 0.15, p: [[a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]] });
      }
      carry = (((carry - L) % 9) + 9) % 9;
    }
  }
  paintCurbMask(calles);
  group.userData.calles = calles;
  const cars = buildCars(calles, rand);
  group.add(cars.group);
  group.userData.tick = cars.tick;

  const marks = junctionMarks(calles);
  add(mergeGeometries([ribbons([...dashes, ...marks.strips], 0.12), marks.arrows].filter(Boolean) as THREE.BufferGeometry[]), CITY_MATS.marking, 'marcas', false);

  // Edificios: casas de Heliópolis con teja, y bloques de pisos en tonos ocre y crema
  const WALLS = { casa: [0xf1e8d6, 0xeee1c4, 0xf4efe6, 0xe9d7b5], bloque: [0xd9b98a, 0xe3cfa8, 0xcfa977, 0xece4d4, 0xc49a6c] };
  const tops: Record<'casa' | 'bloque', THREE.BufferGeometry[]> = { casa: [], bloque: [] };
  const walls: THREE.BufferGeometry[] = [];
  const col = new THREE.Color();
  for (const b of data.buildings) {
    const p = pts(b.p);
    if (p.length < 3) continue;
    const g = new THREE.ExtrudeGeometry(shapeOf(p), { depth: b.h, bevelEnabled: false }).rotateX(-Math.PI / 2);
    // grupo 0: tapas (cubierta y suelo); grupo 1: fachadas
    const capCount = g.groups[0]?.count ?? 0;
    const cap = new THREE.BufferGeometry(), wall = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      cap.setAttribute(name, new THREE.BufferAttribute((a.array as Float32Array).slice(0, capCount * 3), 3));
      wall.setAttribute(name, new THREE.BufferAttribute((a.array as Float32Array).slice(capCount * 3), 3));
    }
    const pal = WALLS[b.k];
    col.setHex(pal[Math.floor(rand() * pal.length)]!);
    const n = wall.getAttribute('position').count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3);
    wall.setAttribute('color', new THREE.BufferAttribute(c, 3));
    tops[b.k].push(cap);
    walls.push(wall);
  }
  // Chalés de relleno donde OSM no tiene casas (ver geometry/infill)
  const segs: Segment[] = [];
  for (const r of data.roads) {
    const p = pts(r.p), half = r.k === 'calle' ? r.w / 2 + 2.25 : r.w / 2;
    for (let i = 1; i < p.length; i++) segs.push({ a: p[i - 1]!, b: p[i]!, half });
  }
  const blocked = [...data.buildings.map(b => pts(b.p)), ...data.areas.map(a => pts(a.p))];
  const houses = infillHouses({ roads: segs, blocked, site: (x, z) => (x > -108 && x < 118 && z > -100 && z < 104) || (x > -84 && x < 112 && z > -140 && z < -80), radius: 820, rand }); // fuera del estadio y del anexo (explanada del Fondo)
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
  box.deleteAttribute('uv');
  const hip = new THREE.ConeGeometry(1, 1, 4, 1, true).rotateY(Math.PI / 4).translate(0, 0.5, 0).toNonIndexed();
  hip.deleteAttribute('uv');
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const hs of houses) {
    const hgt = 6.2 + rand() * 1.4;
    q.setFromAxisAngle(up, -hs.yaw);
    const body = box.clone().applyMatrix4(mtx.compose(new THREE.Vector3(hs.x, 0, hs.z), q, new THREE.Vector3(hs.w, hgt, hs.d)));
    const pal = WALLS.casa;
    col.setHex(pal[Math.floor(rand() * pal.length)]!);
    const n = body.getAttribute('position').count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3);
    body.setAttribute('color', new THREE.BufferAttribute(c, 3));
    walls.push(body);
    tops.casa.push(hip.clone().applyMatrix4(mtx.compose(new THREE.Vector3(hs.x, hgt, hs.z), q, new THREE.Vector3((hs.w / Math.SQRT2) * 1.08, 2 + rand() * 0.8, (hs.d / Math.SQRT2) * 1.08))));
  }

  const wallMesh = add(walls.length ? mergeGeometries(walls) : null, CITY_MATS.wall, 'fachadas-barrio');
  const tileMesh = add(tops.casa.length ? planarUV(mergeGeometries(tops.casa)) : null, CITY_MATS.tile, 'tejados');
  const roofMesh = add(tops.bloque.length ? planarUV(mergeGeometries(tops.bloque)) : null, CITY_MATS.flatRoof, 'azoteas');
  for (const m of [wallMesh, tileMesh, roofMesh]) if (m) m.castShadow = true;

  // Árboles: los de OSM y los de las alineaciones de las calles
  const crownGeo = leafCrown(220, 5);
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.25, 1, 5).translate(0, 0.5, 0);
  const crowns = new THREE.InstancedMesh(crownGeo, leafMaterial(), data.trees.length);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1, envMapIntensity: 0.1 }), data.trees.length);
  // las hojas ya son fotos verdes: cada árbol solo las aclara, oscurece o amarillea un poco
  const leaf = [0xffffff, 0xd9e6c8, 0xb8c9a6, 0xf2ead0, 0xc8d8b0];
  data.trees.forEach(([x, z], i) => {
    const r = 2.2 + rand() * 2.2, h = 2.5 + rand() * 2;
    crowns.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x / 10, h + r * 0.8, z / 10), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand() * 6, 0)), new THREE.Vector3(r, r * 0.9, r)));
    crowns.setColorAt(i, col.setHex(leaf[i % leaf.length]!));
    trunks.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x / 10, 0, z / 10), new THREE.Quaternion(), new THREE.Vector3(1, h + r * 0.4, 1)));
  });
  crowns.castShadow = true;
  crowns.name = 'arboles';
  group.add(crowns, trunks);

  // Farolas: puntos cálidos cada 30 m en las calles de verdad
  const lampAt: THREE.Matrix4[] = [];
  for (const c of calles.filter(c => c.w >= 6)) {
    let carry = 15;
    for (let i = 1; i < c.p.length; i++) {
      const a = c.p[i - 1]!, b = c.p[i]!, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.01) continue;
      const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, off = c.w / 2 + 1;
      for (let s = carry; s <= L; s += 30) {
        const t = s / L;
        lampAt.push(new THREE.Matrix4().makeTranslation(a[0] + (b[0] - a[0]) * t + nx * off, 8, a[1] + (b[1] - a[1]) * t + nz * off));
      }
      carry = (((carry - L) % 30) + 30) % 30;
    }
  }
  // Cada farola: báculo oscuro de 8 m y una luminaria plana que brilla por abajo. La luz que echan al suelo
  // y a las fachadas va aparte (streetLight.ts): aquí solo el aparato.
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.11, 8, 6).translate(0, -4, 0), new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.6, metalness: 0.5 }), lampAt.length);
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.12, 0.32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc489).multiplyScalar(3) }), lampAt.length);
  lampAt.forEach((m, i) => { poles.setMatrixAt(i, m); heads.setMatrixAt(i, m); });
  heads.name = 'farolas';
  group.add(poles, heads);

  // Mapa de luz: charcos bajo las farolas y el resplandor de la fachada del estadio sobre la explanada
  const fac = S.facade.setback.value;
  paintStreetLight(
    lampAt.map(m => [m.elements[12], m.elements[14]] as [number, number]),
    [
      { path: LOOP.map(l => loopPoint(l, fac + 6)), width: 22, strength: 0.55 },
      { path: LOOP.map(l => loopPoint(l, fac + 22)), width: 30, strength: 0.18 },
    ],
  );
  applyStreetLight(group);
}

/** Ventanas encendidas y farolas según el ambiente: 0 de día, 1 de noche */
export function setCityNight(group: THREE.Group, k: number) {
  const wall = CITY_MATS.wall;
  (wall.userData.uRatio as { value: number }).value = (wall.userData.litRatio as number) * k;
  const lamps = group.getObjectByName('farolas');
  if (lamps) lamps.visible = k > 0.2;
}
