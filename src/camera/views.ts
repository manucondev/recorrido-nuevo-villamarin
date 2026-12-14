import type { Seats } from '../seats/generate';
import { FIELD } from '../geometry/field';

type V3 = [number, number, number];

/** Altura de los ojos de una persona sentada, sobre el peldaño */
export const EYE_HEIGHT = 1.2;

/** Dirección horizontal hacia la que mira el asiento (perpendicular a su fila) */
function facing(s: Seats, i: number): [number, number] {
  return [Math.sin(s.yaw[i]!), Math.cos(s.yaw[i]!)];
}

/**
 * Vista desde el asiento: ojos sobre el asiento y mirada a medio camino entre el frente de la fila y
 * el centro del campo, bajando hasta el césped (como mira alguien que sigue el partido).
 */
export function seatCamera(s: Seats, i: number): { eye: V3; target: V3; facing: [number, number] } {
  const [fx, fz] = facing(s, i);
  const eye: V3 = [s.x[i]! - fx * 0.05, s.y[i]! + EYE_HEIGHT, s.z[i]! - fz * 0.05];
  // Punto del césped al que mira: el centro del campo acercado al frente del asiento
  const cx = -eye[0], cz = -eye[2], dc = Math.hypot(cx, cz);
  let hx = fx + cx / dc, hz = fz + cz / dc;
  const hl = Math.hypot(hx, hz); hx /= hl; hz /= hl;
  // distancia horizontal hasta el centro, recortada para no mirar fuera del área de juego
  let reach = dc * 0.75;
  const limX = FIELD.length / 2 - 2, limZ = FIELD.width / 2 - 2;
  for (let k = 0; k < 20; k++) {
    const gx = eye[0] + hx * reach, gz = eye[2] + hz * reach;
    if (Math.abs(gx) < limX && Math.abs(gz) < limZ) break;
    reach *= 0.9;
  }
  const g: V3 = [eye[0] + hx * reach, 0, eye[2] + hz * reach];
  const d = Math.hypot(g[0] - eye[0], g[1] - eye[1], g[2] - eye[2]);
  // camera-controls gira alrededor del objetivo: lo ponemos a 10 cm para que el giro sea "mirar alrededor"
  const k = 0.1 / d;
  const target: V3 = [eye[0] + (g[0] - eye[0]) * k, eye[1] + (g[1] - eye[1]) * k, eye[2] + (g[2] - eye[2]) * k];
  return { eye, target, facing: [fx, fz] };
}

/** Vista del sector: desde el aire, sobre el campo y delante del asiento, mirándolo de frente */
export function sectorCamera(s: Seats, i: number): { position: V3; target: V3 } {
  const [fx, fz] = facing(s, i);
  const p: V3 = [s.x[i]!, s.y[i]!, s.z[i]!];
  let dist = 62 + p[1] * 0.4;
  const limX = FIELD.length / 2 - 3, limZ = FIELD.width / 2 - 3;
  for (let k = 0; k < 30; k++) {
    if (Math.abs(p[0] + fx * dist) < limX && Math.abs(p[2] + fz * dist) < limZ) break;
    dist *= 1.08; // en las esquinas hay que alejarse más para entrar en el campo
  }
  for (let k = 0; k < 30 && !(Math.abs(p[0] + fx * dist) < limX && Math.abs(p[2] + fz * dist) < limZ); k++) dist *= 0.9;
  const position: V3 = [p[0] + fx * dist, p[1] + 12 + dist * 0.2, p[2] + fz * dist];
  return { position, target: [p[0], p[1] + 1, p[2]] };
}
