import * as THREE from 'three';

/**
 * Materiales de suelo y cubiertas del entorno (calles, aceras, plazas, tejas, jardines), compartidos por
 * el barrio y la plaza del anexo. Empiezan lisos y textures.ts les pone las texturas cuando cargan.
 * Todas las geometrías que los usan llevan uv en metros.
 */
export const SURFACES = {
  ground: new THREE.MeshStandardMaterial({ color: 0x9c9a94, roughness: 1, envMapIntensity: 0.15 }),
  asphalt: new THREE.MeshStandardMaterial({ color: 0x34363a, roughness: 0.92, envMapIntensity: 0.2 }),
  sidewalk: new THREE.MeshStandardMaterial({ color: 0xb4aea2, roughness: 0.9, envMapIntensity: 0.2 }),
  bike: new THREE.MeshStandardMaterial({ color: 0x8c4a3c, roughness: 0.9, envMapIntensity: 0.2 }),
  green: new THREE.MeshStandardMaterial({ color: 0x4c6b34, roughness: 1, envMapIntensity: 0.15 }),
  court: new THREE.MeshStandardMaterial({ color: 0x3f7a5a, roughness: 0.9, envMapIntensity: 0.15 }),
  water: new THREE.MeshStandardMaterial({ color: 0x4d8597, roughness: 0.06, metalness: 0.1, envMapIntensity: 0.8 }),
  plaza: new THREE.MeshStandardMaterial({ color: 0xc9c2b4, roughness: 0.85, envMapIntensity: 0.2 }),
  tile: new THREE.MeshStandardMaterial({ color: 0xa4553a, roughness: 0.8, envMapIntensity: 0.15 }),
  flatRoof: new THREE.MeshStandardMaterial({ color: 0x9a968d, roughness: 0.95, envMapIntensity: 0.15 }),
  marking: new THREE.MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.7, envMapIntensity: 0.2 }),
};

/** uv = posición en planta, en metros (para cubiertas, escaleras y piezas sin uv propias) */
export function planarUV(g: THREE.BufferGeometry, rotate = 0) {
  const p = g.getAttribute('position');
  const uv = new Float32Array(p.count * 2), c = Math.cos(rotate), s = Math.sin(rotate);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    uv[i * 2] = x * c - z * s; uv[i * 2 + 1] = x * s + z * c;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/**
 * Desgaste a gran escala: una textura repetida cada pocos metros se ve igual en todas partes y el suelo
 * parece plano y de plástico. Aquí cada material se mancha según su posición en el mundo (ruido a dos
 * escalas: manchas de decenas de metros y de pocos metros), sin texturas nuevas:
 *  - `amount`: cuánto se aclara u oscurece (0,2 = ±20 %);
 *  - `desat`: cuánto color se le quita (las tejas y el suelo, de foto muy saturada);
 *  - `stain`: color hacia el que tiran las manchas (suciedad, polvo, teja vieja).
 * Va en el shader para no pesar: una cuenta por píxel, sin muestras de textura extra.
 */
type Weather = { amount: number; desat: number; stain: number; stainMix: number; scale: number };
const WEATHER: Partial<Record<keyof typeof SURFACES, Weather>> = {
  ground: { amount: 0.12, desat: 0.5, stain: 0x8e8c86, stainMix: 0.3, scale: 16 },
  asphalt: { amount: 0.16, desat: 0.3, stain: 0x6d6c69, stainMix: 0.3, scale: 18 },
  sidewalk: { amount: 0.14, desat: 0.45, stain: 0x9c978d, stainMix: 0.3, scale: 12 },
  plaza: { amount: 0.12, desat: 0.4, stain: 0xb3ada2, stainMix: 0.3, scale: 12 },
  bike: { amount: 0.14, desat: 0.2, stain: 0x6e5a52, stainMix: 0.3, scale: 12 },
  green: { amount: 0.18, desat: 0.0, stain: 0x7f9a5a, stainMix: 0.25, scale: 10 },
  court: { amount: 0.12, desat: 0.3, stain: 0x7d8b80, stainMix: 0.25, scale: 10 },
  tile: { amount: 0.2, desat: 0.45, stain: 0x7a6a5e, stainMix: 0.45, scale: 9 },
  flatRoof: { amount: 0.18, desat: 0.3, stain: 0x8a877f, stainMix: 0.35, scale: 11 },
};

for (const [key, w] of Object.entries(WEATHER) as [keyof typeof SURFACES, Weather][]) {
  const m = SURFACES[key];
  const stain = new THREE.Color(w.stain);
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWxz;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      { vec4 wW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wW = instanceMatrix * wW;
        #endif
        vWxz = (modelMatrix * wW).xz; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
      varying vec2 vWxz;
      float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float wNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y);
      }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec2 q = vWxz / ${w.scale.toFixed(2)};
        float big = wNoise(q * 0.31 + 7.3) * 0.6 + wNoise(q + 1.7) * 0.4;   // manchas grandes
        float fine = wNoise(q * 3.7 + 3.1) * 0.6 + wNoise(q * 9.0) * 0.4;   // salpicado
        float n = big * 0.75 + fine * 0.25;
        float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(luma), ${w.desat.toFixed(3)});
        vec3 stainC = vec3(${stain.r.toFixed(4)}, ${stain.g.toFixed(4)}, ${stain.b.toFixed(4)}) * (luma / max(${((stain.r * 0.299 + stain.g * 0.587 + stain.b * 0.114)).toFixed(4)}, 0.01));
        diffuseColor.rgb = mix(diffuseColor.rgb, stainC, smoothstep(0.45, 0.85, big) * ${w.stainMix.toFixed(3)});
        diffuseColor.rgb *= 1.0 + (n - 0.5) * 2.0 * ${w.amount.toFixed(3)};
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor - (wNoise(vWxz / ${w.scale.toFixed(2)} * 0.5) - 0.5) * 0.25, 0.3, 1.0);`);
  };
  m.customProgramCacheKey = () => `desgaste-${key}`;
}
