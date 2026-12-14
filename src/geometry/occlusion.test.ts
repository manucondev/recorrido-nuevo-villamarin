import { describe, expect, it } from 'vitest';
import { STADIUM } from '../stadium.config';
import { rowOcclusion } from './occlusion';

describe('luz que llega a cada fila (oclusión por el vuelo de encima)', () => {
  it('las filas que no tienen nada encima reciben toda la luz', () => {
    expect(rowOcclusion(0, 0)).toBe(1);
    STADIUM.tiers.forEach((t, k) => expect(rowOcclusion(k, 0)).toBe(1));
  });

  it('bajo el vuelo, cuanto más al fondo, menos luz, sin bajar de 0,4', () => {
    const t = STADIUM.tiers[0]!;
    let prev = 1;
    for (let r = 0; r < t.rows.value; r++) {
      const v = rowOcclusion(0, r);
      expect(v).toBeLessThanOrEqual(prev + 1e-9);
      expect(v).toBeGreaterThanOrEqual(0.4);
      prev = v;
    }
    expect(rowOcclusion(0, t.rows.value - 1)).toBeLessThan(0.8);
  });

  it('el anfiteatro de arriba del todo no tiene vuelo encima', () => {
    const k = STADIUM.tiers.length - 1;
    for (let r = 0; r < STADIUM.tiers[k]!.rows.value; r++) expect(rowOcclusion(k, r)).toBe(1);
  });
});
