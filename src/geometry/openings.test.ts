import { describe, expect, it } from 'vitest';
import { openings, openingAt, cumulative, aisleSpacing } from './openings';
import { LOOP } from './field';
import { STADIUM as S } from '../stadium.config';
import { generateSeats } from '../seats/generate';
import { loopPoint } from './loop';

describe('huecos de las gradas', () => {
  const list = openings();

  it('hay cuatro salidas de emergencia, una por esquina, y un túnel en Preferencia', () => {
    const exits = list.filter(o => o.kind === 'emergencia');
    expect(exits).toHaveLength(4);
    const tunnels = list.filter(o => o.kind === 'tunel');
    expect(tunnels).toHaveLength(1);
    expect(tunnels[0]!.r0).toBe(0);
  });

  it('los vomitorios van en el centro de un sector, lejos de las escaleras', () => {
    const vs = list.filter(o => o.kind === 'vomitorio');
    expect(vs.length).toBeGreaterThan(40);
    for (const v of vs) {
      const sp = aisleSpacing(v.tier);
      const a = v.u % sp;
      expect(Math.abs(a - sp / 2)).toBeLessThan(0.01);
      expect(v.tier).toBeLessThan(2);
    }
  });

  it('no hay asientos dentro de un hueco', () => {
    const seats = generateSeats();
    const refs = S.tiers.map(t => cumulative(LOOP, t.setback.value));
    // posición u de cada asiento, buscando la muestra más cercana en su fila de referencia
    const pts = refs.map(r => LOOP.map((sm, i) => ({ p: loopPoint(sm, 0), u: r[i]! })));
    let inside = 0;
    for (let i = 0; i < seats.count; i += 7) {
      const k = seats.tier[i]!;
      // u aproximada: la de la muestra del contorno con la normal más parecida a la dirección del asiento
      let best = 0, bd = Infinity;
      pts[k]!.forEach((q, j) => {
        const sm = LOOP[j]!;
        const d = Math.hypot(seats.x[i]! - (sm.c[0] + sm.n[0] * 60), seats.z[i]! - (sm.c[1] + sm.n[1] * 60));
        if (d < bd) { bd = d; best = j; }
      });
      const o = openingAt(list, k, pts[k]![best]!.u, seats.row[i]!, refs[k]![LOOP.length]!);
      // con la u aproximada puede caer en el borde: se exige margen de 1 m dentro del hueco
      if (o && Math.abs(((pts[k]![best]!.u - o.u))) < o.width / 2 - 1) inside++;
    }
    expect(inside).toBe(0);
  });

  it('los huecos restan asientos, pero pocos', () => {
    const seats = generateSeats();
    expect(seats.count).toBeGreaterThan(55_000);
    expect(seats.count).toBeLessThan(62_000);
  });
});
