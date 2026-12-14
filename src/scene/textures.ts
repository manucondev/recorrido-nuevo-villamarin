import * as THREE from 'three';
import { SURFACES } from './surfaces';
import { CONCRETE_MATS } from './bowl';

/**
 * Texturas del entorno (Poly Haven, CC0; ver public/tex/FUENTES.txt). Cada material recibe color,
 * relieve y rugosidad, con el tamaño de la tesela en metros (las geometrías llevan uv en metros).
 */
const SETS: { mat: keyof typeof SURFACES; name: string; meters: number; tint: number; normal?: number; gain?: number }[] = [
  { mat: 'asphalt', name: 'asphalt_02', meters: 5, tint: 0x8d8f94 },
  { mat: 'sidewalk', name: 'concrete_pavement', meters: 3, tint: 0xd8d6d0, normal: 1.3 },
  // carril bici: asfalto teñido de rojo apagado, no pintura lisa
  { mat: 'bike', name: 'asphalt_02', meters: 5, tint: 0xb88a7c },
  { mat: 'court', name: 'concrete_floor_01', meters: 6, tint: 0x8fa894 },
  // explanada y terrazas del anexo: piedra clara, como en los renders (la foto de la baldosa es oscura)
  { mat: 'plaza', name: 'concrete_pavement', meters: 1.8, tint: 0xeeebe4, gain: 1.2, normal: 1.6 },
  // la foto de la teja es naranja muy vivo: tinte terroso apagado (y el desgaste le quita más color)
  { mat: 'tile', name: 'clay_roof_tiles_02', meters: 3, tint: 0xc9a594, normal: 1.4 },
  { mat: 'green', name: 'sparse_grass', meters: 4, tint: 0x9fd07a, gain: 1.35 }, // la foto es hierba seca parda: tirar a verde césped
  // suelo urbano de alrededor (y la explanada del estadio): pavimento gris de losas, como las aceras
  { mat: 'ground', name: 'concrete_pavement', meters: 3, tint: 0xc9c8c3, normal: 1.3 },
  { mat: 'flatRoof', name: 'concrete_floor_01', meters: 5, tint: 0xe6e3dc },
];

export function loadCityTextures(renderer: THREE.WebGLRenderer) {
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const cache = new Map<string, Promise<THREE.Texture>>();
  const load = (file: string, srgb: boolean) => {
    const key = `${file}:${srgb}`;
    if (!cache.has(key)) cache.set(key, loader.loadAsync(`/tex/${file}`).then(t => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = aniso;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }));
    return cache.get(key)!;
  };
  // Hormigón visto del cuenco (Poly Haven concrete_floor_01): las uv del barrido van en metros
  const concrete = Promise.all([load('concrete_floor_01_diff.jpg', true), load('concrete_floor_01_nor_gl.jpg', false), load('concrete_floor_01_rough.jpg', false)]).then(([map, normal, rough]) => {
    for (const m of CONCRETE_MATS) {
      for (const [slot, t] of [['map', map], ['normalMap', normal], ['roughnessMap', rough]] as const) {
        const c = t.clone(); c.repeat.set(1 / 3.5, 1 / 3.5); c.needsUpdate = true; m[slot] = c;
      }
      // la textura oscurece: se compensa para mantener el tono de antes
      if (!m.vertexColors) m.color.multiplyScalar(1.6);
      m.roughness = 1;
      m.normalScale.set(0.6, 0.6);
      m.needsUpdate = true;
    }
  });
  void concrete;
  return Promise.all(SETS.map(async s => {
    const [map, normal, rough] = await Promise.all([
      load(`${s.name}_diff.jpg`, true), load(`${s.name}_nor_gl.jpg`, false), load(`${s.name}_rough.jpg`, false),
    ]);
    const scale = 1 / s.meters;
    const m = SURFACES[s.mat];
    for (const [slot, t] of [['map', map], ['normalMap', normal], ['roughnessMap', rough]] as const) {
      const c = t.clone();
      c.repeat.set(scale, scale);
      c.needsUpdate = true;
      m[slot] = c;
    }
    m.color.set(s.tint).multiplyScalar(s.gain ?? 1);
    m.roughness = 1;
    m.normalScale.set(s.normal ?? 1, s.normal ?? 1);
    m.needsUpdate = true;
  })).catch(err => console.warn('Sin texturas del entorno:', err));
}
