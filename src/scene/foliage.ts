import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Vegetación hecha de hojas, no de bolas: cada copa es un montón de tarjetas con un racimo de hojas
 * recortado (textura con transparencia), giradas al azar dentro de una esfera, más un núcleo oscuro que
 * tapa los huecos. Las normales apuntan hacia fuera desde el centro de la copa, así la luz la modela
 * como un volumen blando (lado del sol claro, lado contrario y parte baja en sombra) y el borde queda
 * deshilachado contra el cielo, que es lo que delata un árbol de maqueta.
 */

/**
 * Material de hojas: recorte con alphaTest (y alphaToCoverage, que con el MSAA del postprocesado suaviza el
 * borde de cada hoja), a dos caras y poco reflejo. Lleva vertexColors para la oclusión dentro de la copa.
 */
let photo: { map: THREE.Texture; alpha: THREE.Texture; normal: THREE.Texture } | null = null;
/** Hojas fotografiadas (Poly Haven island_tree_02, CC0): ocho hojas sueltas con su máscara y relieve */
function photoLeaves() {
  if (photo) return photo;
  const L = new THREE.TextureLoader(), base = `${import.meta.env.BASE_URL}tex/island_tree_02_leaves_`;
  const t = (f: string, srgb: boolean) => { const x = L.load(base + f); x.wrapS = x.wrapT = THREE.RepeatWrapping; if (srgb) x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 4; return x; };
  photo = { map: t('diff_1k.jpg', true), alpha: t('alpha_1k.jpg', false), normal: t('nor_gl_1k.jpg', false) };
  return photo;
}

export function leafMaterial() {
  const ph = photoLeaves();
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: ph.map, alphaMap: ph.alpha, normalMap: ph.normal, vertexColors: true, alphaTest: 0.5, alphaToCoverage: true,
    side: THREE.DoubleSide, roughness: 0.7, envMapIntensity: 0.18,
  });
  m.normalScale.set(0.5, 0.5);
  // translucidez: la hoja deja pasar algo de luz, así que la copa recoge un poco más que una superficie opaca
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse *= 1.3;
      reflectedLight.directDiffuse *= 1.15;`);
  };
  return m;
}

/**
 * Copa de radio 1 centrada en el origen: `cards` tarjetas de hojas y un núcleo oscuro.
 * `squash` aplasta en vertical (setos y arbustos).
 */
export function leafCrown(cards = 160, seed = 5, squash = 0.9): THREE.BufferGeometry {
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
  for (let i = 0; i < cards; i++) {
    // repartidas por todo el volumen pero más en la piel de la copa
    const dir = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
    if (dir.lengthSq() > 1 || dir.lengthSq() < 1e-4) { i--; continue; }
    const center = dir.normalize().multiplyScalar(0.35 + 0.6 * Math.pow(rnd(), 0.45));
    center.y *= squash;
    const size = 0.3 + rnd() * 0.16, uo = Math.floor(rnd() * 4) * 0.5, vo = Math.floor(rnd() * 4) * 0.5;
    q.setFromEuler(e.set(rnd() * Math.PI, rnd() * Math.PI, rnd() * Math.PI));
    // normal suavizada: hacia fuera desde el centro, algo inclinada hacia arriba
    const n = center.clone().normalize().multiplyScalar(0.8).add(new THREE.Vector3(0, 0.35, 0)).normalize();
    // oclusión: más oscuro dentro y abajo
    const ao = THREE.MathUtils.clamp(0.35 + 0.55 * center.length() + 0.25 * center.y, 0.25, 1);
    const verts = corners.map(([a, b]) => new THREE.Vector3(a * size, b * size, 0).applyQuaternion(q).add(center));
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const v = verts[k]!, [a, b] = corners[k]!;
      pos.push(v.x, v.y, v.z);
      nor.push(n.x, n.y, n.z);
      // la foto se repite 2×2 en cada tarjeta: 32 hojas de unos 15 cm en vez de 8 enormes
      uv.push(a + 1 + uo, b + 1 + vo);
      col.push(ao, ao, ao);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));

  // núcleo: tapa los huecos para que no se vea el cielo a través del árbol; uv en el centro del racimo (opaco)
  const core = new THREE.IcosahedronGeometry(0.62, 1).toNonIndexed();
  core.scale(1, squash, 1);
  const cn = core.getAttribute('position').count;
  core.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(cn * 2).fill(0.5), 2));
  core.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(cn * 3).fill(0.28), 3));
  core.computeVertexNormals();
  return mergeGeometries([g, core])!;
}
