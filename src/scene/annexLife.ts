import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { leafCrown, leafMaterial } from './foliage';
import { peopleMesh, seatedPerson, standingPerson } from './people';
import { addElevatedLights } from './streetLight';

/**
 * Vida en las terrazas del anexo: cada planta tiene su uso, como en un edificio de verdad.
 *  - Terraza 0 (la más grande, sobre la plaza): bar con quiosco acristalado, mesas con sombrilla y gente.
 *  - Terraza 1: jardín con parterres de formas distintas, árboles, bancos y gente paseando.
 *  - Terraza 2: restaurante, mesas de dos en dos bajo sombrillas grandes.
 *  - Terraza 3: jardín más tranquilo, con una pérgola.
 * La jardinera del borde nunca es igual: el arbusto va a rachas (tramos densos, huecos, macetas sueltas).
 *
 * Mesas y sillas, arbustos y macetas son modelos de Poly Haven (CC0, public/props/); se cargan aparte y
 * mientras tanto la terraza ya tiene su forma (jardineras, sombrillas, gente).
 */
export interface Terrace {
  index: number;
  /** cota del suelo de la terraza */
  y: number;
  xFrom: number; xTo: number;
  /** zFrom: contra el cristal de la planta de arriba; zTo: borde que da a la plaza */
  zFrom: number; zTo: number;
}

type Kind = 'bar' | 'jardin' | 'restaurante' | 'jardin-tranquilo';
const KINDS: Kind[] = ['bar', 'jardin', 'restaurante', 'jardin-tranquilo'];

const m4 = (x: number, y: number, z: number, yaw = 0, s: number | THREE.Vector3 = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), typeof s === 'number' ? new THREE.Vector3(s, s, s) : s);

/** Ruido 1D suave, para que la densidad de la jardinera vaya a rachas */
function noise1(x: number, seed: number) {
  const h = (i: number) => { const v = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return v - Math.floor(v); };
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

interface Placed { shrubs: THREE.Matrix4[]; tables: THREE.Matrix4[]; pots: THREE.Matrix4[] }

export function buildTerraceLife(terraces: Terrace[], toWorld = new THREE.Matrix4()): THREE.Group {
  const group = new THREE.Group();
  group.name = 'terrazas-vida';
  let seed = 2024;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const between = (a: number, b: number) => a + rnd() * (b - a);

  const white: THREE.BufferGeometry[] = [], soil: THREE.BufferGeometry[] = [], wood: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = [];
  const kioskGlass: THREE.BufferGeometry[] = [], kiosks: [number, number][] = [];
  const crowns: THREE.Matrix4[] = [], trunks: THREE.Matrix4[] = [], hedge: THREE.Matrix4[] = [];
  const umbrellas: { m: THREE.Matrix4; color: number; size: number }[] = [];
  const bulbs: THREE.Matrix4[] = [];
  const standing: THREE.Matrix4[] = [], seated: THREE.Matrix4[] = [];
  const placed: Placed = { shrubs: [], tables: [], pots: [] };
  const box = (list: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0) =>
    list.push(new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, y, z));

  /** ¿Libre este punto? (radio en metros) */
  const taken: [number, number, number][] = [];
  const free = (x: number, z: number, r: number) => taken.every(([a, b, rr]) => Math.hypot(a - x, b - z) > r + rr);
  const take = (x: number, z: number, r: number) => taken.push([x, z, r]);

  /** Juego de mesa con dos sillas, con o sin gente; las sillas del modelo están a ±0,55 m en z */
  const tableSet = (x: number, y: number, z: number, yaw: number, people: number) => {
    placed.tables.push(m4(x, y, z, yaw));
    const chairs = [[0, 0.62, Math.PI], [0, -0.62, 0]] as const;
    chairs.slice(0, people).forEach(([cx, cz, face]) => {
      const p = new THREE.Vector3(cx, 0, cz).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      // sentado en la silla mirando a la mesa (la figura mira a +z)
      seated.push(m4(x + p.x, y, z + p.z, yaw + face + between(-0.25, 0.25), between(0.94, 1.05)));
    });
  };

  const umbrella = (x: number, y: number, z: number, size: number, color: number) => {
    umbrellas.push({ m: m4(x, y, z, between(0, Math.PI / 2)), color, size });
    bulbs.push(m4(x, y + 2.25, z));
  };

  const standingGroup = (x: number, y: number, z: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + between(-0.3, 0.3), r = n > 1 ? between(0.45, 0.7) : 0;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      // mirando hacia el centro del corrillo
      standing.push(m4(px, y, pz, Math.atan2(x - px, z - pz) + between(-0.4, 0.4), between(0.93, 1.07)));
    }
  };

  const bench = (x: number, y: number, z: number, yaw: number, sitters: number) => {
    box(white, 1.9, 0.4, 0.55, x, y + 0.2, z, yaw);
    for (let k = 0; k < 4; k++) {
      const off = new THREE.Vector3(0, 0, -0.2 + k * 0.135).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      box(wood, 1.9, 0.05, 0.11, x + off.x, y + 0.43, z + off.z, yaw);
    }
    for (let k = 0; k < sitters; k++) {
      const off = new THREE.Vector3(-0.45 + k * 0.9, 0, -0.18).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      seated.push(m4(x + off.x, y - 0.02, z + off.z, yaw + between(-0.2, 0.2), between(0.94, 1.05)));
    }
  };

  /** Parterre elevado de forma irregular (elipse deformada) con arbustos y algún árbol */
  const bed = (x: number, y: number, z: number, rx: number, rz: number, trees: number) => {
    const pts: THREE.Vector2[] = [];
    const wob = between(0, 10);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2, k = 1 + 0.12 * Math.sin(a * 3 + wob) + 0.06 * Math.sin(a * 5 - wob);
      pts.push(new THREE.Vector2(Math.cos(a) * rx * k, Math.sin(a) * rz * k));
    }
    const shape = new THREE.Shape(pts);
    white.push(new THREE.ExtrudeGeometry(shape, { depth: 0.45, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2 }).rotateX(-Math.PI / 2).translate(x, y, z));
    const inner = new THREE.Shape(pts.map(p => p.clone().multiplyScalar(0.9)));
    soil.push(new THREE.ShapeGeometry(inner).rotateX(-Math.PI / 2).translate(x, y + 0.53, z));
    const n = Math.round(rx * rz * between(0.8, 1.3));
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 0.8;
      placed.shrubs.push(m4(x + Math.cos(a) * rx * r, y + 0.5, z + Math.sin(a) * rz * r, rnd() * 6.3, between(0.55, 1.0)));
    }
    for (let i = 0; i < trees; i++) {
      const a = rnd() * Math.PI * 2, r = trees > 1 ? 0.45 : 0;
      const tx = x + Math.cos(a) * rx * r, tz = z + Math.sin(a) * rz * r, h = between(3.2, 4.6), cr = between(1.8, 2.6);
      trunks.push(m4(tx, y + 0.5, tz, 0, new THREE.Vector3(1, h, 1)));
      crowns.push(m4(tx, y + 0.5 + h + cr * 0.55, tz, rnd() * 6.3, new THREE.Vector3(cr, cr * between(0.8, 1), cr)));
    }
    take(x, z, Math.max(rx, rz) + 0.6);
  };

  terraces.forEach(T => {
    const kind = KINDS[T.index] ?? 'jardin';
    const { y, xFrom, xTo, zFrom, zTo } = T;
    taken.length = 0;

    // Jardinera del borde: tramos con arbusto denso, otros con matas sueltas y algún hueco con maceta
    const pz = zTo - 1.6;
    box(white, xTo - xFrom, 0.9, 2.2, (xFrom + xTo) / 2, y + 0.45, pz);
    soil.push(new THREE.PlaneGeometry(xTo - xFrom - 0.3, 1.9).rotateX(-Math.PI / 2).translate((xFrom + xTo) / 2, y + 0.91, pz));
    for (let x = xFrom + 0.8; x < xTo - 0.8; x += between(0.7, 1.3)) {
      const dens = noise1(x / 7, T.index * 3 + 1);
      if (rnd() > 0.5 + dens * 0.6) continue; // rachas: tramos llenos y algún claro
      // masa de hojas (seto) más alta donde la racha es densa; de vez en cuando un arbusto suelto
      if (rnd() < 0.8) hedge.push(m4(x, y + 1.0 + 0.3 * dens, pz + between(-0.3, 0.3), rnd() * 6.3, new THREE.Vector3(between(0.95, 1.35), between(0.5, 0.75) + dens * 0.4, between(0.85, 1.05))));
      else placed.shrubs.push(m4(x, y + 0.9, pz + between(-0.5, 0.5), rnd() * 6.3, between(0.6, 0.9)));
    }
    take((xFrom + xTo) / 2, pz, 0); // (la jardinera se comprueba por z abajo)
    const inside = (x: number, z: number, r: number) => x > xFrom + r && x < xTo - r && z > zFrom + 1 + r && z < pz - 1.3 - r;

    if (kind === 'bar') {
      // Quiosco acristalado contra el muro de atrás, con barra y toldo
      const kx = xFrom + (xTo - xFrom) * 0.62, kz = zFrom + 3.2, kw = 11, kd = 5;
      kioskGlass.push(new THREE.BoxGeometry(kw, 3.1, kd).translate(kx, y + 1.55, kz));
      kiosks.push([kx, kz + kd / 2 + 3]);
      box(white, kw + 2.4, 0.35, kd + 2.6, kx, y + 3.3, kz + 0.6);
      box(wood, kw - 1, 1.1, 0.7, kx, y + 0.55, kz + kd / 2 + 0.5);
      take(kx, kz + 1, 7.5);
      // gente en la barra y corrillos de pie
      for (let i = 0; i < 6; i++) standing.push(m4(kx - kw / 2 + 1.2 + i * 1.6 + between(-0.3, 0.3), y, kz + kd / 2 + 1.35, Math.PI + between(-0.4, 0.4), between(0.93, 1.07)));
      for (let g = 0; g < 4; g++) {
        const x = between(xFrom + 4, xTo - 4), z = between(zFrom + 9, pz - 3);
        if (!free(x, z, 1.5)) continue;
        standingGroup(x, y, z, 2 + Math.floor(rnd() * 3));
        take(x, z, 1.2);
      }
      // Mesas sueltas, unas con sombrilla y otras al aire
      for (let tries = 0, n = 0; tries < 300 && n < 18; tries++) {
        const x = between(xFrom + 2, xTo - 2), z = between(zFrom + 2, pz - 2);
        if (!inside(x, z, 1.4) || !free(x, z, 1.5)) continue;
        tableSet(x, y, z, rnd() * Math.PI, rnd() < 0.8 ? 1 + Math.floor(rnd() * 2) : 0);
        if (rnd() < 0.7) umbrella(x, y, z, between(2.6, 3.0), rnd() < 0.75 ? 0xf2ede2 : 0x2c5e45);
        take(x, z, 1.5);
        n++;
      }
    } else if (kind === 'restaurante') {
      // Filas de mesas de dos en dos, cada pareja bajo una sombrilla grande
      const cols = Math.floor((xTo - xFrom - 6) / 7);
      for (let c = 0; c < cols; c++) for (let r = 0; r < 3; r++) {
        const x = xFrom + 4 + c * 7 + between(-0.3, 0.3), z = zFrom + 5 + r * 6 + between(-0.3, 0.3);
        if (!inside(x, z, 2) || rnd() < 0.15) continue;
        tableSet(x - 0.9, y, z, Math.PI / 2, rnd() < 0.75 ? 2 : 1);
        tableSet(x + 0.9, y, z, Math.PI / 2, rnd() < 0.5 ? 2 : 0);
        umbrella(x, y, z, 3.6, 0xe8e1d2);
        take(x, z, 2.6);
      }
      for (let i = 0; i < 6; i++) {
        const x = between(xFrom + 3, xTo - 3), z = between(zFrom + 2, pz - 2);
        if (inside(x, z, 0.5) && free(x, z, 0.6)) { placed.pots.push(m4(x, y, z, rnd() * 6.3, between(1.6, 2.2))); take(x, z, 0.6); }
      }
      standingGroup(xFrom + (xTo - xFrom) * 0.3, y, pz - 2.5, 3);
    } else {
      // Jardín: parterres de tamaños distintos y bancos mirando al paseo
      const beds = kind === 'jardin' ? 4 : 3;
      for (let i = 0, tries = 0; i < beds && tries < 80; tries++) {
        const rx = between(2.4, 5.5), rz = between(2, 4.2);
        const x = between(xFrom + rx + 1, xTo - rx - 1), z = between(zFrom + rz + 1.5, pz - rz - 2);
        if (!inside(x, z, 0) || !free(x, z, Math.max(rx, rz) + 1.6)) continue;
        bed(x, y, z, rx, rz, kind === 'jardin' ? 1 + Math.floor(rnd() * 2) : Math.floor(rnd() * 2));
        const yaw = rnd() * Math.PI * 2, bx = x + Math.cos(yaw) * (Math.max(rx, rz) + 1.1), bz = z + Math.sin(yaw) * (Math.max(rx, rz) + 1.1);
        if (inside(bx, bz, 1)) bench(bx, y, bz, -yaw + Math.PI / 2, Math.floor(rnd() * 3));
        i++;
      }
      if (kind === 'jardin-tranquilo') {
        // Pérgola de listones
        const px0 = xFrom + (xTo - xFrom) * 0.25, pzc = zFrom + 4;
        for (let i = 0; i < 4; i++) box(metal, 0.12, 2.8, 0.12, px0 + (i % 2) * 8, y + 1.4, pzc + Math.floor(i / 2) * 3.4);
        for (let i = 0; i < 16; i++) box(wood, 0.1, 0.18, 3.8, px0 + i * 0.53, y + 2.9, pzc + 1.7);
        for (let i = 0; i < 2; i++) tableSet(px0 + 2 + i * 4, y, pzc + 1.7, 0, 2);
      }
      for (let g = 0; g < (kind === 'jardin' ? 4 : 2); g++) {
        const x = between(xFrom + 3, xTo - 3), z = between(zFrom + 2, pz - 2);
        if (!inside(x, z, 1) || !free(x, z, 1)) continue;
        standingGroup(x, y, z, 1 + Math.floor(rnd() * 3));
        take(x, z, 1);
      }
    }
  });

  // ---------- Mallas ----------
  const merged = (list: THREE.BufferGeometry[], mat: THREE.Material, name: string) => {
    if (!list.length) return;
    const g = mergeGeometries(list.map(x => { const n = x.index ? x.toNonIndexed() : x; for (const a of Object.keys(n.attributes)) if (a !== 'position' && a !== 'normal') n.deleteAttribute(a); return n; }))!;
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };
  merged(white, new THREE.MeshStandardMaterial({ color: 0xeceae4, roughness: 0.55, envMapIntensity: 0.3 }), 'terrazas-jardineras');
  // tapizante verde bajo los setos: desde lejos la jardinera se lee como una franja verde, como en el render
  merged(soil, new THREE.MeshStandardMaterial({ color: 0x33472a, roughness: 1, envMapIntensity: 0.1 }), 'terrazas-tierra');
  merged(wood, new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.7, envMapIntensity: 0.2 }), 'terrazas-madera');
  merged(metal, new THREE.MeshStandardMaterial({ color: 0x2b2e31, roughness: 0.5, metalness: 0.6 }), 'terrazas-metal');
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1a2024, roughness: 0.1, metalness: 0.3, emissive: 0xffd3a0, emissiveIntensity: 0.15, envMapIntensity: 0.8 });
  glassMat.name = 'vidrio-quiosco';
  merged(kioskGlass, glassMat, 'quiosco');

  // Sombrillas: tela de cuatro aguas con faldón, mástil y pie
  if (umbrellas.length) {
    const canopy = mergeGeometries([
      new THREE.ConeGeometry(Math.SQRT2 / 2, 0.32, 4, 1, true).rotateY(Math.PI / 4).translate(0, 2.5, 0).toNonIndexed(),
      new THREE.CylinderGeometry(Math.SQRT2 / 2, Math.SQRT2 / 2, 0.14, 4, 1, true).rotateY(Math.PI / 4).translate(0, 2.27, 0).toNonIndexed(),
    ].map(g => { g.deleteAttribute('uv'); return g; }))!;
    canopy.computeVertexNormals();
    const fabric = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, side: THREE.DoubleSide, envMapIntensity: 0.3 });
    const cMesh = new THREE.InstancedMesh(canopy, fabric, umbrellas.length);
    const pole = mergeGeometries([
      new THREE.CylinderGeometry(0.03, 0.03, 2.5, 6).translate(0, 1.25, 0),
      new THREE.CylinderGeometry(0.28, 0.3, 0.08, 12).translate(0, 0.04, 0),
    ])!;
    const pMesh = new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ color: 0x3a3a38, roughness: 0.4, metalness: 0.7 }), umbrellas.length);
    const c = new THREE.Color();
    umbrellas.forEach((u, i) => {
      const s = new THREE.Vector3(), q = new THREE.Quaternion(), p = new THREE.Vector3();
      u.m.decompose(p, q, s);
      cMesh.setMatrixAt(i, new THREE.Matrix4().compose(p, q, new THREE.Vector3(u.size, 1, u.size)));
      cMesh.setColorAt(i, c.setHex(u.color).multiplyScalar(0.92 + rnd() * 0.1));
      pMesh.setMatrixAt(i, u.m);
    });
    cMesh.castShadow = pMesh.castShadow = true;
    cMesh.receiveShadow = true;
    group.add(cMesh, pMesh);
    // bombilla cálida bajo cada sombrilla, solo de noche (setMood la enciende)
    const b = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc27a).multiplyScalar(4) }), bulbs.length);
    bulbs.forEach((m, i) => b.setMatrixAt(i, m));
    b.name = 'bombillas-terraza';
    b.visible = false;
    group.add(b);
  }

  // Árboles de los parterres (mismas copas de hojas que el barrio)
  if (crowns.length) {
    const leaves = leafMaterial();
    const cm = new THREE.InstancedMesh(leafCrown(200, 17), leaves, crowns.length);
    crowns.forEach((m, i) => cm.setMatrixAt(i, m));
    const tm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.13, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 1 }), trunks.length);
    trunks.forEach((m, i) => tm.setMatrixAt(i, m));
    cm.castShadow = tm.castShadow = true;
    group.add(cm, tm);
  }

  if (hedge.length) {
    const hm = new THREE.InstancedMesh(leafCrown(120, 23, 1), leafMaterial(), hedge.length);
    const c = new THREE.Color();
    hedge.forEach((m, i) => { hm.setMatrixAt(i, m); hm.setColorAt(i, c.setScalar(1.0 + rnd() * 0.35)); });
    hm.castShadow = true;
    group.add(hm);
  }
  if (standing.length) group.add(peopleMesh(standingPerson(), standing, 31));
  if (seated.length) group.add(peopleMesh(seatedPerson(), seated, 77));

  // luz cálida de noche bajo cada sombrilla y delante del quiosco (el mapa de luz va en coordenadas del mundo)
  const world = (x: number, z: number) => new THREE.Vector3(x, 0, z).applyMatrix4(toWorld);
  addElevatedLights([
    ...bulbs.map(m => { const p = world(m.elements[12], m.elements[14]); return { x: p.x, z: p.z, r: 5.5, k: 0.55 }; }),
    ...kiosks.map(([x, z]) => { const p = world(x, z); return { x: p.x, z: p.z, r: 13, k: 0.8 }; }),
  ]);
  group.userData.ready = loadProps(group, placed);
  return group;
}

/** Modelos de Poly Haven: una InstancedMesh por pieza del modelo, con su transformación horneada */
async function loadProps(group: THREE.Group, placed: Placed) {
  const loader = new GLTFLoader();
  const base = `${import.meta.env.BASE_URL}props/`;
  const instance = async (file: string, list: THREE.Matrix4[], pick?: (i: number, parts: number) => number) => {
    if (!list.length) return;
    const scene = (await loader.loadAsync(base + file)).scene;
    scene.updateMatrixWorld(true);
    const parts: THREE.Mesh[] = [];
    scene.traverse(o => { if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh); });
    // pick: elegir una variante por instancia (el arbusto trae cuatro); si no, todas las piezas juntas
    const lists = parts.map((_, k) => list.filter((_, i) => !pick || pick(i, parts.length) === k));
    parts.forEach((p, k) => {
      const ml = lists[k]!;
      if (!ml.length) return;
      const g = p.geometry.clone().applyMatrix4(p.matrixWorld);
      if (pick) { // las variantes vienen separadas en x: se centran en su pie
        g.computeBoundingBox();
        const bb = g.boundingBox!;
        g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      }
      const mat = p.material as THREE.MeshStandardMaterial;
      // el arbusto trae la máscara de las hojas en un fichero aparte (su color es un jpg sin canal alfa)
      if (file.startsWith('shrub_02') && !mat.alphaMap) {
        mat.alphaMap = new THREE.TextureLoader().load(base + 'shrub_02/textures/shrub_02_alpha_1k.jpg', t => { t.flipY = false; });
        mat.alphaMap.flipY = false;
        mat.alphaTest = 0.5;
        mat.needsUpdate = true;
      }
      const mesh = new THREE.InstancedMesh(g, mat, ml.length);
      ml.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    });
  };
  await Promise.all([
    instance('shrub_02/shrub_02_1k.gltf', placed.shrubs, (i, n) => (i * 7 + 3) % n),
    instance('outdoor_table_chair_set_01/outdoor_table_chair_set_01_1k.gltf', placed.tables),
    instance('potted_plant_02/potted_plant_02_1k.gltf', placed.pots),
  ]).catch(err => console.warn('Sin mobiliario de las terrazas:', err));
}
