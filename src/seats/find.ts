import { STANDS, TIER_NAMES, seatId, sectorCode, type Seats } from './generate';

export interface Zone {
  stand: number;
  tier: number;
  /** "Preferencia · Grada baja" */
  name: string;
  /** Códigos de sector (101, 102…) de la zona, en orden */
  sectors: number[];
}

export interface SectorInfo {
  rows: number;
  seatsInRow(row: number): number;
}

/**
 * Índices para buscar asientos: por sector, fila y número, y agrupados en zonas (grada × anfiteatro).
 * Un sector de esquina puede tener asientos en dos gradas; se asigna a la que tiene más.
 */
export function buildSeatIndex(s: Seats) {
  const byKey = new Map<number, number>();
  const key = (sec: number, row: number, num: number) => (sec * 100 + row) * 1000 + num;
  const sectorRows = new Map<number, number[]>(); // sector → asientos por fila (índice fila-1)
  const sectorStands = new Map<number, number[]>(); // sector → recuento por grada

  for (let i = 0; i < s.count; i++) {
    const [sec, row, num] = seatId(s, i).split('-').map(Number) as [number, number, number];
    byKey.set(key(sec, row, num), i);
    let rows = sectorRows.get(sec);
    if (!rows) sectorRows.set(sec, (rows = []));
    rows[row - 1] = Math.max(rows[row - 1] ?? 0, num);
    let st = sectorStands.get(sec);
    if (!st) sectorStands.set(sec, (st = [0, 0, 0, 0]));
    st[s.stand[i]!]!++;
  }

  const sectorCodes = [...sectorRows.keys()].sort((a, b) => a - b);
  const zones: Zone[] = [];
  for (let tier = 0; tier < TIER_NAMES.length; tier++)
    for (let stand = 0; stand < STANDS.length; stand++)
      zones.push({ stand, tier, name: `${STANDS[stand]!.name} · ${TIER_NAMES[tier]}`, sectors: [] });
  for (const sec of sectorCodes) {
    const st = sectorStands.get(sec)!;
    const stand = st.indexOf(Math.max(...st));
    zones.find(z => z.tier === Math.floor(sec / 100) - 1 && z.stand === stand)!.sectors.push(sec);
  }

  // Gol Norte está donde empieza la numeración (en +x), así que sus sectores son los primeros y los últimos:
  // se ordenan dando la vuelta, empezando después del mayor salto
  for (const z of zones) {
    const v = z.sectors;
    let cut = 0, gap = 0;
    for (let k = 1; k < v.length; k++) if (v[k]! - v[k - 1]! > gap) { gap = v[k]! - v[k - 1]!; cut = k; }
    if (gap > 1) z.sectors = [...v.slice(cut), ...v.slice(0, cut)];
  }

  const find = (sec: number, row: number, num: number) => byKey.get(key(sec, row, num)) ?? -1;

  return {
    zones: zones.filter(z => z.sectors.length > 0),
    sectorCodes,
    find,
    sector(code: number): SectorInfo | null {
      const rows = sectorRows.get(code);
      if (!rows) return null;
      return { rows: rows.length, seatsInRow: (row: number) => rows[row - 1] ?? 0 };
    },
    /** Asiento en el centro de la zona: sector central, fila media, asiento central de esa grada */
    zoneCenter(z: Zone): number {
      const ordered = z.sectors;
      const mid = ordered[Math.floor(ordered.length / 2)]!;
      const rows = sectorRows.get(mid)!;
      const row = Math.ceil(rows.length / 2);
      let best = find(mid, row, Math.ceil(rows[row - 1]! / 2));
      if (s.stand[best] !== z.stand) {
        // sector central compartido con otra grada: el primero de la zona que sea todo suyo
        for (const sec of ordered) {
          const r = sectorRows.get(sec)!, rr = Math.ceil(r.length / 2);
          const i = find(sec, rr, Math.ceil(r[rr - 1]! / 2));
          if (s.stand[i] === z.stand) { best = i; break; }
        }
      }
      return best;
    },
  };
}

export type SeatIndex = ReturnType<typeof buildSeatIndex>;

export function seatHash(s: Seats, i: number): string {
  return `#s=${seatId(s, i)}`;
}

/** El hash viene de la URL, así que es entrada no fiable: solo se acepta el formato exacto */
export function parseSeatHash(hash: string): { sector: number; row: number; num: number } | null {
  const m = /^#s=([1-9]\d{2})-([1-9]\d?)-([1-9]\d{0,2})$/.exec(hash);
  if (!m) return null;
  return { sector: Number(m[1]), row: Number(m[2]), num: Number(m[3]) };
}

/**
 * Zona de cada asiento (posición en `zones`) y su sector como número, para resaltar en el 3D la zona
 * y el sector bajo el puntero. Todo un sector cae siempre en la misma zona (la de `buildSeatIndex`).
 */
export function seatZones(s: Seats, zones: Zone[]): { zone: Float32Array; sector: Float32Array } {
  const zoneOfSector = new Map<number, number>();
  zones.forEach((z, k) => { for (const sec of z.sectors) zoneOfSector.set(sec, k); });
  const zone = new Float32Array(s.count), sector = new Float32Array(s.count);
  for (let i = 0; i < s.count; i++) {
    const sec = Number(sectorCode(s, i));
    sector[i] = sec;
    zone[i] = zoneOfSector.get(sec) ?? -1;
  }
  return { zone, sector };
}
