import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STREET_LIGHT } from './streetLight';

/**
 * Coches del barrio: aparcados en cordón a los dos lados de las calles normales y circulando por las
 * avenidas anchas (por la derecha, cada carril a su velocidad, sin adelantarse). Un turismo de 4,3 m
 * hecho con su perfil lateral extruido y redondeado (capó, parabrisas, techo, maletero), ruedas que asoman
 * bajo la carrocería, lunas oscuras y faros. Todos son una sola malla por grupo; el color y si va en marcha
 * los pone cada instancia. De noche los que circulan llevan los faros y los pilotos encendidos.
 */
type XZ = [number, number];
const PART = { body: 0, glass: 1, wheel: 2, head: 3, tail: 4 } as const;

function tag(g: THREE.BufferGeometry, part: number) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  g.setAttribute('part', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count).fill(part), 1));
  return g;
}

function carGeometry() {
  // perfil lateral: x a lo largo (morro en +x), y altura
  const prof: [number, number][] = [
    [-2.08, 0.3], [2.02, 0.3], [2.12, 0.42], [2.13, 0.62], [2.02, 0.77], [1.6, 0.86], [1.0, 0.93], [0.82, 0.97],
    [0.3, 1.33], [0.05, 1.41], [-0.9, 1.43], [-1.4, 1.37], [-1.82, 1.14], [-2.08, 0.98], [-2.15, 0.78], [-2.14, 0.45],
  ];
  const shape = new THREE.Shape(prof.map(([x, y]) => new THREE.Vector2(x, y)));
  const body = new THREE.ExtrudeGeometry(shape, { depth: 1.5, bevelEnabled: true, bevelThickness: 0.13, bevelSize: 0.06, bevelSegments: 3, curveSegments: 1 })
    .translate(0, 0, -0.75);
  body.computeVertexNormals();
  const wheel = (x: number, z: number) => new THREE.CylinderGeometry(0.31, 0.31, 0.22, 12, 1).rotateX(Math.PI / 2).translate(x, 0.31, z);
  const lamp = (x: number, z: number) => new THREE.BoxGeometry(0.06, 0.11, 0.34).translate(x, 0.7, z);
  return mergeGeometries([
    tag(body, PART.body),
    ...[[1.3, 0.8], [1.3, -0.8], [-1.34, 0.8], [-1.34, -0.8]].map(([x, z]) => tag(wheel(x!, z!), PART.wheel)),
    tag(lamp(2.1, 0.55), PART.head), tag(lamp(2.1, -0.55), PART.head),
    tag(lamp(-2.17, 0.58), PART.tail), tag(lamp(-2.17, -0.58), PART.tail),
  ])!;
}

// colores reales de un aparcamiento español: mucho blanco, gris y negro, algo de azul y rojo
/** radio (m) alrededor del centro del campo con coches aparcados */
const PARK_RADIUS = 330;

const PAINT = [0xf2f2f0, 0xf2f2f0, 0xe9e9e6, 0xb9bcc0, 0xa3a7ab, 0x6c7075, 0x3b3e42, 0x16181b, 0x16181b, 0x1f2f4f, 0x5a6f86, 0x8e1c1c, 0xc8beac, 0x40513f];

function carMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.35, envMapIntensity: 0.9 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uNight = STREET_LIGHT.on;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float part; attribute vec3 aPaint; attribute float aMoving; varying float vPart; varying vec3 vPaint; varying float vMoving; varying float vY; varying float vNy;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = part; vPaint = aPaint; vMoving = aMoving; vY = position.y; vNy = normal.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight; varying float vPart; varying vec3 vPaint; varying float vMoving; varying float vY; varying float vNy;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      // lunas: lo que queda por encima de la línea de cintura y no es el techo
      bool glass = vPart < 0.5 && vY > 0.99 && vY < 1.39 && vNy < 0.9;
      float carRough = 0.32, carMetal = 0.45;
      if (vPart < 0.5) {
        diffuseColor.rgb = glass ? vec3(0.015, 0.018, 0.022) : vPaint;
        // bajos y paragolpes oscuros, como el plástico negro de verdad
        if (vY < 0.42) diffuseColor.rgb = vec3(0.06);
        if (glass) { carRough = 0.22; carMetal = 0.0; }
        if (vY < 0.42) { carRough = 0.8; carMetal = 0.0; }
      } else if (vPart < 2.5) { diffuseColor.rgb = vec3(0.035); carRough = 0.9; carMetal = 0.0; }
      else if (vPart < 3.5) { diffuseColor.rgb = vec3(0.85, 0.86, 0.85); carRough = 0.1; carMetal = 0.0; }
      else { diffuseColor.rgb = vec3(0.45, 0.04, 0.03); carRough = 0.2; carMetal = 0.0; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = carRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = carMetal;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float lit = vMoving * uNight;
      if (vPart > 2.5 && vPart < 3.5) totalEmissiveRadiance += vec3(1.0, 0.95, 0.85) * 4.0 * lit;
      if (vPart > 3.5) totalEmissiveRadiance += vec3(1.0, 0.05, 0.02) * (0.25 * vMoving + 2.2 * lit);`);
  };
  m.customProgramCacheKey = () => 'coches';
  return m;
}

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, moving: boolean, rand: () => number, name: string) {
  const g = geo.clone();
  const paint = new Float32Array(n * 3), mov = new Float32Array(n).fill(moving ? 1 : 0), c = new THREE.Color();
  for (let i = 0; i < n; i++) c.setHex(PAINT[Math.floor(rand() * PAINT.length)]!).multiplyScalar(0.9 + rand() * 0.15).toArray(paint, i * 3);
  g.setAttribute('aPaint', new THREE.InstancedBufferAttribute(paint, 3));
  g.setAttribute('aMoving', new THREE.InstancedBufferAttribute(mov, 1));
  const mesh = new THREE.InstancedMesh(g, mat, n);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = name;
  return mesh;
}

interface Path { p: XZ[]; cum: number[]; len: number }
const pathOf = (p: XZ[]): Path => {
  const cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1]! + Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]));
  return { p, cum, len: cum.at(-1)! };
};
/** punto y dirección a `s` metros del principio */
function sample(path: Path, s: number, out: { x: number; z: number; dx: number; dz: number }) {
  let i = 1;
  while (i < path.p.length - 1 && path.cum[i]! < s) i++;
  const a = path.p[i - 1]!, b = path.p[i]!, L = path.cum[i]! - path.cum[i - 1]! || 1, t = (s - path.cum[i - 1]!) / L;
  out.dx = (b[0] - a[0]) / L; out.dz = (b[1] - a[1]) / L;
  out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t;
  return out;
}

export function buildCars(calles: { p: XZ[]; w: number }[], rand: () => number) {
  const geo = carGeometry(), mat = carMaterial();
  const group = new THREE.Group();
  group.name = 'coches';
  const closed = (p: XZ[]) => Math.hypot(p[0]![0] - p.at(-1)![0], p[0]![1] - p.at(-1)![1]) < 1;
  const o = { x: 0, z: 0, dx: 0, dz: 0 };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const place = (x: number, z: number, dx: number, dz: number) => m4.compose(v.set(x, 0.1, z), q.setFromAxisAngle(up, Math.atan2(-dz, dx)), one);

  // Aparcados: en cordón, a 1 m del bordillo, lejos de los cruces y solo en tramos rectos
  const parked: THREE.Matrix4[] = [];
  for (const c of calles) {
    if (c.w < 4.5 || c.w >= 12 || c.p.length < 2 || closed(c.p)) continue;
    const path = pathOf(c.p);
    if (path.len < 40) continue;
    const sides = c.w < 6 ? [1] : [1, -1];
    for (const side of sides) {
      for (let s = 14 + rand() * 4; s < path.len - 14; s += 5.4 + rand() * 1.4) {
        if (rand() < 0.3) continue; // huecos libres
        sample(path, s, o);
        // solo alrededor del estadio: más lejos no se distinguen y cuestan lo mismo de dibujar
        if (Math.hypot(o.x, o.z) > PARK_RADIUS) continue;
        const ahead = sample(path, Math.min(path.len, s + 3), { x: 0, z: 0, dx: 0, dz: 0 });
        if (ahead.dx * o.dx + ahead.dz * o.dz < 0.985) continue; // curva: ahí no se aparca
        const off = c.w / 2 - 1.05, nx = -o.dz * side, nz = o.dx * side;
        // a la derecha del sentido de la marcha mira hacia delante; a la izquierda, al revés
        const fx = side > 0 ? o.dx : -o.dx, fz = side > 0 ? o.dz : -o.dz;
        const jitter = (rand() - 0.5) * 0.15;
        parked.push(place(o.x + nx * (off + jitter), o.z + nz * (off + jitter), fx, fz).clone());
      }
    }
  }
  if (parked.length) {
    const mesh = instanced(geo, mat, parked.length, false, rand, 'coches-aparcados');
    parked.forEach((m, i) => mesh.setMatrixAt(i, m));
    group.add(mesh);
  }

  // Circulando: avenidas de 12 m o más, un carril por sentido, por la derecha
  const lanes: { path: Path; dir: 1 | -1; off: number; speed: number; cars: number[] }[] = [];
  for (const c of calles) {
    if (c.w < 12 || c.p.length < 2 || closed(c.p)) continue;
    const path = pathOf(c.p);
    if (path.len < 80) continue;
    for (const dir of [1, -1] as const) {
      const n = Math.max(1, Math.floor((path.len / 55) * (0.6 + rand() * 0.6)));
      const gap = path.len / n, cars: number[] = [];
      for (let k = 0; k < n; k++) cars.push(k * gap + rand() * gap * 0.5);
      lanes.push({ path, dir, off: c.w / 4, speed: 9 + rand() * 4, cars });
    }
  }
  const total = lanes.reduce((n, l) => n + l.cars.length, 0);
  let tick = (_dt: number) => {};
  if (total) {
    const mesh = instanced(geo, mat, total, true, rand, 'coches-circulando');
    mesh.frustumCulled = false; // se mueven: la caja de la primera colocación no vale
    group.add(mesh);
    tick = (dt: number) => {
      let i = 0;
      for (const l of lanes) {
        for (let k = 0; k < l.cars.length; k++) {
          let s = l.cars[k]! + l.speed * dt;
          if (s > l.path.len) s -= l.path.len; // al acabar la avenida vuelve a entrar por el otro extremo
          l.cars[k] = s;
          sample(l.path, l.dir > 0 ? s : l.path.len - s, o);
          const dx = o.dx * l.dir, dz = o.dz * l.dir;
          // derecha del sentido de la marcha: (−dz, dx)
          mesh.setMatrixAt(i++, place(o.x - dz * l.off, o.z + dx * l.off, dx, dz));
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
    tick(0);
  }
  return { group, tick };
}
