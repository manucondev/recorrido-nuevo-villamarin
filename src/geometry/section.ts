import { STADIUM, type TierConfig } from '../stadium.config';
import { slotsProfile, tierSlots } from './premium';

/**
 * Sección del cuenco: las piezas que, barridas alrededor del campo, forman el estadio.
 * Cada perfil son puntos (distancia hacia fuera desde el borde del área de juego, altura).
 * Orden de los puntos: de dentro afuera las caras miran arriba; de abajo arriba miran al campo;
 * de fuera adentro miran abajo; de arriba abajo miran hacia fuera.
 */
export type PartKind = 'steps' | 'concrete' | 'soffit' | 'fascia' | 'glass' | 'floor' | 'roof' | 'roofEdge' | 'floodlight' | 'facadeGlass' | 'fin';
export interface Part { kind: PartKind; profile: [number, number][]; tier?: number }

type P = [number, number];
const deg = Math.PI / 180;

export function rowHeight(t: TierConfig, i: number, d = STADIUM.seat.rowDepth.value): number {
  return t.baseHeight.value + i * d * Math.tan(t.rake.value * deg);
}

/** Altura de la cara inferior del forjado de un anfiteatro a una distancia dada */
export function soffitAt(t: TierConfig, offset: number, s = STADIUM): number {
  return t.baseHeight.value - s.tierSlabDepth.value + (offset - t.setback.value) * Math.tan(t.rake.value * deg);
}

/**
 * Cara inferior de la cubierta (la membrana, en sus valles; entre cable y cable se abomba hacia arriba).
 * La cubierta en sí la dibuja scene/roof.ts.
 */
export function roofUnderside(offset: number, s = STADIUM): number {
  const { inner, outer } = roofLevels(s);
  const t = (offset - inner.offset) / (outer.offset - inner.offset);
  return inner.top + (outer.top - inner.top) * t;
}

export function roofLevels(s = STADIUM) {
  const top = s.roof.height.value;
  return {
    inner: { offset: s.roof.innerEdgeSetback.value, under: top - 2.7, top: top - 1.7 },
    outer: { offset: s.facade.setback.value, under: top - 1, top },
  };
}

/**
 * Bandas blancas de la fachada: altura de su canto inferior, cuánto sobresalen del contorno de la fachada
 * (abomban a media altura; contenido, para no salir de la parcela) y canto. El anexo usa las mismas para
 * que las dos fachadas se lean como una sola.
 */
export function facadeBands(s = STADIUM) {
  const H = roofLevels(s).outer.under, walk = H - 6.5;
  const out: { h: number; bulge: number; th: number }[] = [];
  for (let h = 1.2; h < walk - 1.8; h += 2.6) out.push({ h, bulge: 0.5 + 1.4 * Math.sin((Math.PI * h) / H), th: 1.6 });
  return out;
}

/**
 * blend: mezcla de la zona premium en este punto del contorno (0 fuera de ella, ver geometry/premium).
 * Con cualquier valor, la sección tiene las mismas piezas en el mismo orden y con los mismos puntos,
 * para poder barrer una sección que cambia a lo largo del contorno.
 */
export function bowlSection(s = STADIUM, blend = 0): Part[] {
  const slab = s.tierSlabDepth.value;
  const parts: Part[] = [];
  const slotsOf = s.tiers.map((_, k) => tierSlots(k, blend, s));
  const endOf = (k: number) => { const l = slotsOf[k]![slotsOf[k]!.length - 1]!; return { end: l.offset + l.depth, top: l.height }; };
  /** Panza de un anfiteatro: recta del frente (abajo) al fondo */
  const underside = (k: number, o: number) => {
    const t = s.tiers[k]!, { end, top } = endOf(k);
    return t.baseHeight.value - slab + ((o - t.setback.value) / (end - t.setback.value)) * (top - t.baseHeight.value);
  };

  s.tiers.forEach((t, k) => {
    const s0 = t.setback.value, b = t.baseHeight.value;
    const { end, top } = endOf(k);

    // Frente: muro del campo en el primero; banda de LED en los volados
    if (k === 0) parts.push({ kind: 'concrete', profile: [[s0, 0], [s0, b]], tier: k });
    else parts.push({ kind: 'fascia', profile: [[s0, b - slab], [s0, b]], tier: k });

    // Peldaños: huella y tabica por fila; en la zona premium, también las plantas de palcos
    parts.push({ kind: 'steps', profile: slotsProfile(slotsOf[k]!), tier: k });
    // Palcos de la zona premium: vidrio delante de cada planta y banda LED del anfiteatro pequeño siguiente
    // (un poco por delante de los peldaños para que no se pisen; fuera de la zona miden cero)
    for (const g of slotsOf[k]!.filter(x => x.kind === 'gap')) {
      const gx = g.offset + g.walk - 0.03, fx = g.offset + g.depth - 0.03;
      const glassTop = g.height + (g.boxTop - g.height) * (k === s.premium.tier ? blend : 0);
      parts.push({ kind: 'glass', profile: [[gx, g.height], [gx, glassTop]], tier: k });
      parts.push({ kind: 'fascia', profile: [[fx, g.boxTop], [fx, g.next]], tier: k });
    }

    // Murete trasero
    parts.push({ kind: 'concrete', profile: [[end, top], [end, top + 1.2]], tier: k });

    // Panza del volado
    if (k > 0) parts.push({ kind: 'soffit', profile: [[end, top - slab], [s0, b - slab]], tier: k });

    // Vestíbulo y palcos acristalados entre este anfiteatro y el siguiente
    const next = s.tiers[k + 1];
    if (next) {
      const gx = end + 2.6;
      parts.push({ kind: 'floor', profile: [[end, top], [gx, top]], tier: k });
      parts.push({ kind: 'glass', profile: [[gx, top], [gx, underside(k + 1, gx)]], tier: k });
    } else {
      // Último anfiteatro: muro hasta la cubierta
      parts.push({ kind: 'concrete', profile: [[end, top + 1.2], [end, roofUnderside(end, s)]], tier: k });
    }
  });

  // La cubierta (membrana plisada, anillo interior, focos) va aparte, en scene/roof.ts
  const { outer } = roofLevels(s);

  // Fachada: vidrio y bandas horizontales blancas que se abomban a media altura
  const f = s.facade.setback.value, H = outer.under;
  // Bajo la cubierta, un paseo abierto que da la vuelta al estadio (renders 12-2026): la fachada acaba
  // antes y la planta de arriba queda retranqueada y en sombra, con una barandilla fina
  const walk = H - 6.5, roofAt = roofUnderside(f, s);
  parts.push({ kind: 'facadeGlass', profile: [[f - 1, walk], [f - 1, 0]] });
  parts.push({ kind: 'fin', profile: [[f - 6, walk + 0.6], [f + 0.8, walk + 0.6], [f + 0.8, walk - 0.8], [f - 1, walk - 0.8]] });
  parts.push({ kind: 'concrete', profile: [[f - 6, roofAt + 0.5], [f - 6, walk + 0.6]] });
  parts.push({ kind: 'fin', profile: [[f + 0.6, walk + 1.75], [f + 0.8, walk + 1.75], [f + 0.8, walk + 1.55], [f + 0.6, walk + 1.55]] });
  // Bandas cada 2,6 m y de 1,6 m de canto: lo que se ve desde fuera es casi todo chapa blanca, con
  // rendijas de luz entre banda y banda (renders del club, 12-2026)
  for (const { h, bulge, th } of facadeBands(s)) parts.push({ kind: 'fin', profile: roundedFin(f - 1, f + bulge, h, th) });

  return parts;
}

/**
 * Sección de una banda de fachada con la punta redondeada (medio círculo del canto de la banda), como
 * las bandas de chapa curvada del render; de arriba abajo, para que la cara de fuera mire afuera.
 */
export function roundedFin(back: number, tip: number, y: number, th: number): P[] {
  const r = th / 2, cx = tip - r, cy = y + r;
  const pts: P[] = [[back, y + th]];
  for (let k = 0; k <= 8; k++) {
    const a = Math.PI / 2 - (k * Math.PI) / 8;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  pts.push([back, y]);
  return pts;
}
