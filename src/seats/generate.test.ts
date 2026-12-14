import { premiumBlend, tierSlots } from '../geometry/premium';
import { isPremium } from './generate';
import { describe, expect, it } from 'vitest';
import { STADIUM } from '../stadium.config';
import { generateSeats, seatLabel, seatId, STANDS, TIER_NAMES } from './generate';

const seats = generateSeats();

describe('generador de asientos', () => {
  it('el total queda a menos de un 5 % del aforo oficial', () => {
    expect(Math.abs(seats.count - STADIUM.capacity.value) / STADIUM.capacity.value).toBeLessThan(0.05);
  });

  it('cada asiento tiene un id único', () => {
    const ids = new Set<string>();
    for (let i = 0; i < seats.count; i++) ids.add(seatId(seats, i));
    expect(ids.size).toBe(seats.count);
  });

  it('cada asiento mira al campo', () => {
    for (let i = 0; i < seats.count; i += 7) {
      const fx = Math.sin(seats.yaw[i]!), fz = Math.cos(seats.yaw[i]!);
      const toCentre = -(seats.x[i]! * fx + seats.z[i]! * fz);
      expect(toCentre).toBeGreaterThan(0);
    }
  });

  it('nadie se sienta en una escalera ni pegado al de al lado', () => {
    // Asientos consecutivos de la misma fila y sector, separados como mínimo un asiento
    const w = STADIUM.seat.width.value;
    for (let i = 1; i < seats.count; i++) {
      if (seats.tier[i] !== seats.tier[i - 1] || seats.row[i] !== seats.row[i - 1] || seats.sector[i] !== seats.sector[i - 1]) continue;
      const d = Math.hypot(seats.x[i]! - seats.x[i - 1]!, seats.z[i]! - seats.z[i - 1]!);
      expect(d).toBeGreaterThan(w * 0.95);
    }
  });

  it('cada asiento está sobre su peldaño (también en la zona premium)', () => {
    for (let i = 0; i < seats.count; i += 13) {
      // la altura de la fila sale de sus huecos, que en la zona premium de Preferencia cambian
      const nz = seats.stand[i] === 1 ? 1 : 0;
      const slot = tierSlots(seats.tier[i]!, premiumBlend(seats.x[i]!, nz))[seats.row[i]!]!;
      expect(slot.seat).toBe(true);
      expect(seats.y[i]).toBeCloseTo(slot.height, 4);
    }
  });

  it('los números de asiento empiezan en 1 y son correlativos dentro de cada fila de cada sector', () => {
    let prevKey = '', expected = 1;
    for (let i = 0; i < seats.count; i++) {
      const key = `${seats.tier[i]}-${seats.sector[i]}-${seats.row[i]}`;
      if (key !== prevKey) { expected = 1; prevKey = key; }
      expect(seats.num[i]).toBe(expected++);
    }
  });

  it('hay asientos en las cuatro gradas y en los tres anfiteatros', () => {
    const stands = new Set<number>(), tiers = new Set<number>();
    for (let i = 0; i < seats.count; i++) { stands.add(seats.stand[i]!); tiers.add(seats.tier[i]!); }
    expect(stands.size).toBe(STANDS.length);
    expect(tiers.size).toBe(TIER_NAMES.length);
  });

  it('la etiqueta dice grada, anfiteatro, sector, fila y asiento', () => {
    const l = seatLabel(seats, 0);
    expect(l.sector).toMatch(/^\d{3}$/);
    expect(l.row).toBeGreaterThan(0);
    expect(l.seat).toBe(1);
    expect(STANDS.map(s => s.name)).toContain(l.stand);
  });

  it('la zona premium tiene unos miles de asientos y se rotula como palcos', () => {
    let n = 0, first = -1;
    for (let i = 0; i < seats.count; i++) if (isPremium(seats, i)) { n++; if (first < 0) first = i; }
    expect(n).toBeGreaterThan(1200); // ~1.650: solo los anfiteatros pequeños (los 6.000 VIP del club incluyen palcos y otras zonas)
    expect(n).toBeLessThan(6000);
    expect(seatLabel(seats, first).tier).toBe('Grada media · Palcos');
  });
});
