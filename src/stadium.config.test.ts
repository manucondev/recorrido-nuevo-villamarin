import { describe, expect, it } from 'vitest';
import { STADIUM, estimateCapacity, footprintArea, tierTop } from './stadium.config';

describe('medidas del estadio', () => {
  it('el aforo que sale de las medidas estimadas queda a menos de un 5 % de los 60.000 oficiales', () => {
    const cap = estimateCapacity();
    expect(Math.abs(cap - STADIUM.capacity.value) / STADIUM.capacity.value).toBeLessThan(0.05);
  });

  it('cada anfiteatro empieza por encima del anterior y más lejos del césped', () => {
    STADIUM.tiers.slice(1).forEach((t, i) => {
      const prev = STADIUM.tiers[i]!;
      expect(t.baseHeight.value).toBeGreaterThan(tierTop(prev));
      expect(t.setback.value).toBeGreaterThan(prev.setback.value);
    });
  });

  it('ni la grada ni la cubierta pasan de los 47 m permitidos', () => {
    const top = tierTop(STADIUM.tiers.at(-1)!);
    expect(top).toBeLessThan(STADIUM.roof.height.value);
    expect(STADIUM.roof.height.value).toBeLessThanOrEqual(STADIUM.maxHeight.value);
  });

  it('ninguna grada supera los 35° de inclinación', () => {
    for (const t of STADIUM.tiers) expect(t.rake.value).toBeLessThanOrEqual(35);
  });

  it('el estadio cabe en el solar: la huella no pasa del 78 % del ámbito', () => {
    const max = STADIUM.footprint.plot.value * STADIUM.footprint.occupancy.value;
    expect(footprintArea()).toBeLessThan(max);
  });

  it('bajo cada anfiteatro volado queda al menos 2,5 m de altura libre sobre la fila de abajo', () => {
    const deg = Math.PI / 180, d = STADIUM.seat.rowDepth.value;
    STADIUM.tiers.slice(1).forEach((t, i) => {
      const prev = STADIUM.tiers[i]!;
      const prevEnd = prev.setback.value + prev.rows.value * d;
      if (t.setback.value >= prevEnd) return; // no vuela
      const below = prev.baseHeight.value + (t.setback.value - prev.setback.value) * Math.tan(prev.rake.value * deg);
      expect(t.baseHeight.value - STADIUM.tierSlabDepth.value - below).toBeGreaterThan(2.5);
    });
  });

  it('la última fila queda por dentro de la fachada', () => {
    const t = STADIUM.tiers.at(-1)!;
    expect(t.setback.value + t.rows.value * STADIUM.seat.rowDepth.value).toBeLessThan(STADIUM.facade.setback.value);
  });
});

describe('esquinas', () => {
  it('el banderín de córner queda al menos a 4 m del muro de la grada', () => {
    const L = STADIUM.pitch.length + 2 * STADIUM.runOff.ends.value;
    const W = STADIUM.pitch.width + 2 * STADIUM.runOff.sides.value;
    const r = STADIUM.cornerRadius.value;
    const cx = L / 2 - r, cz = W / 2 - r;
    const flag = Math.hypot(STADIUM.pitch.length / 2 - cx, STADIUM.pitch.width / 2 - cz);
    expect(r - flag).toBeGreaterThan(4);
  });
});
