import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Seats } from '../seats/generate';
import { PALETTE, KIT_STRIPES, type Crowd } from '../seats/crowd';
import { addZoneAttributes, patchZoneShader } from './zoneHighlight';

/**
 * Público sentado, en dos niveles de detalle:
 *  - Lejos: cuatro cajas por persona (tronco, cabeza, muslos, espinillas; 48 triángulos) para las
 *    60.000 a la vez.
 *  - Cerca de la cámara (unos 13 m): figura redondeada con hombros y brazos, para que desde tu asiento
 *    las filas de delante no parezcan de bloques. Esas personas se quitan del nivel lejano.
 * Rayas de la camiseta, piel, pelo y pantalón los pinta el sombreador; cada persona se balancea a su ritmo.
 */
type Part = 0 | 1 | 2; // camiseta, cabeza, pantalón

function tag(g: THREE.BufferGeometry, part: Part) {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv');
  g.setAttribute('part', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count).fill(part), 1));
  return g;
}

function blockyPerson(): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, part: Part, rx = 0) =>
    tag(new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), part);
  return mergeGeometries([
    box(0.4, 0.5, 0.22, 0, 0.72, -0.1, 0, -0.08),
    box(0.18, 0.22, 0.2, 0, 1.08, -0.08, 1),
    box(0.36, 0.13, 0.42, 0, 0.52, 0.1, 2),
    box(0.3, 0.44, 0.12, 0, 0.26, 0.3, 2),
  ])!;
}

function detailedPerson(): THREE.BufferGeometry {
  const capsule = (r: number, len: number, _part: Part) => new THREE.CapsuleGeometry(r, len, 3, 8);
  const at = (g: THREE.BufferGeometry, part: Part, x: number, y: number, z: number, rx = 0, rz = 0, sx = 1, sz = 1) =>
    tag(g.scale(sx, 1, sz).rotateX(rx).rotateZ(rz).translate(x, y, z), part);
  return mergeGeometries([
    at(capsule(0.17, 0.26, 0), 0, 0, 0.74, -0.1, -0.08, 0, 1.05, 0.62), // tronco
    at(new THREE.SphereGeometry(0.2, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0, 0.9, -0.1, 0, 0, 1, 0.55), // hombros
    at(new THREE.CylinderGeometry(0.05, 0.055, 0.08, 8), 1, 0, 1.0, -0.09), // cuello
    at(new THREE.SphereGeometry(0.093, 14, 12).scale(1, 1.22, 1.1), 1, 0, 1.12, -0.07), // cabeza
    at(capsule(0.05, 0.24, 0), 0, -0.2, 0.8, -0.06, 0.25, 0.12), // brazos
    at(capsule(0.05, 0.24, 0), 0, 0.2, 0.8, -0.06, 0.25, -0.12),
    at(capsule(0.045, 0.22, 0), 0, -0.17, 0.6, 0.1, 1.3), // antebrazos sobre los muslos
    at(capsule(0.045, 0.22, 0), 0, 0.17, 0.6, 0.1, 1.3),
    at(capsule(0.075, 0.3, 2), 2, -0.09, 0.52, 0.1, Math.PI / 2), // muslos
    at(capsule(0.075, 0.3, 2), 2, 0.09, 0.52, 0.1, Math.PI / 2),
    at(capsule(0.06, 0.32, 2), 2, -0.09, 0.27, 0.3, 0.08), // espinillas
    at(capsule(0.06, 0.32, 2), 2, 0.09, 0.27, 0.3, 0.08),
  ])!;
}

function crowdMaterial(uTime: { value: number }, uHover: { value: number }) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime;
    sh.uniforms.uHover = uHover;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float part; attribute vec3 aShirt; attribute float aKind; attribute float aOcc; attribute float aSeat;
        uniform float uTime; uniform float uHover;
        varying float vPart; varying vec3 vShirt; varying float vKind; varying float vOcc; varying vec3 vLocal; varying float vSeed; varying float vHover;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPart = part; vShirt = aShirt; vKind = aKind; vOcc = aOcc; vLocal = position;
        vSeed = fract(sin(aSeat * 12.9898) * 43758.5453);
        vHover = abs(aSeat - uHover) < 0.5 ? 1.0 : 0.0;
        // balanceo: el cuerpo pivota en la cadera, la cabeza algo más
        float sway = sin(uTime * (0.8 + vSeed * 0.9) + vSeed * 6.2832) * 0.025;
        float lift = max(0.0, position.y - 0.45);
        transformed.x += sway * lift * (part == 2.0 ? 0.0 : 1.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vPart; varying vec3 vShirt; varying float vKind; varying float vOcc; varying vec3 vLocal; varying float vSeed; varying float vHover;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 c = vShirt;
        if (vPart < 0.5) {
          if (vKind > 0.5) c = fract(vLocal.x * 12.0 + 0.25) < 0.5 ? vec3(0.0, 0.30, 0.07) : vec3(0.86, 0.86, 0.84);
        } else if (vPart < 1.5) {
          float t = fract(vSeed * 7.31);
          vec3 skin = t < 0.35 ? vec3(0.80, 0.58, 0.45) : t < 0.7 ? vec3(0.66, 0.45, 0.32) : t < 0.88 ? vec3(0.45, 0.30, 0.20) : vec3(0.27, 0.17, 0.11);
          float h = fract(vSeed * 3.17);
          vec3 hair = h < 0.45 ? vec3(0.06, 0.04, 0.03) : h < 0.75 ? vec3(0.20, 0.12, 0.06) : h < 0.9 ? vec3(0.45, 0.42, 0.40) : vec3(0.55, 0.40, 0.18);
          // pelo: arriba y toda la nuca (es lo que se ve desde el asiento de detrás); borde irregular y mechones
          float bald = step(0.93, fract(vSeed * 9.7));
          float longH = fract(vSeed * 4.91);
          float edge = sin(vLocal.x * 70.0 + vSeed * 20.0) * 0.008;
          float hairMask = max(step(1.135 + edge, vLocal.y), step(vLocal.z, -0.085 + edge) * step(1.03 - longH * 0.05, vLocal.y));
          float strands = 0.8 + 0.35 * fract(sin(floor(vLocal.x * 260.0) * 91.7 + floor(vLocal.y * 60.0) * 13.1) * 4375.5);
          c = mix(skin, hair * strands, hairMask * (1.0 - bald));
        } else {
          float p = fract(vSeed * 5.13);
          c = p < 0.5 ? vec3(0.08, 0.10, 0.16) : p < 0.8 ? vec3(0.06, 0.06, 0.07) : vec3(0.35, 0.33, 0.30);
        }
        diffuseColor.rgb = mix(c * vOcc, vec3(1.0), vHover * 0.75);`);
    patchZoneShader(sh);
  };
  return mat;
}

export interface CrowdLayer {
  group: THREE.Group;
  set(crowd: Crowd, occlusion: Float32Array): void;
  /** Persona que no se dibuja (la del asiento desde el que se mira) */
  hide(i: number): void;
  hover(i: number): void;
  update(time: number, camera: THREE.Camera): void;
}

const NEAR_RADIUS = 13, NEAR_MAX = 900;

export function buildCrowd3D(seats: Seats, zones?: { zone: Float32Array; sector: Float32Array }): CrowdLayer {
  const uTime = { value: 0 }, uHover = { value: -1 };
  const mat = crowdMaterial(uTime, uHover);

  const make = (geo: THREE.BufferGeometry, n: number) => {
    const attrs = {
      aShirt: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3),
      aKind: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
      aOcc: new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1),
      aSeat: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
    };
    for (const [k, a] of Object.entries(attrs)) geo.setAttribute(k, a);
    const z = addZoneAttributes(geo, n);
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    return { mesh, ...attrs, aZone: z.zone, aSector: z.sector };
  };
  const far = make(blockyPerson(), seats.count);
  far.mesh.name = 'publico';
  const near = make(detailedPerson(), NEAR_MAX);
  near.mesh.name = 'publico-cerca';
  near.mesh.count = 0;
  for (let i = 0; i < seats.count; i++) far.aSeat.setX(i, i);
  if (zones) { far.aZone.array.set(zones.zone); far.aSector.array.set(zones.sector); }

  const group = new THREE.Group();
  group.add(far.mesh, near.mesh);

  const place = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  let occupied: Uint8Array = new Uint8Array(seats.count), hidden = -1;
  const isNear = new Uint8Array(seats.count);
  const seatMatrix = (i: number) => {
    q.setFromAxisAngle(up, seats.yaw[i]!);
    p.set(seats.x[i]!, seats.y[i]!, seats.z[i]!);
    return place.compose(p, q, one);
  };
  const farMatrix = (i: number) => (!occupied[i] || i === hidden || isNear[i] ? zero : seatMatrix(i));
  const color = new THREE.Color();
  let shirts: Uint8Array = new Uint8Array(seats.count), occ: Float32Array = new Float32Array(seats.count);

  // --- nivel cercano: se recalcula cuando la cámara se mueve más de 1,5 m ---
  const lastPos = new THREE.Vector3(Infinity, 0, 0);
  let nearList: number[] = [];
  function refreshNear(cam: THREE.Vector3, force = false) {
    if (!force && cam.distanceToSquared(lastPos) < 1.5 * 1.5) return;
    lastPos.copy(cam);
    const found: [number, number][] = [];
    const r2 = NEAR_RADIUS * NEAR_RADIUS;
    for (let i = 0; i < seats.count; i++) {
      if (!occupied[i]) continue;
      const dx = seats.x[i]! - cam.x, dy = seats.y[i]! - cam.y, dz = seats.z[i]! - cam.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < r2) found.push([d2, i]);
    }
    found.sort((a, b) => a[0] - b[0]);
    const next = found.slice(0, NEAR_MAX).map(f => f[1]);
    for (const i of nearList) isNear[i] = 0;
    for (const i of next) isNear[i] = 1;
    for (const i of nearList) far.mesh.setMatrixAt(i, farMatrix(i));
    for (const i of next) far.mesh.setMatrixAt(i, farMatrix(i));
    far.mesh.instanceMatrix.needsUpdate = true;
    nearList = next;
    writeNear();
  }
  function writeNear() {
    nearList.forEach((i, k) => {
      near.mesh.setMatrixAt(k, i === hidden ? zero : seatMatrix(i));
      color.setHex(PALETTE[shirts[i]!]!);
      near.aShirt.setXYZ(k, color.r, color.g, color.b);
      near.aKind.setX(k, shirts[i] === KIT_STRIPES ? 1 : 0);
      near.aOcc.setX(k, occ[i]!);
      near.aSeat.setX(k, i);
      if (zones) { near.aZone.setX(k, zones.zone[i]!); near.aSector.setX(k, zones.sector[i]!); }
    });
    near.aZone.needsUpdate = near.aSector.needsUpdate = true;
    near.mesh.count = nearList.length;
    near.mesh.instanceMatrix.needsUpdate = true;
    near.aShirt.needsUpdate = near.aKind.needsUpdate = near.aOcc.needsUpdate = near.aSeat.needsUpdate = true;
  }

  return {
    group,
    set(crowd, occlusion) {
      occupied = crowd.occupied; shirts = crowd.shirt; occ = occlusion;
      for (let i = 0; i < seats.count; i++) {
        far.mesh.setMatrixAt(i, farMatrix(i));
        color.setHex(PALETTE[crowd.shirt[i]!]!);
        far.aShirt.setXYZ(i, color.r, color.g, color.b);
        far.aKind.setX(i, crowd.shirt[i] === KIT_STRIPES ? 1 : 0);
        far.aOcc.setX(i, occlusion[i]!);
      }
      far.mesh.instanceMatrix.needsUpdate = true;
      far.aShirt.needsUpdate = far.aKind.needsUpdate = far.aOcc.needsUpdate = far.aSeat.needsUpdate = true;
      refreshNear(lastPos.x === Infinity ? new THREE.Vector3(1e6, 0, 0) : lastPos.clone(), true);
    },
    hide(i) {
      const prev = hidden;
      hidden = i;
      if (prev >= 0) far.mesh.setMatrixAt(prev, farMatrix(prev));
      if (i >= 0) far.mesh.setMatrixAt(i, farMatrix(i));
      far.mesh.instanceMatrix.needsUpdate = true;
      writeNear();
    },
    hover(i) { uHover.value = i; },
    update(time, camera) {
      uTime.value = time;
      refreshNear(camera.position);
    },
  };
}
