import * as THREE from 'three';
import { STADIUM as S } from '../stadium.config';
import { FIELD } from './bowl';

/** Césped con franjas de corte y líneas reglamentarias, dibujado a 20 px/m */
export function buildPitch(): THREE.Group {
  const PX = 20, L = FIELD.length, W = FIELD.width, pl = S.pitch.length, pw = S.pitch.width;
  const c = document.createElement('canvas');
  c.width = L * PX; c.height = W * PX;
  const g = c.getContext('2d')!;
  const X = (m: number) => (m + L / 2) * PX, Y = (m: number) => (m + W / 2) * PX;

  g.fillStyle = '#2f6e2c'; g.fillRect(0, 0, c.width, c.height);
  const stripe = pl / 18;
  for (let i = 0; i < 18; i += 2) { g.fillStyle = '#33742f'; g.fillRect(X(-pl / 2 + i * stripe), 0, stripe * PX, c.height); }

  g.strokeStyle = '#f4f4f0'; g.lineWidth = 0.12 * PX;
  const rect = (x0: number, y0: number, w: number, h: number) => g.strokeRect(X(x0), Y(y0), w * PX, h * PX);
  rect(-pl / 2, -pw / 2, pl, pw);
  g.beginPath(); g.moveTo(X(0), Y(-pw / 2)); g.lineTo(X(0), Y(pw / 2)); g.stroke();
  g.beginPath(); g.arc(X(0), Y(0), 9.15 * PX, 0, Math.PI * 2); g.stroke();
  for (const side of [-1, 1]) {
    const gx = side * pl / 2;
    rect(side < 0 ? gx : gx - 16.5, -20.16, 16.5, 40.32);
    rect(side < 0 ? gx : gx - 5.5, -9.16, 5.5, 18.32);
    const spot = gx - side * 11;
    g.fillStyle = '#f4f4f0'; g.beginPath(); g.arc(X(spot), Y(0), 0.2 * PX, 0, Math.PI * 2); g.fill();
    // Semicírculo del área
    const a = Math.acos(5.5 / 9.15);
    g.beginPath();
    if (side < 0) g.arc(X(spot), Y(0), 9.15 * PX, -a, a); else g.arc(X(spot), Y(0), 9.15 * PX, Math.PI - a, Math.PI + a);
    g.stroke();
  }
  g.fillStyle = '#f4f4f0'; g.beginPath(); g.arc(X(0), Y(0), 0.2 * PX, 0, Math.PI * 2); g.fill();

  // Las franjas pintadas son solo una base suave: el contraste real lo da el sombreado de corte (abajo)
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  const mat = grassMaterial(tex, L, W, stripe);
  // Mismo contorno que el pie de la grada (esquinas redondeadas): con un rectángulo, las esquinas del césped
  // quedaban a la misma altura que el suelo gris de debajo de la grada y las dos superficies parpadeaban.
  const r = S.cornerRadius.value, sh = new THREE.Shape();
  sh.moveTo(-L / 2 + r, -W / 2); sh.lineTo(L / 2 - r, -W / 2); sh.absarc(L / 2 - r, -W / 2 + r, r, -Math.PI / 2, 0, false);
  sh.lineTo(L / 2, W / 2 - r); sh.absarc(L / 2 - r, W / 2 - r, r, 0, Math.PI / 2, false);
  sh.lineTo(-L / 2 + r, W / 2); sh.absarc(-L / 2 + r, W / 2 - r, r, Math.PI / 2, Math.PI, false);
  sh.lineTo(-L / 2, -W / 2 + r); sh.absarc(-L / 2 + r, -W / 2 + r, r, Math.PI, Math.PI * 1.5, false);
  const geo = new THREE.ShapeGeometry(sh, 24);
  const pos = geo.attributes.position!, uv = geo.attributes.uv!;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / L + 0.5, pos.getY(i) / W + 0.5);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.02;
  mesh.receiveShadow = true;
  mesh.name = 'cesped';
  const group = new THREE.Group();
  group.add(mesh);

  // Porterías
  const post = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  for (const side of [-1, 1]) {
    const goal = new THREE.Group();
    const bar = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), post); m.position.set(x, y, z); goal.add(m);
    };
    bar(0.12, 2.44, 0.12, 0, 1.22, -3.66); bar(0.12, 2.44, 0.12, 0, 1.22, 3.66); bar(0.12, 0.12, 7.44, 0, 2.44, 0);
    goal.add(goalNet(side));
    goal.position.x = side * pl / 2;
    group.add(goal);
  }
  return group;
}

/**
 * Tesela de hierba de 0,5 m dibujada a brizna: color (claro/oscuro por brizna) y relieve para el mapa
 * de normales. Se dibuja con vuelta en los bordes para que encaje al repetirse.
 */
function bladeTile() {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgb(120,120,120)'; g.fillRect(0, 0, N, N);
  let seed = 11;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  g.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * N, y = rnd() * N, len = 8 + rnd() * 18, a = -Math.PI / 2 + (rnd() - 0.5) * 1.1;
    const v = Math.round(70 + rnd() * 130);
    g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1.2 + rnd() * 1.8;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len); g.stroke();
    }
  }
  // normales a partir del relieve (claro = alto)
  const src = g.getImageData(0, 0, N, N).data;
  const nc = document.createElement('canvas');
  nc.width = nc.height = N;
  const ng = nc.getContext('2d')!, out = ng.createImageData(N, N);
  const h = (x: number, y: number) => src[(((y + N) % N) * N + ((x + N) % N)) * 4]! / 255;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (h(x + 1, y) - h(x - 1, y)) * 2.5, dy = (h(x, y + 1) - h(x, y - 1)) * 2.5;
    const l = Math.hypot(dx, dy, 1), k = (y * N + x) * 4;
    out.data[k] = (-dx / l * 0.5 + 0.5) * 255; out.data[k + 1] = (dy / l * 0.5 + 0.5) * 255; out.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; out.data[k + 3] = 255;
  }
  ng.putImageData(out, 0, 0);
  const color = new THREE.CanvasTexture(c), normal = new THREE.CanvasTexture(nc);
  for (const t of [color, normal]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; }
  return { color, normal };
}

/**
 * Césped: base pintada (líneas y franjas) × detalle de briznas a dos escalas (para que no se note la
 * repetición) × sombreado de corte, que depende de hacia dónde se mira: una franja cortada hacia la
 * cámara se ve oscura y la de al lado, clara, como en un campo de verdad.
 */
function grassMaterial(base: THREE.Texture, L: number, W: number, stripe: number) {
  const { color, normal } = bladeTile();
  normal.repeat.set(L / 0.5, W / 0.5);
  const m = new THREE.MeshStandardMaterial({ map: base, normalMap: normal, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.92, envMapIntensity: 0.6 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uBlades = { value: color };
    sh.uniforms.uSize = { value: new THREE.Vector2(L, W) };
    sh.uniforms.uStripe = { value: stripe };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWp; uniform sampler2D uBlades; uniform vec2 uSize; uniform float uStripe;
        float hsh(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hsh(i), hsh(i + vec2(1, 0)), f.x), mix(hsh(i + vec2(0, 1)), hsh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 m = vMapUv * uSize;
          float b1 = texture2D(uBlades, m / 0.5).r;
          float b2 = texture2D(uBlades, mat2(0.8, -0.6, 0.6, 0.8) * m / 0.37 + 0.31).r;
          float blades = mix(b1, b2, 0.45);
          float wear = vnoise(m * 0.09) * 0.6 + vnoise(m * 0.4) * 0.4;
          // franjas de corte: el sentido alterna de una a otra
          float dir = mod(floor((vWp.x + uSize.x * 0.5) / uStripe), 2.0) * 2.0 - 1.0;
          vec3 toCam = normalize(cameraPosition - vWp);
          float sheen = dir * toCam.x * (1.0 - toCam.y * 0.55);
          vec3 tint = mix(vec3(0.92, 1.0, 0.86), vec3(1.06, 1.0, 1.08), wear);
          diffuseColor.rgb *= tint * (0.72 + blades * 0.56) * (1.0 + 0.17 * sheen);
        }`);
  };
  return m;
}

/**
 * Red de portería: techo de 1 m desde el larguero, caída hasta 2 m de fondo en el suelo y laterales.
 * Malla de 12 cm pintada en una textura transparente (UV en metros), con los tubos de atrás que la sujetan.
 */
let netTex: THREE.CanvasTexture | null = null;
function goalNet(side: number): THREE.Group {
  if (!netTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(0, 1); g.lineTo(32, 1); g.moveTo(1, 0); g.lineTo(1, 32); g.stroke();
    netTex = new THREE.CanvasTexture(c);
    netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
    netTex.repeat.set(1 / 0.12, 1 / 0.12);
    netTex.anisotropy = 8;
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, map: netTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.9 });
  const H = 2.44, W = 7.32, top = 1.0, bottom = 2.0;
  const grp = new THREE.Group();
  grp.name = 'red';
  // perfil lateral (x = fondo hacia fuera, y = altura); las UV salen en metros
  const profile = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0, H), new THREE.Vector2(top, H), new THREE.Vector2(bottom, 0)]);
  for (const z of [-W / 2, W / 2]) {
    const m = new THREE.Mesh(new THREE.ShapeGeometry(profile), mat);
    m.position.z = z;
    grp.add(m);
  }
  // techo y faldón trasero: tiras de W de ancho con UV en metros
  const strip = (len: number) => {
    const g = new THREE.PlaneGeometry(len, W);
    const uv = g.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len, uv.getY(i) * W);
    return g;
  };
  const roof = new THREE.Mesh(strip(top), mat);
  roof.rotation.x = -Math.PI / 2;
  roof.position.set(top / 2, H, 0);
  const backLen = Math.hypot(bottom - top, H);
  const back = new THREE.Mesh(strip(backLen), mat);
  back.rotation.set(-Math.PI / 2, 0, -Math.atan2(H, bottom - top), 'ZXY'); // tumbada y luego inclinada hacia el suelo
  back.position.set((top + bottom) / 2, H / 2, 0);
  grp.add(roof, back);
  // tubos de sujeción: dos soportes traseros y la barra del suelo
  const tube = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.5, metalness: 0.3 });
  const rod = (a: THREE.Vector3, b: THREE.Vector3) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, a.distanceTo(b), 8), tube);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    grp.add(m);
  };
  for (const z of [-W / 2, W / 2]) { rod(new THREE.Vector3(0, H, z), new THREE.Vector3(top, H, z)); rod(new THREE.Vector3(top, H, z), new THREE.Vector3(bottom, 0.03, z)); }
  rod(new THREE.Vector3(top, H, -W / 2), new THREE.Vector3(top, H, W / 2));
  rod(new THREE.Vector3(bottom, 0.03, -W / 2), new THREE.Vector3(bottom, 0.03, W / 2));
  grp.scale.x = side; // hacia fuera del campo en cada fondo
  return grp;
}
