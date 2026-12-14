import { STADIUM } from '../stadium.config';

/**
 * Zona premium de Preferencia: el anfiteatro medio, en el centro de Preferencia, se parte en tres
 * anfiteatros pequeños con una planta de palcos acristalados entre cada dos.
 *
 * El anfiteatro se describe por "huecos" de fila (tantos como filas tiene el normal). Cada hueco es una
 * fila, una planta de palcos o nada (las filas que sobran arriba). Con la mezcla `blend` de 0 a 1 cada
 * hueco pasa poco a poco de fila normal a lo que le toca; así la sección tiene siempre los mismos puntos
 * y en los extremos de la zona las bandas bajan en diagonal hasta el anfiteatro normal, como en el render.
 */
export interface Slot {
  kind: 'row' | 'gap' | 'gone';
  /** Distancia y altura del principio de la huella */
  offset: number;
  height: number;
  /** Fondo total del hueco y longitud de la huella (o del pasillo delante del palco) */
  depth: number;
  walk: number;
  /** Altura del techo del palco (en una fila normal, igual a `next`) */
  boxTop: number;
  /** Altura de la huella siguiente (arriba de la tabica o de la banda del anfiteatro siguiente) */
  next: number;
  /** ¿Hay asientos? */
  seat: boolean;
}

const deg = Math.PI / 180;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Mezcla 0–1 de la zona premium en un punto de la grada: x a lo largo de Preferencia, nz = normal hacia fuera en z */
export function premiumBlend(x: number, nz: number, s = STADIUM): number {
  if (nz < 0.999) return 0; // solo en el tramo recto de Preferencia (+z)
  const h = s.premium.halfLength.value, tr = s.premium.transition.value, ax = Math.abs(x);
  if (ax <= h) return 1;
  if (ax >= h + tr) return 0;
  return smooth(1 - (ax - h) / tr);
}

function kinds(k: number, s = STADIUM): Slot['kind'][] {
  const n = s.tiers[k]!.rows.value;
  if (k !== s.premium.tier) return new Array(n).fill('row');
  const out: Slot['kind'][] = [];
  s.premium.groups.forEach((g, i) => {
    for (let r = 0; r < g; r++) out.push('row');
    if (i < s.premium.groups.length - 1) out.push('gap');
  });
  if (out.length > n) throw new Error('La zona premium tiene más huecos que filas el anfiteatro');
  while (out.length < n) out.push('gone');
  return out;
}

export function tierSlots(k: number, blend: number, s = STADIUM): Slot[] {
  const t = s.tiers[k]!, P = s.premium, d = s.seat.rowDepth.value;
  const b = k === P.tier ? blend : 0;
  const kind = kinds(k, s);
  const rise = d * Math.tan(lerp(t.rake.value, P.rake.value, b) * deg);
  const out: Slot[] = [];
  let o = t.setback.value, h = t.baseHeight.value;
  kind.forEach((kd, i) => {
    const nextKind = kind[i + 1];
    let depth = d, walk = d, up = rise, slab = 0;
    if (kd === 'gap') { depth = lerp(d, P.gapDepth.value, b); walk = lerp(d, 0.8, b); up = lerp(rise, P.gapRise.value, b); slab = 0.25 * b; }
    if (kd === 'gone') { depth = walk = lerp(d, 0, b); }
    if (nextKind === 'gone' || kd === 'gone') up = lerp(rise, 0, b);
    if (nextKind === undefined) up = 0;
    const next = h + up;
    out.push({ kind: kd, offset: o, height: h, depth, walk, boxTop: next - slab, next, seat: kd === 'row' || b < 0.35 });
    o += depth; h = next;
  });
  return out;
}

/**
 * Perfil de los peldaños a partir de los huecos: punto inicial y cuatro por hueco
 * (fin de huella, arriba de tabica o vidrio, fin del techo del palco, arriba de la banda).
 */
export function slotsProfile(slots: Slot[]): [number, number][] {
  const first = slots[0]!;
  const pts: [number, number][] = [[first.offset, first.height]];
  for (const sl of slots) {
    const e = sl.offset + sl.depth;
    pts.push([sl.offset + sl.walk, sl.height], [sl.offset + sl.walk, sl.boxTop], [e, sl.boxTop], [e, sl.next]);
  }
  return pts;
}
