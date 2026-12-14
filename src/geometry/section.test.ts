import { describe, expect, it } from 'vitest';
import { STADIUM } from '../stadium.config';
import { bowlSection } from './section';

const parts = bowlSection();
const all = parts.flatMap(p => p.profile);

describe('sección del cuenco', () => {
  it('nada pasa de los 47 m ni baja del suelo', () => {
    for (const [, h] of all) {
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(STADIUM.maxHeight.value);
    }
  });

  it('nada sale de la fachada, salvo las bandas que se abomban', () => {
    for (const p of parts.filter(p => p.kind !== 'fin'))
      for (const [o] of p.profile) expect(o).toBeLessThanOrEqual(STADIUM.facade.setback.value);
  });

  it('los peldaños solo suben: cada fila está más alta y más atrás que la anterior', () => {
    for (const p of parts.filter(p => p.kind === 'steps')) {
      for (let i = 1; i < p.profile.length; i++) {
        const [o0, h0] = p.profile[i - 1]!, [o1, h1] = p.profile[i]!;
        expect(o1).toBeGreaterThanOrEqual(o0);
        expect(h1).toBeGreaterThanOrEqual(h0);
      }
    }
  });

  it('los palcos acristalados tienen al menos una planta de alto (3 m)', () => {
    // fuera de la zona premium, los vidrios de sus palcos miden cero
    const glass = parts.filter(p => p.kind === 'glass' && p.profile[1]![1] - p.profile[0]![1] > 0.01);
    expect(glass).toHaveLength(STADIUM.tiers.length - 1);
    for (const g of glass) expect(g.profile[1]![1] - g.profile[0]![1]).toBeGreaterThan(3);
  });

  it('cada anfiteatro tiene tantas huellas como filas', () => {
    parts.filter(p => p.kind === 'steps').forEach(p => {
      const t = STADIUM.tiers[p.tier!]!;
      // punto inicial + 4 por fila (huella, tabica o vidrio, techo de palco, banda)
      expect(p.profile.length).toBe(1 + 4 * t.rows.value);
    });
  });
});

describe('sección variable (zona premium)', () => {
  it('con cualquier mezcla tiene las mismas piezas y los mismos puntos, para poder barrerla', () => {
    const base = bowlSection(STADIUM, 0);
    for (const blend of [0.3, 0.7, 1]) {
      const other = bowlSection(STADIUM, blend);
      expect(other.map(p => `${p.kind}:${p.profile.length}`)).toEqual(base.map(p => `${p.kind}:${p.profile.length}`));
    }
  });
});

describe('visuales', () => {
  // Línea de visión de cada fila, de frente, hasta la banda más cercana a ras de césped.
  // Tiene que pasar por encima del borde delantero de su anfiteatro y del respaldo de cada fila de delante.
  const d = STADIUM.seat.rowDepth.value, deg = Math.PI / 180;
  const touch = -STADIUM.runOff.sides.value;
  STADIUM.tiers.forEach((t, k) => {
    it(`desde todas las filas del anfiteatro ${k + 1} se ve la banda más cercana`, () => {
      const tan = Math.tan(t.rake.value * deg), s0 = t.setback.value, b = t.baseHeight.value;
      for (let r = 0; r < t.rows.value; r++) {
        const eo = s0 + r * d + d * 0.55, eh = b + r * d * tan + 1.2;
        const lineAt = (o: number) => (eh * (o - touch)) / (eo - touch);
        expect(lineAt(s0)).toBeGreaterThan(b);
        for (let j = 0; j < r; j++) expect(lineAt(s0 + j * d + d * 0.55)).toBeGreaterThan(b + j * d * tan + 0.9);
      }
    });
  });
});
