import type { Seats } from './generate';

/**
 * Quién se sienta dónde: qué asientos están ocupados y qué lleva puesto cada uno. Lógica pura y
 * determinista (misma semilla, mismo público) para que el estadio no cambie al recargar.
 */
export const PALETTE = [
  0x00954c, // 0 camiseta verdiblanca a rayas (el sombreador pinta las rayas)
  0x0a8a45, // 1 verde
  0xf0f0ea, // 2 blanca
  0x1c2433, // 3 azul marino
  0x18181a, // 4 negra
  0x6e7075, // 5 gris
  0x3b5d86, // 6 vaquera
  0xc9b48f, // 7 beis
  0x0f5a35, // 8 verde oscuro (chaqueta)
] as const;
export const KIT_STRIPES = 0;

/** Reparto del público: [índice de PALETTE, peso] */
const MIX: [number, number][] = [[0, 34], [1, 16], [2, 10], [8, 6], [3, 9], [4, 9], [5, 6], [6, 6], [7, 4]];
const MIX_TOTAL = MIX.reduce((a, [, w]) => a + w, 0);

export interface Crowd {
  occupied: Uint8Array;
  shirt: Uint8Array;
}

/** Generador pseudoaleatorio pequeño y estable (mulberry32) */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildCrowd(s: Seats, opts: { fill: number; seed: number }): Crowd {
  const occupied = new Uint8Array(s.count), shirt = new Uint8Array(s.count);
  const r = rng(opts.seed);
  for (let i = 0; i < s.count; i++) {
    const a = r(), b = r();
    if (a >= opts.fill) continue;
    occupied[i] = 1;
    let w = b * MIX_TOTAL;
    shirt[i] = MIX[MIX.length - 1]![0];
    for (const [p, weight] of MIX) { if ((w -= weight) < 0) { shirt[i] = p; break; } }
  }
  return { occupied, shirt };
}
