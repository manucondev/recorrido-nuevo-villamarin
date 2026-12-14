import * as THREE from 'three';
import { DenoiseMaterial, WebGLPathTracer } from 'three-gpu-pathtracer';
import { GenerateMeshBVHWorker } from 'three-mesh-bvh/worker';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * «Foto HD»: la misma vista calculada con trazado de rayos (three-gpu-pathtracer) en vez de en tiempo
 * real. La luz rebota de verdad (gradas iluminadas por el césped, sombras suaves del cielo, sol filtrado
 * por la cubierta), que es lo que hace que los renders del club parezcan fotos.
 *
 * El trazador no entiende las piezas que el visor dibuja con trucos de GPU, así que se le prepara una
 * copia de la escena:
 *  - las mallas instanciadas (asientos, público, árboles) se convierten en geometría normal, solo las
 *    copias que salen en la foto o están cerca, con su color horneado en los vértices;
 *  - el color que el visor pinta en el sombreador (camisetas a rayas, piel, pelo, soporte del asiento) se
 *    calcula aquí igual, vértice a vértice;
 *  - los materiales básicos (farolas, luces) pasan a materiales que emiten luz.
 */

export interface PhotoLight {
  /** Cielo equirectangular en HDR: fondo y luz ambiente */
  environment: THREE.Texture;
  environmentIntensity: number;
  /** Luces directas además del cielo (el sol al atardecer, los focos de noche) */
  lights: THREE.Light[];
  exposure: number;
}

export interface PhotoOptions {
  width: number;
  height: number;
  /** Fracción del tamaño a la que se calcula (luego se escala): menos píxeles, más muestras por píxel */
  scale: number;
  /** Muestras por píxel que se acumulan como máximo */
  samples: number;
  /** Tiempo máximo en milisegundos; se para al llegar a uno de los dos límites */
  budgetMs: number;
  onProgress?: (fraction: number, stage: 'preparando' | 'compilando' | 'revelando') => void;
}

const LINEAR_ZERO = 1e-8;
/** Datos de la última foto (muestras y tiempo), para depurar */
export const stats = { samples: 0, ms: 0 };

/** Color de cada vértice de una persona del público, como lo pinta el sombreador de crowd.ts */
function crowdColor(part: number, x: number, y: number, z: number, shirt: THREE.Color, kind: number, occ: number, seat: number, out: THREE.Color) {
  const fract = (v: number) => v - Math.floor(v);
  const seed = fract(Math.sin(seat * 12.9898) * 43758.5453);
  if (part < 0.5) {
    if (kind > 0.5) { if (fract(x * 12 + 0.25) < 0.5) out.setRGB(0, 0.3, 0.07); else out.setRGB(0.86, 0.86, 0.84); }
    else out.copy(shirt);
  } else if (part < 1.5) {
    const t = fract(seed * 7.31);
    const skin = t < 0.35 ? [0.8, 0.58, 0.45] : t < 0.7 ? [0.66, 0.45, 0.32] : t < 0.88 ? [0.45, 0.3, 0.2] : [0.27, 0.17, 0.11];
    const h = fract(seed * 3.17);
    const hair = h < 0.45 ? [0.06, 0.04, 0.03] : h < 0.75 ? [0.2, 0.12, 0.06] : h < 0.9 ? [0.45, 0.42, 0.4] : [0.55, 0.4, 0.18];
    const bald = fract(seed * 9.7) >= 0.93;
    const longH = fract(seed * 4.91);
    const isHair = !bald && (y > 1.135 || (z < -0.085 && y > 1.03 - longH * 0.05));
    out.setRGB(...((isHair ? hair : skin) as [number, number, number]));
  } else {
    const p = fract(seed * 5.13);
    out.setRGB(...((p < 0.5 ? [0.08, 0.1, 0.16] : p < 0.8 ? [0.06, 0.06, 0.07] : [0.35, 0.33, 0.3]) as [number, number, number]));
  }
  return out.multiplyScalar(occ);
}

/**
 * Pasa una malla instanciada a geometría normal con las copias que interesan y el color de cada copia
 * en los vértices. `pick` dice, para cada copia, si se omite (0), si va con la geometría simple `alt` (1)
 * o con la propia de la malla (2).
 */
function expandInstances(mesh: THREE.InstancedMesh, pick: (p: THREE.Vector3, i: number) => 0 | 1 | 2, alt?: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
  const geos = [flat(alt ?? mesh.geometry), flat(mesh.geometry)];
  const shirtA = mesh.geometry.getAttribute('aShirt') as THREE.InstancedBufferAttribute | undefined;
  const kindA = mesh.geometry.getAttribute('aKind'), occA = mesh.geometry.getAttribute('aOcc'), seatA = mesh.geometry.getAttribute('aSeat');

  const m = new THREE.Matrix4(), nm = new THREE.Matrix3(), world = new THREE.Matrix4();
  const at = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
  const inst = new THREE.Color(), c = new THREE.Color(), shirt = new THREE.Color(), tmp = new THREE.Color();
  const chosen: [number, THREE.BufferGeometry][] = [];
  let verts = 0;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    if (hiddenMatrix(m)) continue;
    at.setFromMatrixPosition(world.multiplyMatrices(mesh.matrixWorld, m));
    const k = pick(at, i);
    if (!k) continue;
    const g = geos[k - 1]!;
    chosen.push([i, g]);
    verts += g.getAttribute('position').count;
  }
  if (!chosen.length) return null;

  const P = new Float32Array(verts * 3), N = new Float32Array(verts * 3), C = new Float32Array(verts * 4);
  let o = 0, oc = 0;
  for (const [i, g] of chosen) {
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
    const vcol = g.getAttribute('color'), plastic = g.getAttribute('aPlastic'), part = g.getAttribute('part');
    mesh.getMatrixAt(i, m);
    world.multiplyMatrices(mesh.matrixWorld, m);
    nm.getNormalMatrix(world);
    if (mesh.instanceColor) mesh.getColorAt(i, inst); else inst.setRGB(1, 1, 1);
    if (shirtA) shirt.setRGB(shirtA.getX(i), shirtA.getY(i), shirtA.getZ(i));
    for (let k = 0; k < pos.count; k++, o += 3, oc += 4) {
      v.fromBufferAttribute(pos, k);
      if (part && shirtA) crowdColor(part.getX(k), v.x, v.y, v.z, shirt, kindA!.getX(i), occA!.getX(i), seatA!.getX(i), c);
      else {
        c.copy(inst);
        if (vcol) c.multiply(tmp.setRGB(vcol.getX(k), vcol.getY(k), vcol.getZ(k)));
        if (plastic && plastic.getX(k) < 0.5) c.setRGB(0.22, 0.23, 0.25); // soporte metálico del asiento
      }
      v.applyMatrix4(world);
      n.fromBufferAttribute(nor, k).applyMatrix3(nm).normalize();
      P[o] = v.x; P[o + 1] = v.y; P[o + 2] = v.z;
      N[o] = n.x; N[o + 1] = n.y; N[o + 2] = n.z;
      C[oc] = c.r; C[oc + 1] = c.g; C[oc + 2] = c.b; C[oc + 3] = 1;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.BufferAttribute(C, 4));
  return g;
}

/**
 * El trazador (0.0.28) pierde los colores de vértice RGB al juntar geometrías: solo copia bien los RGBA.
 * Se le da una geometría gemela con el color en RGBA (el resto de atributos se comparte).
 */
function withRGBA(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const col = g.getAttribute('color');
  if (!col || col.itemSize === 4) return g;
  const twin = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(g.attributes)) if (k !== 'color') twin.setAttribute(k, a);
  if (g.index) twin.setIndex(g.index);
  for (const gr of g.groups) twin.addGroup(gr.start, gr.count, gr.materialIndex);
  const rgba = new Float32Array(col.count * 4);
  for (let i = 0; i < col.count; i++) rgba.set([col.getX(i), col.getY(i), col.getZ(i), 1], i * 4);
  twin.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  twin.userData.twin = true;
  return twin;
}

/** Copia escondida (matriz de escala cero, como hacen los niveles de detalle del visor) */
function hiddenMatrix(m: THREE.Matrix4) {
  const e = m.elements;
  return Math.abs(e[0]!) + Math.abs(e[1]!) + Math.abs(e[4]!) + Math.abs(e[5]!) + Math.abs(e[10]!) < LINEAR_ZERO;
}

/** Material que entiende el trazador: los estándar valen tal cual; los básicos pasan a emitir luz */
function photoMaterial(src: THREE.Material, vertexColors: boolean): THREE.Material | null {
  if (src instanceof THREE.MeshStandardMaterial) {
    if (!vertexColors || src.vertexColors) return src;
    const m = src.clone();
    m.vertexColors = true;
    return m;
  }
  if (src instanceof THREE.MeshBasicMaterial) {
    return new THREE.MeshStandardMaterial({ color: 0x000000, emissive: src.color, emissiveMap: src.map, emissiveIntensity: 1, vertexColors, side: src.side });
  }
  return null;
}

/** Copia de la escena preparada para el trazador, con lo que se ve desde `camera` */
export function buildPhotoScene(source: THREE.Scene, camera: THREE.PerspectiveCamera, light: PhotoLight): THREE.Scene {
  source.updateMatrixWorld(true);
  const out = new THREE.Scene();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const sphere = new THREE.Sphere(new THREE.Vector3(), 1.5);
  const eye = camera.position;
  // Siempre lo que está alrededor de la cámara (tapa luz y se refleja); lejos, solo lo que sale en el encuadre
  const seen = (p: THREE.Vector3) => p.distanceToSquared(eye) < 30 * 30 || frustum.intersectsSphere(sphere.set(p, 1.5));
  // Niveles de detalle propios de la foto: la figura detallada solo muy cerca, que es donde se nota
  const crowdFar = source.getObjectByName('publico') as THREE.InstancedMesh | undefined;
  const seatsFar = source.getObjectByName('asientos') as THREE.InstancedMesh | undefined;
  const tmpM = new THREE.Matrix4();
  const occupied = (i: number) => !!crowdFar && crowdFar.visible && i < crowdFar.count && (crowdFar.getMatrixAt(i, tmpM), !hiddenMatrix(tmpM));
  const near = (p: THREE.Vector3, r: number) => p.distanceToSquared(eye) < r * r;
  const rules: Record<string, { pick: (p: THREE.Vector3, i: number) => 0 | 1 | 2; alt?: THREE.BufferGeometry }> = {
    'asientos-cerca': { pick: p => (!seen(p) ? 0 : near(p, 9) ? 2 : 1), alt: seatsFar?.geometry },
    'publico-cerca': { pick: p => (!seen(p) ? 0 : near(p, 7) ? 2 : 1), alt: crowdFar?.geometry },
    // asiento lejano con alguien sentado: la persona lo tapa casi entero
    asientos: { pick: (p, i) => (!seen(p) || (occupied(i) && !near(p, 30)) ? 0 : 2) },
  };
  const defaultRule: { pick: (p: THREE.Vector3, i: number) => 0 | 1 | 2; alt?: THREE.BufferGeometry } = { pick: p => (seen(p) ? 2 : 0) };

  source.traverseVisible(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || o.name === 'cielo') return;
    const src = Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
      const rule = rules[o.name] ?? defaultRule;
      const g = expandInstances(mesh as THREE.InstancedMesh, rule.pick, rule.alt);
      const mat = g && photoMaterial(src, true);
      if (g && mat) {
        const copy = new THREE.Mesh(g, mat);
        copy.matrixAutoUpdate = false;
        copy.userData.ownGeometry = true;
        out.add(copy);
      }
      return;
    }
    const mat = Array.isArray(mesh.material) ? mesh.material.map(m => photoMaterial(m, false) ?? m) : photoMaterial(src, false);
    if (!mat) return;
    const geo = withRGBA(mesh.geometry);
    const copy = new THREE.Mesh(geo, mat as THREE.Material);
    if (geo !== mesh.geometry) copy.userData.ownGeometry = true;
    copy.matrixAutoUpdate = false;
    copy.matrix.copy(mesh.matrixWorld);
    copy.matrixWorld.copy(mesh.matrixWorld);
    out.add(copy);
  });

  out.environment = light.environment;
  out.background = light.environment;
  out.environmentIntensity = light.environmentIntensity;
  out.backgroundIntensity = light.environmentIntensity;
  for (const l of light.lights) {
    const c = l.clone();
    c.matrixWorld.copy(l.matrixWorld);
    out.add(c);
    const t = (l as THREE.SpotLight | THREE.DirectionalLight).target;
    if (t) { const tc = t.clone(); out.add(tc); (c as THREE.SpotLight).target = tc; }
  }
  out.updateMatrixWorld(true);
  return out;
}

/**
 * Calcula la foto: prepara la escena, acumula muestras hasta el límite y devuelve la imagen ya revelada
 * (curva ACES y sRGB, como el visor) en un lienzo del tamaño pedido.
 */
export async function renderPhotoHD(
  renderer: THREE.WebGLRenderer, source: THREE.Scene, camera: THREE.PerspectiveCamera, light: PhotoLight, opt: PhotoOptions,
): Promise<HTMLCanvasElement> {
  opt.onProgress?.(0, 'preparando');
  await new Promise(r => setTimeout(r, 30)); // que el aviso se pinte antes del trabajo pesado
  const cam = camera.clone();
  cam.aspect = opt.width / opt.height;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  const photoScene = buildPhotoScene(source, cam, light);

  const tracer = new WebGLPathTracer(renderer);
  const worker = new GenerateMeshBVHWorker();
  tracer.setBVHWorker(worker);
  // BVH: SAH con hojas de varios triángulos se construye bastante antes que el de un triángulo por hoja
  // (el de por defecto) y traza casi igual de rápido
  (tracer as unknown as { _generator: { bvhOptions: object } })._generator.bvhOptions = { maxLeafTris: 4 };
  tracer.renderToCanvas = false;
  tracer.synchronizeRenderSize = false;
  tracer.renderDelay = 0;
  tracer.minSamples = 0;
  tracer.fadeDuration = 0;
  tracer.bounces = 4;
  tracer.filterGlossyFactor = 0.5;
  // por teselas: cada paso de GPU es corto y el navegador no da la GPU por colgada (pierde el contexto)
  tracer.tiles.set(4, 6);
  tracer.textureSize.set(512, 512);
  // el tamaño de la imagen va por dentro: la API pública lo ata al lienzo
  (tracer as unknown as { _pathTracer: { setSize(w: number, h: number): void } })._pathTracer.setSize(Math.round(opt.width * opt.scale), Math.round(opt.height * opt.scale));

  // Si la GPU se cuelga, el navegador pierde el contexto: se para en vez de seguir lanzando trabajo
  let lost = false;
  const onLost = () => { lost = true; };
  renderer.domElement.addEventListener('webglcontextlost', onLost);
  try {
    await tracer.setSceneAsync(photoScene, cam, { onProgress: p => opt.onProgress?.(p * 0.99, 'preparando') });
    // El sombreador del trazador tarda en compilar la primera vez: el tiempo de la foto cuenta después
    tracer.renderSample();
    while (!lost && (tracer as unknown as { isCompiling: boolean }).isCompiling) {
      opt.onProgress?.(0, 'compilando');
      await new Promise(r => setTimeout(r, 100));
    }
    const start = performance.now();
    while (!lost && tracer.samples < opt.samples && performance.now() - start < opt.budgetMs) {
      tracer.renderSample();
      opt.onProgress?.(Math.min(1, Math.max(tracer.samples / opt.samples, (performance.now() - start) / opt.budgetMs)), 'revelando');
      await new Promise(r => requestAnimationFrame(r));
    }
    stats.samples = tracer.samples;
    stats.ms = performance.now() - start;
    (globalThis as { __hdStats?: typeof stats }).__hdStats = { ...stats };
    if (lost) throw new Error('Se perdió el contexto WebGL durante la foto HD');
    return develop(renderer, tracer.target.texture, opt.width, opt.height, light.exposure);
  } finally {
    renderer.domElement.removeEventListener('webglcontextlost', onLost);
    tracer.dispose();
    worker.dispose();
    photoScene.traverse(o => {
      // solo se libera lo creado aquí (geometrías expandidas); el resto es de la escena del visor
      if (o.userData.ownGeometry) (o as THREE.Mesh).geometry.dispose();
    });
  }
}

/** Revela la imagen acumulada (lineal) en un lienzo con la misma curva que el visor */
function develop(renderer: THREE.WebGLRenderer, tex: THREE.Texture, w: number, h: number, exposure: number): HTMLCanvasElement {
  const size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio();
  const prev = { tm: renderer.toneMapping, ex: renderer.toneMappingExposure, target: renderer.getRenderTarget() };
  // filtro de ruido que respeta los bordes (el que trae la librería): limpia el grano de las zonas en sombra
  const quad = new FullScreenQuad(new DenoiseMaterial({ map: tex, sigma: 2.5, kSigma: 1, threshold: 0.12 }));
  renderer.setRenderTarget(null);
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
  quad.render(renderer);
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d')!.drawImage(renderer.domElement, 0, 0, w, h);
  renderer.toneMapping = prev.tm;
  renderer.toneMappingExposure = prev.ex;
  renderer.setRenderTarget(prev.target);
  renderer.setPixelRatio(pr);
  renderer.setSize(size.x, size.y, false);
  quad.dispose();
  (quad.material as THREE.Material).dispose();
  return out;
}
