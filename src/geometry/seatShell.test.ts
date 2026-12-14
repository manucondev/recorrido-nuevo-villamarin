import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { seatShell, halfWidth, SEAT_SIZE } from './seatShell';

const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };

describe('asiento moldeado', () => {
  const near = seatShell('near'), far = seatShell('far');

  it('mide como un asiento de estadio: unos 45 cm de ancho y 87 cm de alto, mirando a +z', () => {
    const b = box(near);
    expect(b.max.x - b.min.x).toBeCloseTo(SEAT_SIZE.width, 1);
    expect(b.max.y).toBeGreaterThan(0.84);
    expect(b.max.y).toBeLessThan(0.92);
    expect(b.min.y).toBeGreaterThanOrEqual(-0.001); // apoya en el peldaño
    // el labio delantero está delante (+z) del respaldo
    expect(b.max.z).toBeGreaterThan(0.2);
    expect(b.min.z).toBeLessThan(-0.2);
  });

  it('la silueta lejana coincide con la cercana', () => {
    const a = box(near), b = box(far);
    expect(b.max.y).toBeCloseTo(a.max.y, 1);
    expect(b.max.z).toBeCloseTo(a.max.z, 1);
    expect(b.max.x - b.min.x).toBeCloseTo(a.max.x - a.min.x, 1);
  });

  it('el respaldo se redondea arriba y el asiento es más ancho que lo alto del respaldo', () => {
    expect(halfWidth(1)).toBeLessThan(halfWidth(0.7));
    expect(halfWidth(0.3)).toBeCloseTo(SEAT_SIZE.width / 2, 2);
  });

  it('cabe en el presupuesto: el cercano por debajo de 1.200 triángulos y el lejano de 60', () => {
    expect(near.getAttribute('position').count / 3).toBeLessThan(1200);
    expect(far.getAttribute('position').count / 3).toBeLessThan(60);
  });
});
