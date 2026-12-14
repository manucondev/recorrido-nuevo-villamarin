import { describe, expect, it } from 'vitest';
import { STADIUM } from '../stadium.config';
import { premiumBlend, tierSlots } from './premium';
import { rowHeight } from './section';

const P = STADIUM.premium, d = STADIUM.seat.rowDepth.value;
const k = P.tier, t = STADIUM.tiers[k]!;

describe('zona premium de Preferencia', () => {
  it('solo existe en el centro de Preferencia, y se funde en los extremos', () => {
    expect(premiumBlend(0, 1)).toBe(1);
    expect(premiumBlend(P.halfLength.value, 1)).toBe(1);
    expect(premiumBlend(P.halfLength.value + P.transition.value, 1)).toBe(0);
    const mid = premiumBlend(P.halfLength.value + P.transition.value / 2, 1);
    expect(mid).toBeGreaterThan(0); expect(mid).toBeLessThan(1);
    expect(premiumBlend(0, -1)).toBe(0); // Fondo
    expect(premiumBlend(0, 0.7)).toBe(0); // esquina
  });

  it('sin mezcla, las filas son exactamente las del anfiteatro normal', () => {
    const slots = tierSlots(k, 0);
    expect(slots).toHaveLength(t.rows.value);
    slots.forEach((sl, r) => {
      expect(sl.seat).toBe(true);
      expect(sl.offset).toBeCloseTo(t.setback.value + r * d);
      expect(sl.height).toBeCloseTo(rowHeight(t, r));
    });
  });

  it('del todo premium: tres anfiteatros con las filas previstas y dos plantas de palcos entre ellos', () => {
    const slots = tierSlots(k, 1);
    const rows = slots.filter(s => s.seat).length;
    expect(rows).toBe(P.groups.reduce((a, b) => a + b, 0));
    expect(slots.filter(s => s.kind === 'gap')).toHaveLength(P.groups.length - 1);
  });

  it('cabe delante del anfiteatro de arriba, sin meterse bajo él', () => {
    for (const blend of [0, 0.25, 0.5, 0.75, 1]) {
      const slots = tierSlots(k, blend);
      const last = slots[slots.length - 1]!;
      expect(last.offset + last.depth).toBeLessThanOrEqual(STADIUM.tiers[k + 1]!.setback.value + 1e-6);
      // la cabeza de quien se sienta en la última fila no llega a la panza del anfiteatro de arriba
      expect(last.height + 1.2).toBeLessThan(STADIUM.tiers[k + 1]!.baseHeight.value - STADIUM.tierSlabDepth.value);
    }
  });

  it('las plantas de palcos tienen al menos 2,5 m libres', () => {
    for (const g of tierSlots(k, 1).filter(s => s.kind === 'gap')) expect(g.boxTop - g.height).toBeGreaterThanOrEqual(2.5);
  });

  it('desde cada fila, en cualquier punto de la transición, se ve la banda más cercana', () => {
    const touch = -STADIUM.runOff.sides.value;
    for (const blend of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      const slots = tierSlots(k, blend);
      slots.forEach((sl, r) => {
        if (!sl.seat) return;
        const eo = sl.offset + 0.55 * d, eh = sl.height + 1.2;
        const lineAt = (o: number) => (eh * (o - touch)) / (eo - touch);
        expect(lineAt(t.setback.value)).toBeGreaterThan(t.baseHeight.value);
        for (let j = 0; j < r; j++) {
          const f = slots[j]!;
          if (f.seat) expect(lineAt(f.offset + 0.55 * d)).toBeGreaterThan(f.height + 0.9);
          // techo de la planta de palcos y banda de delante del anfiteatro siguiente
          if (f.kind === 'gap') expect(lineAt(f.offset + f.depth)).toBeGreaterThan(f.next);
        }
      });
    }
  });
});
