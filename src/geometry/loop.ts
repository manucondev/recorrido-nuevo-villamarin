/**
 * Contorno de un rectángulo de esquinas redondeadas, en el plano (x, z), y sus paralelas.
 *
 * Cada muestra guarda un punto del "núcleo" (el rectángulo reducido en el radio) y la normal hacia fuera.
 * El punto a una distancia `offset` del contorno es `c + n·(r + offset)`. Como todas las paralelas
 * comparten las mismas muestras, se pueden unir fila con fila sin costuras.
 */
export interface LoopSample {
  c: [number, number];
  n: [number, number];
  r: number;
}

export function makeLoop(length: number, width: number, radius: number, cornerSegments = 16, straightStep = 6): LoopSample[] {
  const a = length / 2 - radius, b = width / 2 - radius;
  const out: LoopSample[] = [];
  const straight = (x0: number, z0: number, x1: number, z1: number, n: [number, number]) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / straightStep));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      out.push({ c: [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t], n, r: radius });
    }
  };
  const corner = (cx: number, cz: number, from: number) => {
    for (let i = 0; i < cornerSegments; i++) {
      const ang = from + (i / cornerSegments) * (Math.PI / 2);
      out.push({ c: [cx, cz], n: [Math.cos(ang), Math.sin(ang)], r: radius });
    }
  };
  // Recorrido antihorario visto desde arriba (+y), empezando en el lado +x
  straight(a, -b, a, b, [1, 0]);
  corner(a, b, 0);
  straight(a, b, -a, b, [0, 1]);
  corner(-a, b, Math.PI / 2);
  straight(-a, b, -a, -b, [-1, 0]);
  corner(-a, -b, Math.PI);
  straight(-a, -b, a, -b, [0, -1]);
  corner(a, -b, (3 * Math.PI) / 2);
  return out;
}

export function loopPoint(s: LoopSample, offset: number): [number, number] {
  const d = s.r + offset;
  return [s.c[0] + s.n[0] * d, s.c[1] + s.n[1] * d];
}

export function loopLength(loop: LoopSample[], offset: number): number {
  let len = 0;
  for (let i = 0; i < loop.length; i++) {
    const [x0, z0] = loopPoint(loop[i]!, offset);
    const [x1, z1] = loopPoint(loop[(i + 1) % loop.length]!, offset);
    len += Math.hypot(x1 - x0, z1 - z0);
  }
  return len;
}
