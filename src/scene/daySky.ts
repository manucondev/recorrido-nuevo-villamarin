import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

/**
 * Cielo de día fotografiado (Poly Haven, CC0: kloofendal_48d_partly_cloudy_puresky): se usa de fondo
 * y como luz ambiente, y el sol de la escena se coloca donde está el sol en la foto para que las
 * sombras cuadren con el cielo.
 */
export async function loadDaySky(renderer: THREE.WebGLRenderer) {
  const tex = await new HDRLoader().setDataType(THREE.HalfFloatType).loadAsync('/tex/sky_day.hdr');
  tex.mapping = THREE.EquirectangularReflectionMapping;
  // La luz ambiente sale del cielo SIN el sol: el sol ya es una luz directa con sombras. Si se deja en el
  // mapa de entorno, ilumina también lo que está a la sombra (bajo la cubierta) y todo queda plano.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(withoutSun(tex)).texture;
  pmrem.dispose();

  // Sol: el píxel más brillante de la mitad de arriba
  const { width: w, height: h, data } = tex.image as { width: number; height: number; data: Uint16Array };
  let best = -1, bx = 0, by = 0;
  for (let y = 0; y < h / 2; y += 2) for (let x = 0; x < w; x += 2) {
    const k = (y * w + x) * 4;
    const l = THREE.DataUtils.fromHalfFloat(data[k]!) + THREE.DataUtils.fromHalfFloat(data[k + 1]!) + THREE.DataUtils.fromHalfFloat(data[k + 2]!);
    if (l > best) { best = l; bx = x; by = y; }
  }
  // Equirectangular de three: u = atan(dir.z, dir.x) / 2π + 0.5, v (desde arriba) = acos(dir.y) / π
  const phi = (bx / w - 0.5) * Math.PI * 2, theta = (by / h) * Math.PI;
  const sunDir = new THREE.Vector3(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
  return { tex, env, sunDir };
}

/** Copia del cielo con los píxeles del sol recortados al brillo del cielo de alrededor */
function withoutSun(tex: THREE.DataTexture | THREE.Texture): THREE.DataTexture {
  const { width: w, height: h, data } = tex.image as { width: number; height: number; data: Uint16Array };
  const out = new Uint16Array(data);
  const H = THREE.DataUtils.fromHalfFloat, F = THREE.DataUtils.toHalfFloat;
  // tope: unas veces el brillo típico del cielo (mediana aproximada de la mitad de arriba)
  const sample: number[] = [];
  for (let y = 0; y < h / 2; y += 8) for (let x = 0; x < w; x += 8) { const k = (y * w + x) * 4; sample.push(H(data[k]!) + H(data[k + 1]!) + H(data[k + 2]!)); }
  sample.sort((a, b) => a - b);
  const cap = (sample[Math.floor(sample.length / 2)] ?? 1) * 4;
  for (let k = 0; k < out.length; k += 4) {
    const l = H(out[k]!) + H(out[k + 1]!) + H(out[k + 2]!);
    if (l > cap) { const f = cap / l; out[k] = F(H(out[k]!) * f); out[k + 1] = F(H(out[k + 1]!) * f); out[k + 2] = F(H(out[k + 2]!) * f); }
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = tex.colorSpace;
  t.needsUpdate = true;
  return t;
}
