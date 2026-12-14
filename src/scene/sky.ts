import * as THREE from 'three';

export type Mood = 'dia' | 'atardecer' | 'noche';

const MOODS: Record<Mood, { top: number; horizon: number; glow: number; stars: number }> = {
  dia: { top: 0x2f6fc4, horizon: 0xc4dcf2, glow: 0xffffff, stars: 0 },
  noche: { top: 0x02040b, horizon: 0x0d1a2e, glow: 0x2a2433, stars: 1 },
  atardecer: { top: 0x1b2a4a, horizon: 0xe9a06a, glow: 0xffb46e, stars: 0 },
};

/** Cúpula de cielo con degradado, resplandor de la ciudad en el horizonte y estrellas de noche */
export function buildSky() {
  const uniforms = {
    uTop: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uStars: { value: 0 },
    /** Cielo fotografiado (de día, cuando ha cargado): 0 = degradado */
    uPhoto: { value: 0 },
    uFog: { value: new THREE.Color(0, 0, 0) },
    uFogOn: { value: 0 },
    uPhotoTex: { value: null as THREE.Texture | null },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec3 vDir; uniform vec3 uTop, uHorizon, uGlow; uniform float uStars, uPhoto, uFogOn; uniform sampler2D uPhotoTex; uniform vec3 uFog;
      float h(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main() {
        float y = max(vDir.y, 0.0);
        vec3 c = mix(uHorizon, uTop, pow(y, 0.45));
        c += uGlow * exp(-y * 14.0) * 0.6;
        vec3 cell = floor(vDir * 420.0);
        float s = step(0.9975, h(cell)) * smoothstep(0.05, 0.3, y) * uStars;
        c += vec3(s) * 0.9;
        if (uPhoto > 0.0) {
          vec3 d = normalize(vDir);
          vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, 1.0 - acos(clamp(d.y, -1.0, 1.0)) / 3.1415927);
          c = mix(c, texture2D(uPhotoTex, uv).rgb * 0.75, uPhoto);
        }
        // bruma en el horizonte, del mismo color que la de la escena: el suelo lejano se funde con el cielo
        c = mix(c, uFog, uFogOn * (1.0 - smoothstep(-0.01, 0.14, vDir.y)));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2500, 48, 24), mat);
  mesh.name = 'cielo';
  mesh.renderOrder = -1;
  let photo: THREE.Texture | null = null, current: Mood = 'noche';
  const setMood = (m: Mood) => {
    current = m;
    uniforms.uPhoto.value = m === 'dia' && photo ? 1 : 0;
    const c = MOODS[m];
    uniforms.uTop.value.set(c.top);
    uniforms.uHorizon.value.set(c.horizon);
    uniforms.uGlow.value.set(c.glow);
    uniforms.uStars.value = c.stars;
  };
  setMood('noche');
  /** Cielo de día fotografiado (ver daySky.ts) */
  const setFog = (c: THREE.Color) => { uniforms.uFog.value.copy(c); uniforms.uFogOn.value = 1; };
  const setPhoto = (t: THREE.Texture) => { photo = t; uniforms.uPhotoTex.value = t; setMood(current); };
  return { mesh, setMood, setPhoto, setFog };
}
