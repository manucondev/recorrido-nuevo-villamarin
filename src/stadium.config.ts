/**
 * Medidas del nuevo Benito Villamarín (proyecto reformado presentado el 10-12-2026).
 *
 * Unidades: metros y grados. Origen en el centro del campo, a nivel del césped.
 * Eje x a lo largo del campo (hacia Gol Norte, rumbo 333° NNO), eje z a lo ancho (hacia Preferencia y la
 * avenida de la Palmera, rumbo 63° ENE), y hacia arriba. Orientación medida en OpenStreetMap (12-2026).
 *
 * Cada número lleva `src`:
 *   - 'oficial': lo dice el club o un documento municipal (se cita cuál).
 *   - 'prensa': lo publica la prensa sin documento detrás.
 *   - 'estimado': no hay dato publicado; sale de los renders o de lo habitual en estadios de este tamaño.
 *     Se ajusta cuando aparezcan los planos.
 *
 * Fuentes:
 *   [club]    Junta de Accionistas del Real Betis, 10-12-2026 (vídeo y renders del proyecto reformado).
 *   [urb]     Memoria de parámetros urbanísticos del proyecto reformado, recogida por Vivasevilla, 13-12-2026.
 *   [gig]     Gigantum.net, «El nuevo Benito Villamarín, a fondo», 12-2026.
 *   [2023]    Proyecto ganador de Rafael de La-Hoz y Gensler, 2023.
 */

export type Source = 'oficial' | 'prensa' | 'estimado';
export interface Measure<T = number> { value: T; src: Source; note?: string }

const m = <T>(value: T, src: Source, note?: string): Measure<T> => ({ value, src, note });

export type StandId = 'preferencia' | 'golNorte' | 'fondo' | 'golSur';

export interface TierConfig {
  /** Distancia en planta desde el borde del área de juego hasta la primera fila */
  setback: Measure;
  /** Altura de la primera fila sobre el césped */
  baseHeight: Measure;
  rows: Measure;
  /** Inclinación de la grada */
  rake: Measure;
}

export const STADIUM = {
  name: 'Nuevo Benito Villamarín',

  capacity: m(60_000, 'oficial', '[club] y [urb]: «se mantiene la capacidad máxima en 60.000», todas las localidades cubiertas'),
  premiumSeats: m(6_000, 'oficial', '[club]: los palcos VIP pasan de 3.800 a unas 6.000 plazas'),
  maxHeight: m(47, 'oficial', '[urb]: 47 m, la misma cota que el edificio actual'),

  pitch: { length: 105, width: 68 },
  /** Banda alrededor del campo hasta la primera fila (área de juego más zona técnica) */
  runOff: {
    sides: m(6, 'estimado', 'Preferencia se acerca al césped [club]; el resto, como el estadio actual'),
    ends: m(8, 'estimado'),
  },
  /** Radio de las esquinas: el render de 12-2026 muestra un cuenco continuo, sin esquinas abiertas */
  cornerRadius: m(12, 'estimado', 'render [club] 12-2026; con más radio el banderín de córner quedaba a menos de 1 m del muro'),

  /**
   * Las cuatro gradas tienen tres anfiteatros; la nueva Preferencia se integra a tres niveles [gig].
   * Lo que manda es la visual: desde cada fila hay que ver la banda más cercana por encima del borde
   * del propio anfiteatro (test en section.test.ts). Por eso el medio vuela solo un poco sobre el bajo
   * y el alto arranca detrás del medio; con más vuelo, media grada no vería la banda de su lado.
   */
  tiers: [
    { setback: m(0, 'estimado'), baseHeight: m(1.2, 'estimado'), rows: m(31, 'estimado', 'una fila más desde que hay vomitorios: el aforo se mantiene en 60.000'), rake: m(25, 'estimado') },
    { setback: m(18, 'estimado'), baseHeight: m(14.8, 'estimado'), rows: m(22, 'estimado'), rake: m(33, 'estimado', '«gradas más verticales» [club]') },
    { setback: m(36, 'estimado'), baseHeight: m(29, 'estimado'), rows: m(11, 'estimado'), rake: m(35, 'estimado', 'el máximo habitual') },
  ] satisfies TierConfig[],

  /**
   * Zona premium en el centro de Preferencia (renders del club, 12-2026): el anfiteatro medio se parte
   * en tres anfiteatros pequeños escalonados, cada uno con una planta de palcos acristalados delante del
   * siguiente. En los extremos se funde con el anfiteatro normal en diagonal.
   */
  premium: {
    tier: 1,
    halfLength: m(30, 'estimado', 'renders [club] 12-2026: algo más de la mitad central de Preferencia'),
    transition: m(14, 'estimado', 'tramo en diagonal hasta el anfiteatro normal'),
    /** Filas de cada anfiteatro pequeño, de abajo arriba */
    groups: [5, 4, 3],
    /** Igual que el anfiteatro medio: con menos pendiente, las filas de arriba no ven la banda (test) */
    rake: m(33, 'estimado'),
    /** Fondo y altura de cada planta de palcos entre dos anfiteatros pequeños */
    gapDepth: m(2.6, 'estimado'),
    gapRise: m(2.8, 'estimado', 'una planta de palco con su forjado; más alto no cabe delante del anfiteatro alto'),
  },

  seat: {
    width: m(0.5, 'estimado', 'ancho habitual de asiento de estadio'),
    rowDepth: m(0.8, 'estimado'),
    /** Parte de cada fila que se pierde en escaleras y vomitorios */
    aisleLoss: m(0.1, 'estimado'),
  },

  stands: {
    preferencia: { side: '+z', status: m('nueva', 'oficial', 'se derriba y se rehace más cerca del césped [club]') },
    golNorte: { side: '+x', status: m('se mantiene', 'prensa') },
    fondo: { side: '-z', status: m('se mantiene', 'prensa') },
    golSur: { side: '-x', status: m('se mantiene', 'prensa') },
  } satisfies Record<StandId, { side: string; status: Measure<string> }>,

  roof: {
    type: m('ligera, anillo perimetral con hueco central', 'oficial', '[club] y [urb]: sustituye a la cubierta pesada inicial'),
    /** Hasta dónde vuela el borde interior de la cubierta, medido desde el borde del área de juego */
    innerEdgeSetback: m(-12, 'estimado', 'renders y fotos de 12-2026: la membrana cubre todas las gradas y vuela sobre el césped; el hueco (~97×56 m) es algo menor que el campo y ocupa ~46 % del ancho de la cubierta'),
    height: m(45, 'estimado', 'por debajo de los 47 m [urb]'),
  },

  facade: {
    look: m('bandas horizontales blancas', 'oficial', 'render [club] 12-2026; «imagen renovada»'),
    /** Distancia en planta desde el borde del área de juego hasta la fachada */
    setback: m(46, 'estimado'),
  },

  /** Canto del forjado bajo cada anfiteatro volado */
  tierSlabDepth: m(1.5, 'estimado'),

  footprint: {
    plot: m(44_232.87, 'oficial', '[urb]: ámbito total, estadio y edificio anexo'),
    occupancy: m(0.78, 'oficial', '[urb]: ocupación sobre rasante del estadio'),
  },
} as const;

/** Superficie en planta del estadio hasta la fachada */
export function footprintArea(s = STADIUM): number {
  const d = s.facade.setback.value, r = s.cornerRadius.value + d;
  const L = s.pitch.length + 2 * s.runOff.ends.value + 2 * d;
  const W = s.pitch.width + 2 * s.runOff.sides.value + 2 * d;
  return L * W - (4 - Math.PI) * r * r;
}

/**
 * Aforo aproximado de un cuenco continuo con esquinas redondeadas:
 * suma, fila a fila, el perímetro de la fila dividido entre el ancho de un asiento.
 * Sirve para comprobar que las medidas estimadas son coherentes con los 60.000 oficiales.
 */
export function estimateCapacity(s = STADIUM): number {
  const L = s.pitch.length + 2 * s.runOff.ends.value;
  const W = s.pitch.width + 2 * s.runOff.sides.value;
  const r = s.cornerRadius.value;
  const perimeter = (offset: number) => 2 * (L + W) - 8 * r + 2 * Math.PI * (r + offset);
  let total = 0;
  for (const t of s.tiers) {
    for (let i = 0; i < t.rows.value; i++) {
      const offset = t.setback.value + i * s.seat.rowDepth.value;
      total += Math.floor((perimeter(offset) * (1 - s.seat.aisleLoss.value)) / s.seat.width.value);
    }
  }
  return total;
}

/** Altura de la última fila de un anfiteatro */
export function tierTop(t: TierConfig, rowDepth = STADIUM.seat.rowDepth.value): number {
  return t.baseHeight.value + t.rows.value * rowDepth * Math.tan((t.rake.value * Math.PI) / 180);
}
