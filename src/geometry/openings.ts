import { STADIUM as S } from '../stadium.config';
import { loopPoint, type LoopSample } from './loop';
import { LOOP } from './field';
import { premiumBlend } from './premium';

/**
 * Huecos en las gradas: por donde entra y sale la gente.
 *  - Vomitorios: uno en el centro de cada sector de la grada baja y de la media, a media altura (la
 *    grada alta se sirve por detrás, desde el vestíbulo de arriba).
 *  - Salidas de emergencia: una en cada esquina, abiertas a pie de campo en las primeras filas.
 *  - Túnel de vestuarios: en el centro de Preferencia, a pie de campo.
 * Se miden igual que los asientos: `u` son metros a lo largo de la primera fila del anfiteatro, desde
 * la primera muestra del contorno. Los asientos que caen dentro no se generan.
 */
export type OpeningKind = 'vomitorio' | 'emergencia' | 'tunel';

export interface Opening {
  kind: OpeningKind;
  tier: number;
  /** Centro, en metros a lo largo de la primera fila del anfiteatro */
  u: number;
  /** Ancho, en esos mismos metros */
  width: number;
  /** Filas que ocupa: de r0 (incluida) a r1 (excluida) */
  r0: number;
  r1: number;
  /**
   * Muestras del contorno que lo limitan (i0 < i1, pueden pasar de N: se toman con módulo). La geometría
   * se corta justo ahí y los asientos se quitan con esos mismos bordes, así que cuadran.
   */
  i0: number;
  i1: number;
  /** Bordes en metros de la primera fila: u0 < u1 (u1 puede pasar de la vuelta) */
  u0: number;
  u1: number;
}

const TARGET_SPACING = 14;

/** Ajusta el hueco a las muestras del contorno más cercanas a sus bordes */
function snap(o: Omit<Opening, 'i0' | 'i1' | 'u0' | 'u1'>, ref: Float64Array, N: number): Opening {
  const total = ref[N]!;
  const near = (u: number) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < N; i++) { const d = gap(ref[i]!, u, total); if (d < bd) { bd = d; best = i; } }
    return best;
  };
  let i0 = near(o.u - o.width / 2), i1 = near(o.u + o.width / 2);
  if (i1 <= i0) i1 += N;
  if (i1 === i0) i1++;
  const at = (i: number) => ref[i % N]! + (i >= N ? total : 0);
  return { ...o, i0, i1, u0: at(i0), u1: at(i1) };
}
/** Filas de los vomitorios por anfiteatro (grada alta: ninguno) */
const VOMITORY_ROWS: ([number, number] | null)[] = [[12, 16], [7, 11], null];

/** Longitud del contorno a una distancia dada, punto a punto (cerrado) */
export function cumulative(loop: LoopSample[], offset: number): Float64Array {
  const out = new Float64Array(loop.length + 1);
  for (let i = 1; i <= loop.length; i++) {
    const [x0, z0] = loopPoint(loop[i - 1]!, offset), [x1, z1] = loopPoint(loop[i % loop.length]!, offset);
    out[i] = out[i - 1]! + Math.hypot(x1 - x0, z1 - z0);
  }
  return out;
}

/** Separación real entre escaleras de un anfiteatro: la más cercana a 14 m que reparte el anillo en sectores iguales */
export function aisleSpacing(tier: number, loop = LOOP): number {
  const ref = cumulative(loop, S.tiers[tier]!.setback.value);
  const total = ref[loop.length]!;
  return total / Math.round(total / TARGET_SPACING);
}

/** Punto del contorno en la posición u (metros a la distancia `refOffset`): muestra y fracción */
export function sampleAt(loop: LoopSample[], ref: Float64Array, u: number): { i: number; f: number } {
  const total = ref[loop.length]!;
  u = ((u % total) + total) % total;
  let lo = 0, hi = loop.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ref[mid]! <= u) lo = mid; else hi = mid - 1; }
  const i = Math.min(lo, loop.length - 1);
  return { i, f: (u - ref[i]!) / Math.max(1e-9, ref[i + 1]! - ref[i]!) };
}

/** Distancia (con vuelta) entre dos posiciones del contorno */
function gap(a: number, b: number, total: number) {
  const d = Math.abs(a - b) % total;
  return Math.min(d, total - d);
}

export function openings(loop = LOOP): Opening[] {
  const out: Opening[] = [];
  const N = loop.length;

  // Esquinas: donde la normal va en diagonal; centro de Preferencia: lado +z, en x = 0
  const corners: number[] = [];
  for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) {
    let best = 0, bestD = Infinity;
    loop.forEach((sm, i) => {
      if (Math.sign(sm.n[0]) !== sx || Math.sign(sm.n[1]) !== sz) return;
      const d = Math.abs(Math.abs(sm.n[0]) - Math.abs(sm.n[1]));
      if (d < bestD) { bestD = d; best = i; }
    });
    corners.push(best);
  }
  let tunnel = 0, tunnelD = Infinity;
  loop.forEach((sm, i) => {
    if (sm.n[1] < 0.99) return;
    const d = Math.abs(loopPoint(sm, 0)[0]);
    if (d < tunnelD) { tunnelD = d; tunnel = i; }
  });

  const ref0 = cumulative(loop, S.tiers[0]!.setback.value);
  for (const c of corners) out.push(snap({ kind: 'emergencia', tier: 0, u: ref0[c]!, width: 5, r0: 0, r1: 7 }, ref0, N));
  out.push(snap({ kind: 'tunel', tier: 0, u: ref0[tunnel]!, width: 5, r0: 0, r1: 6 }, ref0, N));

  S.tiers.forEach((_, k) => {
    const rows = VOMITORY_ROWS[k];
    if (!rows) return;
    const ref = cumulative(loop, S.tiers[k]!.setback.value), total = ref[N]!;
    const spacing = aisleSpacing(k, loop);
    const sectors = Math.round(total / spacing);
    for (let s = 0; s < sectors; s++) {
      const u = (s + 0.5) * spacing;
      // fuera de los huecos grandes del mismo anfiteatro y de la zona premium (allí hay palcos)
      if (out.some(o => o.tier === k && gap(o.u, u, total) < o.width / 2 + 3)) continue;
      const { i, f } = sampleAt(loop, ref, u);
      const A = loop[i]!, B = loop[(i + 1) % N]!;
      const x = loopPoint(A, 0)[0] + (loopPoint(B, 0)[0] - loopPoint(A, 0)[0]) * f;
      if (k === S.premium.tier && premiumBlend(x, A.n[1]) > 0) continue;
      out.push(snap({ kind: 'vomitorio', tier: k, u, width: 2.4, r0: rows[0], r1: rows[1] }, ref, N));
    }
  });
  return out;
}

/** Hueco que ocupa la fila `row` del anfiteatro `tier` en la posición `u`, si lo hay */
export function openingAt(list: Opening[], tier: number, u: number, row: number, total: number, margin = 0): Opening | undefined {
  return list.find(o => o.tier === tier && row >= o.r0 && row < o.r1 && gap((o.u0 + o.u1) / 2, u, total) < (o.u1 - o.u0) / 2 + margin);
}

/** ¿El tramo entre las muestras i e i+1 está dentro del hueco? */
export function quadInOpening(o: Opening, i: number, N: number): boolean {
  for (let k = o.i0; k < o.i1; k++) if (k % N === i) return true;
  return false;
}
