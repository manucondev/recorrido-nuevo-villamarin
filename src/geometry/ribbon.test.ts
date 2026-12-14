import { describe, expect, it } from 'vitest';
import { ribbon, ribbonIndices } from './ribbon';

describe('cinta de una calle', () => {
  it('en un tramo recto, los bordes quedan a medio ancho a cada lado', () => {
    const { left, right } = ribbon([[0, 0], [10, 0]], 6);
    for (let i = 0; i < 2; i++) {
      expect(Math.hypot(left[i]![0] - right[i]![0], left[i]![1] - right[i]![1])).toBeCloseTo(6);
    }
  });

  it('en una esquina en ángulo recto, el ancho de cada tramo se mantiene (inglete a √2 · medio ancho)', () => {
    const { left, right } = ribbon([[0, 0], [10, 0], [10, 10]], 4);
    const d = Math.hypot(left[1]![0] - 10, left[1]![1]);
    expect(d).toBeCloseTo(2 * Math.SQRT2);
    expect(Math.hypot(right[1]![0] - 10, right[1]![1])).toBeCloseTo(2 * Math.SQRT2);
  });

  it('un giro casi completo no saca picos de más de dos anchos', () => {
    const { left } = ribbon([[0, 0], [10, 0], [0, 0.2]], 4);
    expect(Math.hypot(left[1]![0] - 10, left[1]![1])).toBeLessThanOrEqual(8 + 1e-9);
  });

  it('los triángulos miran hacia arriba (+y) en el plano x–z', () => {
    const { left, right } = ribbon([[0, 0], [10, 0]], 2);
    const v = [left[0]!, right[0]!, left[1]!, right[1]!];
    const [a, b, c] = ribbonIndices(2).slice(0, 3).map(i => v[i]!);
    // normal y = (b - a) × (c - a) en x–z con y hacia arriba: dz1·dx2 − dx1·dz2
    const ny = (b![1] - a![1]) * (c![0] - a![0]) - (b![0] - a![0]) * (c![1] - a![1]);
    expect(ny).toBeGreaterThan(0);
  });
});
