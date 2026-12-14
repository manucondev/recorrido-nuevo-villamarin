import { STADIUM } from '../stadium.config';
import { describe, expect, it } from 'vitest';
import { generateSeats, seatId } from './generate';
import { buildSeatIndex, parseSeatHash, seatHash, seatZones } from './find';

const seats = generateSeats();
const idx = buildSeatIndex(seats);

describe('buscar asiento', () => {
  it('encuentra cada asiento por sector, fila y número', () => {
    for (const i of [0, 1234, 30000, seats.count - 1]) {
      const [sec, row, num] = seatId(seats, i).split('-').map(Number);
      expect(idx.find(sec!, row!, num!)).toBe(i);
    }
  });

  it('devuelve -1 si el asiento no existe', () => {
    expect(idx.find(999, 1, 1)).toBe(-1);
    expect(idx.find(101, 99, 1)).toBe(-1);
    expect(idx.find(101, 1, 9999)).toBe(-1);
  });

  it('cada sector sabe cuántas filas y asientos por fila tiene', () => {
    const info = idx.sector(101)!;
    expect(info.rows).toBe(STADIUM.tiers[0]!.rows.value);
    expect(info.seatsInRow(1)).toBeGreaterThan(5);
    expect(idx.find(101, 1, info.seatsInRow(1))).toBeGreaterThanOrEqual(0);
    expect(idx.find(101, 1, info.seatsInRow(1) + 1)).toBe(-1);
  });

  it('agrupa los sectores en zonas por grada y anfiteatro, sin repetir ninguno', () => {
    expect(idx.zones.length).toBe(12);
    const all = idx.zones.flatMap(z => z.sectors);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(idx.sectorCodes.length);
    const pref = idx.zones.find(z => z.stand === 1 && z.tier === 0)!;
    expect(pref.name).toBe('Preferencia · Grada baja');
  });

  it('el asiento central de una zona está en esa grada', () => {
    for (const z of idx.zones) {
      const i = idx.zoneCenter(z);
      expect(seats.stand[i]).toBe(z.stand);
      expect(seats.tier[i]).toBe(z.tier);
    }
  });
});

describe('enlace por asiento', () => {
  it('ida y vuelta', () => {
    const i = 30000;
    const h = seatHash(seats, i);
    expect(h).toMatch(/^#s=\d{3}-\d+-\d+$/);
    const p = parseSeatHash(h)!;
    expect(idx.find(p.sector, p.row, p.num)).toBe(i);
  });

  it('rechaza todo lo que no sea exactamente el formato', () => {
    for (const bad of ['', '#', '#s=', '#s=207-6', '#s=207-6-22-1', '#s=abc-1-1', '#s=207-6-22<script>', '#s=0207-6-22', '#s=207-0-1', '#s=207-6-0', '#x=207-6-22'])
      expect(parseSeatHash(bad)).toBeNull();
  });
});

describe('orden de los sectores', () => {
  it('cada zona va en orden alrededor del campo, sin saltos (Gol Norte da la vuelta a la numeración)', () => {
    for (const z of idx.zones) {
      const total = idx.sectorCodes.filter(c => Math.floor(c / 100) === z.tier + 1).length;
      for (let k = 1; k < z.sectors.length; k++) {
        const step = (z.sectors[k]! - z.sectors[k - 1]! + total) % total;
        expect(step).toBe(1);
      }
    }
  });
});

describe('zonas por asiento (resaltado al pasar el puntero)', () => {
  const s = generateSeats();
  const idx = buildSeatIndex(s);
  const { zone, sector } = seatZones(s, idx.zones);

  it('cada asiento cae en la zona que contiene su sector', () => {
    for (let i = 0; i < s.count; i += 13) {
      const z = idx.zones[zone[i]!];
      expect(z).toBeDefined();
      expect(z!.sectors).toContain(sector[i]);
    }
  });

  it('todos los asientos de un sector comparten zona', () => {
    const seen = new Map<number, number>();
    for (let i = 0; i < s.count; i++) {
      const prev = seen.get(sector[i]!);
      if (prev === undefined) seen.set(sector[i]!, zone[i]!);
      else expect(zone[i]).toBe(prev);
    }
  });
});
