import { describe, expect, it } from 'vitest';
import { infillHouses, insidePoly, toSegment, type Segment } from './infill';
import type { XZ } from './ribbon';

function rng(seed: number) {
  return () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x6d2b79f5) >>> 0) / 4294967296;
}

// Una manzana de 120 × 120 m rodeada de calles de 8 m, con un edificio de OSM en una esquina
const roads: Segment[] = [
  { a: [-60, -60], b: [60, -60], half: 4 }, { a: [60, -60], b: [60, 60], half: 4 },
  { a: [60, 60], b: [-60, 60], half: 4 }, { a: [-60, 60], b: [-60, -60], half: 4 },
];
const building: XZ[] = [[-50, -50], [-30, -50], [-30, -30], [-50, -30]];
const houses = infillHouses({ roads, blocked: [building], site: (x, z) => Math.abs(x) < 5 && Math.abs(z) < 5, radius: 59, rand: rng(3) });

describe('relleno de manzanas vacías', () => {
  it('pone casas en la manzana', () => {
    expect(houses.length).toBeGreaterThan(10);
  });

  it('ninguna casa pisa la calzada ni la acera (al menos 7,5 m del borde)', () => {
    for (const h of houses) for (const s of roads) expect(toSegment([h.x, h.z], s).dist - s.half).toBeGreaterThanOrEqual(7.5);
  });

  it('ninguna casa cae sobre el edificio de OSM ni dentro del estadio', () => {
    for (const h of houses) {
      expect(insidePoly([h.x, h.z], building)).toBe(false);
      expect(Math.abs(h.x) < 5 && Math.abs(h.z) < 5).toBe(false);
    }
  });

  it('las casas no se solapan entre sí', () => {
    for (let i = 0; i < houses.length; i++) for (let j = i + 1; j < houses.length; j++) {
      const a = houses[i]!, b = houses[j]!;
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan((Math.hypot(a.w, a.d) + Math.hypot(b.w, b.d)) / 2 * 0.9);
    }
  });

  it('sale igual con la misma semilla', () => {
    const again = infillHouses({ roads, blocked: [building], site: () => false, radius: 59, rand: rng(3) });
    const first = infillHouses({ roads, blocked: [building], site: () => false, radius: 59, rand: rng(3) });
    expect(again).toEqual(first);
  });
});
