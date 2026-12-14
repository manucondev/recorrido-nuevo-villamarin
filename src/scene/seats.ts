import * as THREE from 'three';
import { seatShell } from '../geometry/seatShell';
import type { Seats } from '../seats/generate';
import { addZoneAttributes, patchZoneShader } from './zoneHighlight';

export const SEAT_GREEN = new THREE.Color(0x00954c);
const HOVER = new THREE.Color(0xffffff);
const SELECTED = new THREE.Color(0xf2c614);

/** Radio alrededor de la cámara con el asiento detallado; más allá, la silueta simple */
const NEAR_RADIUS = 20, NEAR_MAX = 4000;

/** Material del asiento: plástico con el color de cada asiento y soporte metálico (atributo aPlastic) */
function seatMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPlastic; varying float vPlastic;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlastic = aPlastic;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPlastic;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(vec3(0.22, 0.23, 0.25), diffuseColor.rgb, vPlastic);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.35, roughnessFactor, vPlastic);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(0.85, metalnessFactor, vPlastic);`);
    patchZoneShader(sh);
  };
  return m;
}

export interface SeatLayer {
  /** Siluetas de todos los asientos (lejos) */
  mesh: THREE.InstancedMesh;
  /** Asientos detallados alrededor de la cámara */
  near: THREE.InstancedMesh;
  /** Recalcula qué asientos se ven en detalle (barato si la cámara apenas se ha movido) */
  update(camera: THREE.Camera): void;
  /** Índice del asiento bajo el rayo, o -1 */
  /** maxT: distancia hasta la primera pieza del estadio que tapa (no se elige lo que hay detrás) */
  pick(ray: THREE.Raycaster, maxT?: number): number;
  hover(i: number): void;
  select(i: number): void;
}

/** occlusion: luz que llega a cada asiento (0,4–1), ver geometry/occlusion */
export function buildSeats(seats: Seats, occlusion?: Float32Array, zones?: { zone: Float32Array; sector: Float32Array }): SeatLayer {
  const mesh = new THREE.InstancedMesh(seatShell('far'), seatMaterial(), seats.count);
  const near = new THREE.InstancedMesh(seatShell('near'), seatMaterial(), NEAR_MAX);
  // zona y sector de cada copia (resaltado al pasar el puntero)
  const farZ = addZoneAttributes(mesh.geometry, seats.count), nearZ = addZoneAttributes(near.geometry, NEAR_MAX);
  if (zones) { farZ.zone.array.set(zones.zone); farZ.sector.array.set(zones.sector); }
  near.name = 'asientos-cerca';
  near.count = 0;
  near.frustumCulled = false;
  const tmp = new THREE.Color();
  mesh.name = 'asientos';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const matrices: THREE.Matrix4[] = [];
  for (let i = 0; i < seats.count; i++) {
    q.setFromAxisAngle(up, seats.yaw[i]!);
    p.set(seats.x[i]!, seats.y[i]!, seats.z[i]!);
    matrices.push(m.compose(p, q, one).clone());
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, tmp.copy(SEAT_GREEN).multiplyScalar(occlusion?.[i] ?? 1));
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();

  // Rejilla en planta de 4 m para elegir asiento sin recorrer los 60.000
  const CELL = 4;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < seats.count; i++) {
    const key = `${Math.floor(seats.x[i]! / CELL)},${Math.floor(seats.z[i]! / CELL)}`;
    let list = grid.get(key);
    if (!list) grid.set(key, (list = []));
    list.push(i);
  }

  let hovered = -1, selected = -1;
  const base = (i: number) => tmp.copy(SEAT_GREEN).multiplyScalar(occlusion?.[i] ?? 1);
  const colorOf = (i: number) => (i === selected ? SELECTED : i === hovered ? HOVER : base(i));
  const slotOf = new Map<number, number>();
  const paint = (i: number) => {
    if (i < 0) return;
    mesh.setColorAt(i, colorOf(i));
    mesh.instanceColor!.needsUpdate = true;
    const k = slotOf.get(i);
    if (k !== undefined) { near.setColorAt(k, colorOf(i)); near.instanceColor!.needsUpdate = true; }
  };

  // Nivel cercano: los asientos más cercanos a la cámara pasan a un InstancedMesh detallado y su silueta
  // lejana se esconde (matriz a cero), igual que con el público. Así cualquier pasada (sombras,
  // normales de la oclusión ambiental) ve exactamente lo mismo que la imagen.
  const last = new THREE.Vector3(0, 1e6, 0), cam = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const update = (camera: THREE.Camera) => {
    camera.getWorldPosition(cam);
    if (cam.distanceToSquared(last) < 1) return;
    last.copy(cam);
    for (const i of slotOf.keys()) mesh.setMatrixAt(i, matrices[i]!);
    slotOf.clear();
    const R = NEAR_RADIUS, r2 = R * R;
    const found: [number, number][] = [];
    const cx = Math.floor(cam.x / CELL), cz = Math.floor(cam.z / CELL), span = Math.ceil(R / CELL);
    for (let gx = cx - span; gx <= cx + span; gx++) for (let gz = cz - span; gz <= cz + span; gz++) {
      for (const i of grid.get(`${gx},${gz}`) ?? []) {
        const dx = seats.x[i]! - cam.x, dy = seats.y[i]! - cam.y, dz = seats.z[i]! - cam.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 <= r2) found.push([d2, i]);
      }
    }
    found.sort((a, b) => a[0] - b[0]);
    const k = Math.min(found.length, NEAR_MAX);
    for (let n = 0; n < k; n++) {
      const i = found[n]![1];
      near.setMatrixAt(n, matrices[i]!);
      mesh.setMatrixAt(i, zero);
      near.setColorAt(n, colorOf(i));
      if (zones) { nearZ.zone.setX(n, zones.zone[i]!); nearZ.sector.setX(n, zones.sector[i]!); }
      slotOf.set(i, n);
    }
    near.count = k;
    near.instanceMatrix.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    if (near.instanceColor) near.instanceColor.needsUpdate = true;
    nearZ.zone.needsUpdate = nearZ.sector.needsUpdate = true;
  };

  /**
   * Recorre el rayo en pasos de 0,25 m y se queda con el primer asiento cuyo centro (a media altura)
   * quede a menos de 0,35 m. Mucho más rápido que el raycast por triángulos de 60.000 instancias.
   */
  const pick = (ray: THREE.Raycaster, maxT = Infinity) => {
    const o = ray.ray.origin, dir = ray.ray.direction;
    // Saltamos hasta cerca del cuenco: plano y = 60 si venimos de arriba
    let t0 = 0;
    if (o.y > 60 && dir.y < 0) t0 = (o.y - 60) / -dir.y;
    const pt = new THREE.Vector3();
    for (let t = t0; t < Math.min(t0 + 900, maxT + 0.6); t += 0.25) {
      pt.copy(dir).multiplyScalar(t).add(o);
      if (pt.y < -1) break;
      const list = grid.get(`${Math.floor(pt.x / CELL)},${Math.floor(pt.z / CELL)}`);
      if (!list) continue;
      let best = -1, bestD = 0.35 * 0.35;
      for (const i of list) {
        const dx = seats.x[i]! - pt.x, dy = seats.y[i]! + 0.5 - pt.y, dz = seats.z[i]! - pt.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD) { bestD = d2; best = i; }
      }
      if (best >= 0) return best;
    }
    return -1;
  };

  return {
    mesh,
    near,
    update,
    pick,
    hover(i) { const prev = hovered; hovered = i; paint(prev); paint(i); },
    select(i) { const prev = selected; selected = i; paint(prev); paint(i); },
  };
}
