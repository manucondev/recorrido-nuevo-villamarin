import * as THREE from 'three';
import type { Seats } from '../seats/generate';

/**
 * Banderas verdiblancas ondeando en la grada de animación (Gol Sur, grada baja), solo con público.
 * Una malla instanciada: mástil y paño en la misma geometría (atributo aCloth = 0 en el mástil, 0…1 a lo
 * largo del paño). El vértice ondula el paño y el aficionado la mueve de lado a lado.
 * Casi todas lisas, verdes o blancas; alguna verdiblanca (franjas verde-blanco-verde o a rayas).
 */
const W = 1.7, H = 1.05, POLE = 2.6;

function flagGeometry() {
  const cloth = new THREE.PlaneGeometry(W, H, 14, 6).translate(W / 2, POLE - H / 2, 0);
  const pole = new THREE.CylinderGeometry(0.018, 0.018, POLE, 5, 1, true).translate(0, POLE / 2, 0).toNonIndexed();
  const c = cloth.toNonIndexed();
  const along = (g: THREE.BufferGeometry, f: (x: number) => number) => {
    const pos = g.getAttribute('position');
    const a = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) a[i] = f(pos.getX(i));
    g.setAttribute('aCloth', new THREE.BufferAttribute(a, 1));
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  };
  along(c, x => Math.max(0.0001, x / W));
  along(pole, () => 0);
  const geo = new THREE.BufferGeometry();
  const merge = (name: string, size: number) => {
    const a = c.getAttribute(name).array as Float32Array, b = pole.getAttribute(name).array as Float32Array;
    const out = new Float32Array(a.length + b.length);
    out.set(a); out.set(b, a.length);
    geo.setAttribute(name, new THREE.BufferAttribute(out, size));
  };
  merge('position', 3); merge('normal', 3); merge('uv', 2); merge('aCloth', 1);
  return geo;
}

export interface FlagLayer {
  mesh: THREE.InstancedMesh;
  /** Pone una bandera cada pocos asientos ocupados de la grada de animación */
  set(occupied: Uint8Array): void;
  update(time: number): void;
}

export function buildFlags(seats: Seats, opts: { stand: number; tier: number; every: number; max: number }): FlagLayer {
  const uTime = { value: 0 };
  const geo = flagGeometry();
  const aStyle = new THREE.InstancedBufferAttribute(new Float32Array(opts.max), 1);
  const aSeed = new THREE.InstancedBufferAttribute(new Float32Array(opts.max), 1);
  geo.setAttribute('aStyle', aStyle);
  geo.setAttribute('aSeed', aSeed);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; attribute float aCloth; attribute float aStyle; attribute float aSeed;
        varying float vCloth; varying float vStyle; varying vec2 vFlagUv;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCloth = aCloth; vStyle = aStyle; vFlagUv = uv;
        // Alguien la ondea: el mástil barre de lado a lado por encima de la cabeza, girando sobre las manos
        // (el origen), y el paño lo sigue con retraso: cuanto más lejos del mástil, más tarde llega, así
        // que se curva y da latigazos en cada cambio de sentido. Ondula más cuanto más deprisa va el mástil.
        float w = 2.6 * (0.85 + aSeed * 0.3), ph = aSeed * 6.2832, k = aCloth;
        float angPole = 0.95 * sin(w * uTime + ph);
        // el paño, colgado del mástil, gira algo menos y con retraso respecto a él
        float angCloth = angPole * (1.0 - 0.25 * k) + 0.95 * (sin(w * uTime + ph - 0.55 * k) - sin(w * uTime + ph)) * 0.8;
        float speed = abs(cos(w * uTime + ph));
        transformed.z += sin(uTime * 9.0 - k * 7.0 + ph) * 0.08 * k * (0.3 + speed);
        transformed.y -= k * k * 0.18 * (1.0 - speed); // en los extremos del barrido el paño cae un poco
        // punto del mástil del que cuelga este vértice (gira con el mástil) + el paño desde ahí (gira con su ángulo)
        vec2 onPole = vec2(-sin(angPole), cos(angPole)) * transformed.y;
        vec2 cloth = vec2(cos(angCloth), sin(angCloth)) * transformed.x;
        transformed.xy = onPole + cloth;
        // y la inclina un poco hacia el campo y hacia atrás
        float tilt = sin(w * uTime * 0.5 + ph) * 0.15;
        transformed.yz = vec2(cos(tilt) * transformed.y - sin(tilt) * transformed.z, sin(tilt) * transformed.y + cos(tilt) * transformed.z);`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        { float w2 = 2.6 * (0.85 + aSeed * 0.3), ph2 = aSeed * 6.2832;
          objectNormal.x += cos(uTime * 9.0 - aCloth * 7.0 + ph2) * 0.5 * aCloth; objectNormal = normalize(objectNormal); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCloth; varying float vStyle; varying vec2 vFlagUv;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 verde = vec3(0.0, 0.30, 0.13), blanco = vec3(0.92, 0.93, 0.9);
        if (vCloth < 0.001) diffuseColor.rgb = vec3(0.55, 0.56, 0.58);
        else if (vStyle < 0.5) diffuseColor.rgb = verde;
        else if (vStyle < 1.5) diffuseColor.rgb = blanco;
        else if (vStyle < 2.5) diffuseColor.rgb = abs(vFlagUv.y - 0.5) < 0.17 ? blanco : verde;
        else diffuseColor.rgb = fract(vFlagUv.x * 4.5) < 0.5 ? verde : blanco;`);
  };
  mat.customProgramCacheKey = () => 'banderas';
  const mesh = new THREE.InstancedMesh(geo, mat, opts.max);
  mesh.name = 'banderas';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  return {
    mesh,
    set(occupied) {
      // reparto por toda la grada: una de cada ~every personas, con algo de azar fijo (no en filas)
      const cand: number[] = [];
      for (let i = 0; i < seats.count; i++) if (seats.stand[i] === opts.stand && seats.tier[i] === opts.tier && occupied[i]) cand.push(i);
      const step = Math.max(opts.every, cand.length / opts.max);
      let n = 0;
      for (let f = 0; n < opts.max; f += step) {
        const h0 = Math.sin(f * 7.31) * 9137.17, jit = h0 - Math.floor(h0);
        const i = cand[Math.floor(f + jit * step * 0.8)];
        if (i === undefined) break;
        const h = Math.sin(i * 12.9898) * 43758.5453, r = h - Math.floor(h);
        // el paño va hacia la derecha del aficionado, que mira al campo
        q.setFromAxisAngle(up, seats.yaw[i]! + (r - 0.5) * 0.5); // el paño de cara al campo; se barre de lado a lado
        p.set(seats.x[i]!, seats.y[i]! + 0.9, seats.z[i]!);
        mesh.setMatrixAt(n, m.compose(p, q, one));
        // ~45 % verdes, ~40 % blancas, ~15 % verdiblancas
        const st = (Math.sin(i * 78.233) * 12345.678) % 1, u = Math.abs(st);
        aStyle.setX(n, u < 0.45 ? 0 : u < 0.85 ? 1 : u < 0.95 ? 2 : 3);
        aSeed.setX(n, r);
        n++;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = aStyle.needsUpdate = aSeed.needsUpdate = true;
    },
    update(time) { uTime.value = time; },
  };
}
