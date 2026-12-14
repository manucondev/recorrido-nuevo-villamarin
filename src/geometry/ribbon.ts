/**
 * Cinta de ancho fijo a lo largo de una polilínea en planta (calles, aceras, carriles bici).
 * En cada vértice une los dos tramos con inglete; si el ángulo es muy cerrado, el inglete se recorta a
 * dos anchos para que no salgan picos.
 */
export type XZ = [number, number];

export function ribbon(points: XZ[], width: number): { left: XZ[]; right: XZ[] } {
  const half = width / 2;
  const left: XZ[] = [], right: XZ[] = [];
  const n = points.length;
  const dir = (a: XZ, b: XZ): XZ => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  };
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const d0 = i > 0 ? dir(points[i - 1]!, p) : dir(p, points[i + 1]!);
    const d1 = i < n - 1 ? dir(p, points[i + 1]!) : d0;
    // normal a la izquierda de cada tramo y su media (bisectriz)
    let mx = -(d0[1] + d1[1]), mz = d0[0] + d1[0];
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = -d0[1]; mz = d0[0]; } else { mx /= ml; mz /= ml; }
    const cos = mx * -d0[1] + mz * d0[0]; // coseno entre la bisectriz y la normal del tramo
    const k = Math.min(half / Math.max(cos, 1e-3), 2 * width);
    left.push([p[0] + mx * k, p[1] + mz * k]);
    right.push([p[0] - mx * k, p[1] - mz * k]);
  }
  return { left, right };
}

/** Triángulos de la cinta (índices en el orden izquierda0, derecha0, izquierda1, derecha1…) mirando hacia arriba */
export function ribbonIndices(count: number, base = 0): number[] {
  const idx: number[] = [];
  for (let i = 0; i < count - 1; i++) {
    const l0 = base + i * 2, r0 = l0 + 1, l1 = l0 + 2, r1 = l0 + 3;
    idx.push(l0, l1, r0, r0, l1, r1);
  }
  return idx;
}
