import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loopPoint, type LoopSample } from './loop';

/**
 * Barre un perfil (desplazamiento hacia fuera, altura) a lo largo del contorno cerrado.
 * El orden de los puntos del perfil decide hacia dónde mira la cara: de dentro afuera o de abajo
 * arriba, la cara mira al campo o al cielo.
 *
 * UV: u = metros recorridos a lo largo del contorno (a la distancia de cada punto), v = metros a lo
 * largo del perfil. Así las texturas se repiten por metro sin estirarse.
 */

/**
 * Como `sweep`, pero cada tramo del perfil lleva sus propios vértices (aristas vivas, como los
 * peldaños) y su color. Devuelve una sola geometría con atributo `color`.
 */
export function sweepFlat(loop: LoopSample[], profile: Profile, color: (segment: number) => THREE.Color, uRefOffset?: number, skip?: (sample: number, segment: number) => boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const at = typeof profile === 'function' ? profile : () => profile;
  for (let j = 0; j < at(0).length - 1; j++) {
    const g = sweep(loop, i => [at(i)[j]!, at(i)[j + 1]!], uRefOffset, skip && (i => skip(i, j)));
    const c = color(j), n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  if (!merged) throw new Error('sweepFlat: no se pudieron unir los tramos');
  return merged;
}
/**
 * Perfil fijo, o uno por muestra del contorno (sección que cambia a lo largo del estadio, como la zona
 * premium). Todos los perfiles deben tener el mismo número de puntos.
 */
export type Profile = [number, number][] | ((sample: number) => [number, number][]);

/** `skip(i)`: el tramo entre las muestras i e i+1 no se genera (huecos: vomitorios, túnel) */
export function sweep(loop: LoopSample[], profile: Profile, uRefOffset?: number, skip?: (sample: number) => boolean): THREE.BufferGeometry {
  const ring = loop.length + 1; // la última columna repite la primera para cerrar la UV
  const at = typeof profile === 'function' ? (i: number) => profile(i % loop.length) : () => profile;
  const P = at(0).length;
  const pos = new Float32Array(ring * P * 3);
  const uv = new Float32Array(ring * P * 2);

  // v: metros a lo largo del perfil, por columna (el perfil puede cambiar de una muestra a otra)
  const vAt = (i: number, j: number) => {
    const pr = at(i);
    let v = 0;
    for (let k = 1; k <= j; k++) v += Math.hypot(pr[k]![0] - pr[k - 1]![0], pr[k]![1] - pr[k - 1]![1]);
    return v;
  };

  for (let j = 0; j < P; j++) {
    let u = 0, prev: [number, number] | null = null;
    for (let i = 0; i < ring; i++) {
      const [off, h] = at(i)[j]!;
      const p = loopPoint(loop[i % loop.length]!, off);
      // con uRefOffset, u se mide siempre a esa distancia: las líneas radiales (escaleras) cuadran fila a fila
      const q = uRefOffset === undefined ? p : loopPoint(loop[i % loop.length]!, uRefOffset);
      if (prev) u += Math.hypot(q[0] - prev[0], q[1] - prev[1]);
      prev = q;
      const k = i * P + j;
      pos.set([p[0], h, p[1]], k * 3);
      uv.set([u, vAt(i, j)], k * 2);
    }
  }

  const index: number[] = [];
  for (let i = 0; i < ring - 1; i++) {
    if (skip?.(i)) continue;
    for (let j = 0; j < P - 1; j++) {
      const a = i * P + j, b = (i + 1) * P + j, c = a + 1, d = b + 1;
      index.push(a, b, c, b, d, c);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
