import * as THREE from 'three';

/**
 * Asiento de estadio moldeado en una pieza (como los de plástico inyectado de los estadios nuevos):
 * asiento con un poco de cuenco, labio delantero redondeado, respaldo curvo inclinado hacia atrás con
 * las esquinas de arriba redondeadas y los bordes laterales levantados. Mira hacia +z; el suelo es y = 0.
 *
 * detail: 'near' = carcasa con grosor real, canto y soporte metálico (~900 triángulos);
 *         'far'  = la misma silueta con pocas caras y sin grosor (material de doble cara).
 */
export const SEAT_SIZE = { width: 0.45, height: 0.87, depth: 0.5 };

/** Línea central del perfil lateral (z, y), del labio delantero a lo alto del respaldo */
const PROFILE: [number, number][] = [
  [0.245, 0.4], [0.225, 0.428], [0.17, 0.44], [0.05, 0.442], [-0.08, 0.436], [-0.15, 0.448],
  [-0.19, 0.5], [-0.205, 0.6], [-0.222, 0.72], [-0.245, 0.87],
];

function centerline() {
  return new THREE.SplineCurve(PROFILE.map(([z, y]) => new THREE.Vector2(z, y)));
}

/** Medio ancho en el tramo t (0 = labio, 1 = arriba del respaldo): se estrecha y redondea arriba */
export function halfWidth(t: number): number {
  const w = SEAT_SIZE.width / 2;
  const front = t < 0.06 ? 0.9 + 0.1 * Math.sqrt(t / 0.06) : 1;
  const top = t > 0.82 ? Math.sqrt(Math.max(0, 1 - ((t - 0.82) / 0.18) ** 2)) * 0.3 + 0.7 : 1;
  const waist = 1 - 0.06 * Math.exp(-(((t - 0.55) / 0.08) ** 2)); // estrechamiento entre asiento y respaldo
  return w * front * Math.min(top, 1) * waist;
}

/** Punto de la superficie: t a lo largo del perfil, s de −1 a 1 a lo ancho, off = desplazamiento por el grosor */
function surface(curve: THREE.SplineCurve, t: number, s: number, off: number, out: THREE.Vector3) {
  const p = curve.getPointAt(t), tan = curve.getTangentAt(t);
  const n = new THREE.Vector2(-tan.y, tan.x); // normal del perfil, hacia el que se sienta
  if (n.y < 0 && t < 0.5) n.negate();
  if (t >= 0.5 && n.x < 0) n.negate();
  const dish = 0.035 * s * s * s * s; // los bordes laterales se levantan hacia el usuario
  const z = p.x + n.x * (dish + off), y = p.y + n.y * (dish + off);
  return out.set(s * halfWidth(t), y, z);
}

export function seatShell(detail: 'near' | 'far'): THREE.BufferGeometry {
  const curve = centerline();
  const NT = detail === 'near' ? 22 : 7, NS = detail === 'near' ? 10 : 3;
  const layers = detail === 'near' ? [0, -0.014] : [0];
  const pos: number[] = [], idx: number[] = [];
  const v = new THREE.Vector3();
  const grid = (off: number, flip: boolean) => {
    const base = pos.length / 3;
    for (let i = 0; i <= NT; i++) for (let j = 0; j <= NS; j++) {
      surface(curve, i / NT, -1 + (2 * j) / NS, off, v);
      pos.push(v.x, v.y, v.z);
    }
    for (let i = 0; i < NT; i++) for (let j = 0; j < NS; j++) {
      const a = base + i * (NS + 1) + j, b = a + NS + 1;
      if (flip) idx.push(a, a + 1, b, b, a + 1, b + 1);
      else idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    return base;
  };
  const front = grid(layers[0]!, false);
  if (detail === 'near') {
    const back = grid(layers[1]!, true);
    // canto: une las dos caras por todo el contorno
    const ring: [number, number][] = [];
    for (let j = 0; j <= NS; j++) ring.push([0, j]);
    for (let i = 1; i <= NT; i++) ring.push([i, NS]);
    for (let j = NS - 1; j >= 0; j--) ring.push([NT, j]);
    for (let i = NT - 1; i >= 1; i--) ring.push([i, 0]);
    for (let k = 0; k < ring.length; k++) {
      const [i0, j0] = ring[k]!, [i1, j1] = ring[(k + 1) % ring.length]!;
      const a = front + i0 * (NS + 1) + j0, b = front + i1 * (NS + 1) + j1;
      const c = back + i0 * (NS + 1) + j0, d = back + i1 * (NS + 1) + j1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  // normales suavizadas con los vértices compartidos (plástico moldeado, sin facetas); luego sin índice
  g.computeVertexNormals();
  const shell = g.toNonIndexed();
  // color de vértice: 1 = plástico (se tiñe con el color del asiento), 0 = metal del soporte
  const paint = (geo: THREE.BufferGeometry, k: number) => {
    geo.setAttribute('aPlastic', new THREE.Float32BufferAttribute(new Float32Array(geo.getAttribute('position').count).fill(k), 1));
    return geo;
  };
  paint(shell, 1);
  if (detail === 'far') return shell;

  // soporte: pata central bajo el asiento y brazo hasta el respaldo
  const metal = [
    new THREE.BoxGeometry(0.06, 0.4, 0.05).translate(0, 0.2, -0.02),
    new THREE.BoxGeometry(0.05, 0.03, 0.34).translate(0, 0.415, 0.02),
    new THREE.BoxGeometry(0.22, 0.03, 0.18).translate(0, 0.015, -0.02),
  ].map(b => { const n = b.toNonIndexed(); n.deleteAttribute('uv'); return paint(n, 0); });
  const all = [shell, ...metal];
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'aPlastic']) {
    const size = name === 'aPlastic' ? 1 : 3;
    const parts = all.map(x => x.getAttribute(name).array as Float32Array);
    const arr = new Float32Array(parts.reduce((n, a) => n + a.length, 0));
    let o = 0;
    for (const a of parts) { arr.set(a, o); o += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}
