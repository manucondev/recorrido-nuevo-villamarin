import { STADIUM as S } from '../stadium.config';
import { loopPoint, type LoopSample } from '../geometry/loop';
import { rowHeight } from '../geometry/section';
import { LOOP } from '../geometry/field';
import { premiumBlend, tierSlots } from '../geometry/premium';
import { aisleSpacing, cumulative, openingAt, openings } from '../geometry/openings';

/**
 * Lista de asientos generada de las mismas medidas que la geometría de las gradas,
 * así que el 3D y los datos no pueden desincronizarse.
 *
 * Cada anfiteatro se divide en sectores separados por escaleras radiales. Las escaleras se fijan en
 * la primera fila (a esa distancia van cada ~14 m) y se abren en abanico en las esquinas.
 */
export const STANDS = [
  { id: 'golNorte', name: 'Gol Norte' },
  { id: 'preferencia', name: 'Preferencia' },
  { id: 'golSur', name: 'Gol Sur' },
  { id: 'fondo', name: 'Fondo' },
] as const;
export const TIER_NAMES = ['Grada baja', 'Grada media', 'Grada alta'] as const;

/** Ancho de las escaleras, medido en la primera fila del anfiteatro */
export const AISLE_WIDTH = 1.0;

export interface Seats {
  count: number;
  x: Float32Array; y: Float32Array; z: Float32Array;
  /** Giro: el asiento mira hacia (sin yaw, cos yaw) */
  yaw: Float32Array;
  tier: Uint8Array; sector: Uint16Array; row: Uint8Array; num: Uint16Array; stand: Uint8Array;
}

export { aisleSpacing };

/** Grada según hacia dónde mira el contorno: los lados largos son Preferencia (+z) y Fondo (-z) */
function standOf(nx: number, nz: number): number {
  if (Math.abs(nx) >= Math.abs(nz)) return nx > 0 ? 0 : 2;
  return nz > 0 ? 1 : 3;
}

export function generateSeats(loop = LOOP): Seats {
  const cap = 70_000;
  const x = new Float32Array(cap), y = new Float32Array(cap), z = new Float32Array(cap), yaw = new Float32Array(cap);
  const tier = new Uint8Array(cap), sector = new Uint16Array(cap), row = new Uint8Array(cap), num = new Uint16Array(cap), stand = new Uint8Array(cap);
  const w = S.seat.width.value, d = S.seat.rowDepth.value, N = loop.length;
  let n = 0;
  const holes = openings(loop);

  S.tiers.forEach((t, k) => {
    const s0 = t.setback.value;
    const ref = cumulative(loop, s0);
    const spacing = aisleSpacing(k, loop);
    const sectors = Math.round(ref[N]! / spacing);

    for (let r = 0; r < t.rows.value; r++) {
      const off = s0 + r * d + d * 0.55; // el asiento, algo detrás de la mitad de la huella
      const h = rowHeight(t, r);
      const len = cumulative(loop, off);
      let lastSector = -1, count = 0, lastPos = -Infinity;

      for (let s = w / 2; s < len[N]!; s += w * 0.25) {
        // tramo del contorno en el que cae s
        let j = 0;
        let lo = 0, hi = N;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (len[mid]! <= s) lo = mid; else hi = mid - 1; }
        j = lo;
        const f = (s - len[j]!) / (len[j + 1]! - len[j]!);
        const uRef = ref[j]! + f * (ref[j + 1]! - ref[j]!);
        const scale = (len[j + 1]! - len[j]!) / Math.max(1e-6, ref[j + 1]! - ref[j]!);

        // ¿dentro de una escalera? (centrada al principio de cada sector)
        const a = uRef % spacing;
        const fromAisle = Math.min(a, spacing - a) * scale; // metros en esta fila hasta el eje de la escalera más cercana
        const halfAisle = (AISLE_WIDTH / 2) * scale;
        if (fromAisle < halfAisle + w / 2) continue;
        if (s - lastPos < w - 1e-6) continue;
        // vomitorios, salidas de emergencia y túnel: sin asientos
        if (openingAt(holes, k, uRef, r, ref[N]!, (w / 2) / scale)) continue;

        const sec = Math.floor(uRef / spacing) % sectors;
        if (sec !== lastSector) { lastSector = sec; count = 0; }

        const A = loop[j]!, B = loop[(j + 1) % N]!;
        let nx = A.n[0] + (B.n[0] - A.n[0]) * f, nz = A.n[1] + (B.n[1] - A.n[1]) * f;
        const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;

        // En la zona premium de Preferencia la fila se mueve (o desaparece): plantas de palcos entre medias
        let seatOff = off, seatH = h;
        const xHere = A.c[0] + (B.c[0] - A.c[0]) * f + nx * (A.r + off);
        const blend = premiumBlend(xHere, nz);
        if (blend > 0) {
          const slot = tierSlots(k, blend)[r]!;
          if (!slot.seat) continue;
          seatOff = slot.offset + d * 0.55; seatH = slot.height;
        }
        const pa = loopPoint(A, seatOff), pb = loopPoint(B, seatOff);

        x[n] = pa[0] + (pb[0] - pa[0]) * f;
        z[n] = pa[1] + (pb[1] - pa[1]) * f;
        y[n] = seatH;
        yaw[n] = Math.atan2(-nx, -nz);
        tier[n] = k; sector[n] = sec; row[n] = r; num[n] = ++count; stand[n] = standOf(nx, nz);
        lastPos = s;
        n++;
      }
    }
  });

  return {
    count: n,
    x: x.slice(0, n), y: y.slice(0, n), z: z.slice(0, n), yaw: yaw.slice(0, n),
    tier: tier.slice(0, n), sector: sector.slice(0, n), row: row.slice(0, n), num: num.slice(0, n), stand: stand.slice(0, n),
  };
}

/** Sector con número de tres cifras: centena = anfiteatro, el resto = sector dando la vuelta desde Gol Norte */
export function sectorCode(s: Seats, i: number): string {
  return String((s.tier[i]! + 1) * 100 + s.sector[i]! + 1);
}

export function seatId(s: Seats, i: number): string {
  return `${sectorCode(s, i)}-${s.row[i]! + 1}-${s.num[i]}`;
}

/** Asiento de la zona premium de Preferencia (los anfiteatros pequeños con palcos) */
export function isPremium(s: Seats, i: number): boolean {
  return STANDS[s.stand[i]!]!.id === 'preferencia' && s.tier[i] === S.premium.tier && premiumBlend(s.x[i]!, 1) >= 0.5;
}

export function seatLabel(s: Seats, i: number) {
  return {
    stand: STANDS[s.stand[i]!]!.name,
    tier: TIER_NAMES[s.tier[i]!]! + (isPremium(s, i) ? ' · Palcos' : ''),
    sector: sectorCode(s, i),
    row: s.row[i]! + 1,
    seat: s.num[i]!,
  };
}
