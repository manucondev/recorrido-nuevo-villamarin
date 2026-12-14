import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Gente de calle (terrazas del anexo): de pie o sentada, con ropa de diario. Cada figura es una sola malla
 * con una etiqueta por pieza (camiseta, piel, pantalón, pelo, zapatos); los colores los pone cada
 * instancia, así cien personas son una sola llamada de dibujo y no hay dos iguales.
 * Vistas desde 30 m o más: importan la silueta (hombros, cabeza, piernas separadas) y el color, no la cara.
 */
const P = { shirt: 0, skin: 1, pants: 2, hair: 3, shoes: 4 } as const;
type P = (typeof P)[keyof typeof P];

function tagged(g: THREE.BufferGeometry, part: P) {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv');
  g.setAttribute('part', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count).fill(part), 1));
  return g;
}
const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 3, 8);

/** Pieza colocada: rotaciones en X y Z (en radianes) y luego traslación */
function at(g: THREE.BufferGeometry, part: P, x: number, y: number, z: number, rx = 0, rz = 0) {
  return tagged(g.rotateX(rx).rotateZ(rz).translate(x, y, z), part);
}

/** Cabeza con pelo: el pelo es un casquete algo mayor que cubre la nuca */
function head(y: number, z = 0) {
  return [
    at(new THREE.SphereGeometry(0.095, 12, 10).scale(1, 1.2, 1.1), P.skin, 0, y, z),
    at(new THREE.SphereGeometry(0.103, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 1.15, 1.12), P.hair, 0, y + 0.015, z - 0.01, -0.25),
    at(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 8), P.skin, 0, y - 0.13, z),
  ];
}

export function standingPerson(): THREE.BufferGeometry {
  return mergeGeometries([
    at(cap(0.065, 0.72), P.pants, -0.09, 0.45, 0), // piernas
    at(cap(0.065, 0.72), P.pants, 0.09, 0.45, 0),
    at(new THREE.BoxGeometry(0.11, 0.07, 0.26), P.shoes, -0.09, 0.035, 0.04),
    at(new THREE.BoxGeometry(0.11, 0.07, 0.26), P.shoes, 0.09, 0.035, 0.04),
    at(cap(0.17, 0.36).scale(1.05, 1, 0.62), P.shirt, 0, 1.17, 0), // tronco
    at(new THREE.SphereGeometry(0.2, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 0.55), P.shirt, 0, 1.38, 0), // hombros
    at(cap(0.048, 0.5), P.shirt, -0.235, 1.1, 0, 0, 0.06), // brazos colgando
    at(cap(0.048, 0.5), P.shirt, 0.235, 1.1, 0, 0, -0.06),
    at(new THREE.SphereGeometry(0.045, 8, 6), P.skin, -0.25, 0.8, 0), // manos
    at(new THREE.SphereGeometry(0.045, 8, 6), P.skin, 0.25, 0.8, 0),
    ...head(1.62),
  ])!;
}

/** Sentado mirando a +z, con el asiento a 0,45 m y los antebrazos hacia la mesa */
export function seatedPerson(): THREE.BufferGeometry {
  return mergeGeometries([
    at(cap(0.07, 0.34), P.pants, -0.1, 0.5, 0.18, Math.PI / 2), // muslos
    at(cap(0.07, 0.34), P.pants, 0.1, 0.5, 0.18, Math.PI / 2),
    at(cap(0.058, 0.34), P.pants, -0.1, 0.25, 0.38), // espinillas
    at(cap(0.058, 0.34), P.pants, 0.1, 0.25, 0.38),
    at(new THREE.BoxGeometry(0.11, 0.07, 0.26), P.shoes, -0.1, 0.035, 0.44),
    at(new THREE.BoxGeometry(0.11, 0.07, 0.26), P.shoes, 0.1, 0.035, 0.44),
    at(cap(0.17, 0.34).scale(1.05, 1, 0.62), P.shirt, 0, 0.86, 0, -0.08),
    at(new THREE.SphereGeometry(0.2, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 0.55), P.shirt, 0, 1.06, 0.01),
    at(cap(0.048, 0.24), P.shirt, -0.235, 0.92, 0.04, 0.3), // brazos
    at(cap(0.048, 0.24), P.shirt, 0.235, 0.92, 0.04, 0.3),
    at(cap(0.045, 0.22), P.skin, -0.2, 0.76, 0.24, Math.PI / 2 - 0.2), // antebrazos
    at(cap(0.045, 0.22), P.skin, 0.2, 0.76, 0.24, Math.PI / 2 - 0.2),
    ...head(1.3, 0.02),
  ])!;
}

// Ropa de verano en Sevilla y, de vez en cuando, la camiseta del Betis
const SHIRTS = [0xf2f0ea, 0xe9e4d8, 0x1d2a44, 0x2f3b2f, 0x8a2f2f, 0x4f6d8f, 0xc9b28a, 0x111214, 0x6b6f75, 0xd4a2a0, 0x00954c, 0x00954c, 0x3c5a7a, 0xe8d27c];
/** Día de partido: casi la mitad con la camiseta del Betis (verde) o de blanco */
export const MATCH_SHIRTS = [...SHIRTS, 0x00954c, 0x00954c, 0x00954c, 0x00954c, 0x00954c, 0x0b7a43, 0xf4f4f0, 0xf4f4f0];
const PANTS = [0x2b3445, 0x1b1c20, 0x6d6252, 0xc8bba3, 0x394b62, 0x4a4a4c, 0x7d7464, 0xe7e2d6];
const SKIN = [0xe8c4a6, 0xd9a988, 0xc68e6b, 0xa06f4f, 0x7a5038, 0xf0d1b8];
const HAIR = [0x1e1611, 0x3a2a1e, 0x5b412a, 0x8a6a45, 0x2a2622, 0x9c9a94, 0xb89466];

function personMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82, envMapIntensity: 0.25 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float part; attribute vec3 aShirt; attribute vec3 aPants; attribute vec3 aSkin; attribute vec3 aHair;
        varying vec3 vPersonCol;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPersonCol = part < 0.5 ? aShirt : part < 1.5 ? aSkin : part < 2.5 ? aPants : part < 3.5 ? aHair : vec3(0.06);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPersonCol;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vPersonCol;');
  };
  m.customProgramCacheKey = () => 'personas';
  return m;
}

/** Instancias de una figura con ropa al azar (semilla fija: siempre la misma gente) */
export function peopleMesh(geo: THREE.BufferGeometry, matrices: THREE.Matrix4[], seed: number, shirts = SHIRTS) {
  const n = matrices.length;
  const g = geo.clone();
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (a: number[]) => new THREE.Color(a[Math.floor(rnd() * a.length)]!);
  const attrs = { aShirt: new Float32Array(n * 3), aPants: new Float32Array(n * 3), aSkin: new Float32Array(n * 3), aHair: new Float32Array(n * 3) };
  for (let i = 0; i < n; i++) {
    // la ropa clara se ve más clara y la oscura más oscura de lo que el color "medio" sugiere
    const shirt = pick(shirts).multiplyScalar(0.85 + rnd() * 0.25);
    shirt.toArray(attrs.aShirt, i * 3);
    pick(PANTS).toArray(attrs.aPants, i * 3);
    pick(SKIN).toArray(attrs.aSkin, i * 3);
    pick(HAIR).toArray(attrs.aHair, i * 3);
  }
  for (const [k, v] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(v, 3));
  const mesh = new THREE.InstancedMesh(g, personMaterial(), n);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'gente';
  return mesh;
}
