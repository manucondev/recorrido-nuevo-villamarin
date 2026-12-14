import { describe, expect, it } from 'vitest';
import { makeLoop, loopPoint, loopLength } from './loop';
import { sweep } from './sweep';

// Rectángulo de 100 × 60 con esquinas de radio 10
const loop = makeLoop(100, 60, 10, 12);

describe('contorno del cuenco', () => {
  it('a desplazamiento 0 los lados rectos coinciden con el rectángulo', () => {
    for (const s of loop) {
      const [x, z] = loopPoint(s, 0);
      expect(Math.max(Math.abs(x) - 50, Math.abs(z) - 30)).toBeLessThanOrEqual(1e-9);
    }
  });

  it('cada punto desplazado queda a esa distancia del contorno original', () => {
    for (const s of loop) {
      const [x0, z0] = loopPoint(s, 0), [x1, z1] = loopPoint(s, 7);
      expect(Math.hypot(x1 - x0, z1 - z0)).toBeCloseTo(7, 9);
    }
  });

  it('la longitud crece 2π por metro de desplazamiento', () => {
    const base = 2 * (100 + 60) - 8 * 10 + 2 * Math.PI * 10;
    expect(loopLength(loop, 0)).toBeCloseTo(base, 0);
    expect(loopLength(loop, 5) - loopLength(loop, 0)).toBeCloseTo(2 * Math.PI * 5, 0);
  });

  it('la normal apunta hacia fuera', () => {
    for (const s of loop) {
      const [x, z] = loopPoint(s, 0);
      expect(x * s.n[0] + z * s.n[1]).toBeGreaterThan(0);
    }
  });
});

describe('barrido de un perfil', () => {
  const profile: [number, number][] = [[0, 0], [0, 2], [3, 2]];
  const g = sweep(loop, profile);

  it('crea un vértice por punto del contorno y del perfil, cerrando el anillo', () => {
    expect(g.getAttribute('position').count).toBe((loop.length + 1) * profile.length);
    expect(g.getIndex()!.count).toBe(loop.length * (profile.length - 1) * 6);
  });

  it('la altura de cada vértice es la del perfil', () => {
    const pos = g.getAttribute('position');
    const ys = new Set<number>();
    for (let i = 0; i < pos.count; i++) ys.add(pos.getY(i));
    expect([...ys].sort()).toEqual([0, 2]);
  });

  it('las caras miran hacia el campo: la normal del suelo apunta arriba', () => {
    const flat = sweep(loop, [[0, 0], [3, 0]]);
    flat.computeVertexNormals();
    const n = flat.getAttribute('normal');
    for (let i = 0; i < n.count; i++) expect(n.getY(i)).toBeGreaterThan(0.99);
  });
});
