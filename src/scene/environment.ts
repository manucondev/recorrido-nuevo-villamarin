import * as THREE from 'three';
import type { Mood } from './sky';

/**
 * Luz ambiente del estadio: un mapa de entorno que imita lo que "ve" cualquier punto del cuenco.
 *  - Arriba, el cielo (negro de noche, anaranjado al atardecer).
 *  - Un anillo brillante entre 20° y 45° de elevación: los focos LED bajo el borde de la cubierta.
 *  - Abajo, el rebote verde del césped iluminado.
 * Así las gradas reciben la luz de los focos (y la de los downlights bajo los vuelos) sin decenas de
 * luces en tiempo real. Sin oclusión a propósito: los asientos bajo un vuelo también tienen luz.
 */
const PRESETS: Record<Mood, { sky: [number, number, number]; horizon: [number, number, number]; ring: number; ground: [number, number, number] }> = {
  dia: { sky: [0.45, 0.65, 1.0], horizon: [1.1, 1.15, 1.2], ring: 0, ground: [0.18, 0.28, 0.14] },
  noche: { sky: [0.01, 0.015, 0.03], horizon: [0.04, 0.05, 0.07], ring: 7.0, ground: [0.07, 0.16, 0.08] },
  atardecer: { sky: [0.25, 0.32, 0.5], horizon: [1.2, 0.75, 0.45], ring: 1.5, ground: [0.12, 0.2, 0.1] },
};

function envScene(m: Mood): THREE.Scene {
  const p = PRESETS[m];
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSky: { value: new THREE.Vector3(...p.sky) },
      uHorizon: { value: new THREE.Vector3(...p.horizon) },
      uRing: { value: p.ring },
      uGround: { value: new THREE.Vector3(...p.ground) },
    },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec3 vD; uniform vec3 uSky, uHorizon, uGround; uniform float uRing;
      void main() {
        float y = vD.y;
        vec3 c = mix(uHorizon, uSky, smoothstep(0.0, 0.6, y));
        // anillo de focos bajo la cubierta, con algo de variación alrededor
        float ring = smoothstep(0.30, 0.42, y) * (1.0 - smoothstep(0.62, 0.74, y));
        float az = atan(vD.z, vD.x);
        ring *= 0.85 + 0.15 * cos(az * 14.0);
        c += vec3(1.0, 1.0, 1.04) * ring * uRing;
        c = mix(c, uGround, smoothstep(0.0, -0.25, y));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), mat));
  return scene;
}

export function buildEnvironments(renderer: THREE.WebGLRenderer): Record<Mood, THREE.Texture> {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const out = {} as Record<Mood, THREE.Texture>;
  for (const m of Object.keys(PRESETS) as Mood[]) out[m] = pmrem.fromScene(envScene(m), 0.02).texture;
  pmrem.dispose();
  return out;
}
