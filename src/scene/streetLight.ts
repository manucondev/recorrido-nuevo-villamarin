import * as THREE from 'three';

/**
 * Luz de las farolas sobre el barrio, de noche.
 *
 * Son cientos de farolas: con luces de verdad (PointLight) el motor no podría. En su lugar se pinta un mapa
 * de luz visto desde arriba (un charco de luz cálida bajo cada farola, más el resplandor que la fachada del
 * estadio echa sobre la explanada) y cada material lo lee por su posición en el mundo. El suelo recibe la
 * luz de lleno; las fachadas, menos y solo en las plantas bajas; los aleros apenas. Así de noche la luz
 * se ve en las calles, en los árboles y en las casas, en vez de ser solo un punto brillante en el aire.
 */
const MAP_SIZE = 2048;

export const STREET_LIGHT = {
  map: { value: blank() as THREE.Texture },
  /** x0, z0, ancho, fondo del mapa en metros */
  box: { value: new THREE.Vector4(0, 0, 1, 1) },
  on: { value: 0 },
  color: { value: new THREE.Color(0xffb067) },
};

function blank() {
  const t = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  t.needsUpdate = true;
  return t;
}

/**
 * Luces en alto (bombillas de las terrazas del anexo, el quiosco): van al canal verde del mapa y solo
 * iluminan superficies por encima de 4 m, para no dejar un charco fantasma en la calle de debajo.
 */
const elevated: { x: number; z: number; r: number; k: number }[] = [];
export function addElevatedLights(list: { x: number; z: number; r: number; k: number }[]) { elevated.push(...list); }

/**
 * Pinta el mapa. `lamps` en metros (x, z); `glow` son contornos que dan luz difusa (la fachada del estadio)
 * con su ancho en metros.
 */
export function paintStreetLight(lamps: [number, number][], glow: { path: [number, number][]; width: number; strength: number }[]) {
  const all = [...lamps, ...glow.flatMap(g => g.path)];
  if (!all.length) return;
  const pad = 40;
  const x0 = Math.min(...all.map(p => p[0])) - pad, x1 = Math.max(...all.map(p => p[0])) + pad;
  const z0 = Math.min(...all.map(p => p[1])) - pad, z1 = Math.max(...all.map(p => p[1])) + pad;
  const size = Math.max(x1 - x0, z1 - z0), px = MAP_SIZE / size;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = MAP_SIZE;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, MAP_SIZE, MAP_SIZE);
  g.globalCompositeOperation = 'lighter';
  const X = (x: number) => (x - x0) * px, Z = (z: number) => (z - z0) * px;

  for (const { path, width, strength } of glow) {
    g.save();
    g.filter = `blur(${(width * px) / 2}px)`;
    g.strokeStyle = `rgba(255,0,0,${strength})`;
    g.lineWidth = width * px;
    g.beginPath();
    path.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
    g.closePath();
    g.stroke();
    g.restore();
  }
  // Charco de luz de una farola de 8 m: fuerte justo debajo y cayendo con la distancia, hasta ~20 m
  const R = 20 * px;
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = Math.ceil(R * 2);
  const s = stamp.getContext('2d')!;
  const grd = s.createRadialGradient(R, R, 0, R, R, R);
  for (const [t, a] of [[0, 0.75], [0.12, 0.6], [0.3, 0.3], [0.55, 0.1], [1, 0]] as const) grd.addColorStop(t, `rgba(255,0,0,${a})`);
  s.fillStyle = grd; s.fillRect(0, 0, R * 2, R * 2);
  for (const [x, z] of lamps) g.drawImage(stamp, X(x) - R, Z(z) - R);
  // canal verde: luces en alto
  for (const { x, z, r, k } of elevated) {
    const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), r * px);
    gr.addColorStop(0, `rgba(0,255,0,${k})`); gr.addColorStop(0.35, `rgba(0,255,0,${k * 0.45})`); gr.addColorStop(1, 'rgba(0,255,0,0)');
    g.fillStyle = gr; g.fillRect(X(x) - r * px, Z(z) - r * px, 2 * r * px, 2 * r * px);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = false;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  STREET_LIGHT.map.value = tex;
  STREET_LIGHT.box.value.set(x0, z0, size, size);
}

/** Añade la luz de las farolas a los materiales iluminados de un grupo (una sola vez por material) */
export function applyStreetLight(root: THREE.Object3D) {
  root.traverse(o => {
    const mats = (o as THREE.Mesh).material;
    if (!mats) return;
    for (const m of Array.isArray(mats) ? mats : [mats]) {
      if (!(m instanceof THREE.MeshStandardMaterial) || m.userData.streetLight) continue;
      m.userData.streetLight = true;
      const prev = m.onBeforeCompile.bind(m), prevKey = m.customProgramCacheKey.bind(m);
      m.onBeforeCompile = (sh, r) => {
        prev(sh, r);
        sh.uniforms.uLampMap = STREET_LIGHT.map;
        sh.uniforms.uLampBox = STREET_LIGHT.box;
        sh.uniforms.uLampOn = STREET_LIGHT.on;
        sh.uniforms.uLampColor = STREET_LIGHT.color;
        // posición en el mundo calculada en el vértice (invertir la matriz de vista por píxel sale caro)
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vLampW;')
          .replace('#include <project_vertex>', `#include <project_vertex>
          { vec4 wL = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              wL = instanceMatrix * wL;
            #endif
            vLampW = (modelMatrix * wL).xyz; }`);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vLampW; uniform sampler2D uLampMap; uniform vec4 uLampBox; uniform float uLampOn; uniform vec3 uLampColor;')
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          if (uLampOn > 0.0) {
            vec3 wpL = vLampW;
            vec2 uvL = (wpL.xz - uLampBox.xy) / uLampBox.zw;
            if (all(greaterThan(uvL, vec2(0.0))) && all(lessThan(uvL, vec2(1.0)))) {
              vec2 lm = texture2D(uLampMap, uvL).rg;
              float l = lm.r;
              vec3 nL = inverseTransformDirection(normal, viewMatrix);
              // suelo de lleno; fachadas a media luz; lo que mira abajo, casi nada
              float facing = nL.y > 0.0 ? mix(0.5, 1.0, nL.y) : mix(0.5, 0.08, -nL.y);
              float low = 1.0 - smoothstep(3.0, 18.0, wpL.y);
              float hi = lm.g * step(4.0, wpL.y);
              vec3 lampL = uLampColor * ((l * l * 5.0 + l * 1.6) * low + (hi * hi * 4.0 + hi * 1.4)) * facing * uLampOn;
              reflectedLight.directDiffuse += lampL * BRDF_Lambert(diffuseColor.rgb) * 3.14159;
              // brillo del asfalto mojado de luz: algo de especular en lo poco rugoso
              reflectedLight.directSpecular += lampL * 0.25 * (1.0 - roughnessFactor) * max(nL.y, 0.0);
            }
          }`);
      };
      m.customProgramCacheKey = () => prevKey() + '|farolas';
      m.needsUpdate = true;
    }
  });
}
