import { describe, expect, it } from 'vitest';
import { generateSeats } from './generate';
import { KIT_STRIPES, PALETTE, buildCrowd } from './crowd';

const seats = generateSeats();

describe('público', () => {
  const c = buildCrowd(seats, { fill: 0.93, seed: 7 });

  it('ocupa en torno al 93 % de los asientos', () => {
    let occ = 0;
    for (let i = 0; i < seats.count; i++) occ += c.occupied[i]!;
    expect(occ / seats.count).toBeGreaterThan(0.91);
    expect(occ / seats.count).toBeLessThan(0.95);
  });

  it('es verdiblanco: la camiseta a rayas es la más vista', () => {
    const counts = new Array(PALETTE.length).fill(0);
    for (let i = 0; i < seats.count; i++) if (c.occupied[i]) counts[c.shirt[i]!]++;
    expect(counts.indexOf(Math.max(...counts))).toBe(KIT_STRIPES);
  });

  it('siempre sale igual con la misma semilla, y distinto con otra', () => {
    expect(buildCrowd(seats, { fill: 0.93, seed: 7 }).shirt).toEqual(c.shirt);
    expect(buildCrowd(seats, { fill: 0.93, seed: 8 }).shirt).not.toEqual(c.shirt);
  });
});
