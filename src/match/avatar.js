// Jugador humano (cualquier modelo con esqueleto Mixamo: Y Bot, Xbot...) movido por las 29 articulaciones
// de SkillCorner, con la equipación pintada por shader sobre la posición de reposo (no necesita texturas).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { FRONT_RECT, BACK_RECT, TRAIN_RECT, SLEEVE_RECT } from './decals.js';

const rectV = r => new THREE.Vector4(r.x0, r.x1, r.y0, r.y1);

const B = n => 'mixamorig' + n;
const short = name => name.replace(/^mixamorig\d*:?/, '');

// ---------- Equipación por shader ----------
// kit: { stripeA, stripeB (null = liso), sleeves, shorts, socks, skin }
// cuts: alturas/anchos de corte normalizados por la altura del modelo, sacados de sus huesos
export function kitMaterial(kit, bbox, cuts, shirtOnly = false, normalMap = null) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, normalMap });
  const u = {
    uShirtOnly: { value: shirtOnly ? 1 : 0 },
    uMinY: { value: bbox.min.y }, uH: { value: bbox.max.y - bbox.min.y },
    uCuts: { value: new THREE.Vector4(cuts.neck, cuts.shirt, cuts.shorts, cuts.knee) },
    uCuts2: { value: new THREE.Vector4(cuts.ankle, cuts.armY, cuts.armX, cuts.sleeveX) },
    uStripeA: { value: new THREE.Color(kit.stripeA) },
    uStripeB: { value: new THREE.Color(kit.stripeB ?? kit.stripeA) },
    uSleeves: { value: new THREE.Color(kit.sleeves) },
    uShorts: { value: new THREE.Color(kit.shorts) },
    uSocks: { value: new THREE.Color(kit.socks) },
    uSkin: { value: new THREE.Color(kit.skin) },
    uBoots: { value: new THREE.Color(0x15171a) },
  };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRest;
        uniform float uMinY, uH, uShirtOnly;
        uniform vec4 uCuts, uCuts2;
        uniform vec3 uStripeA, uStripeB, uSleeves, uShorts, uSocks, uSkin, uBoots;
        vec3 kitColor() {
          float y = (vRest.y - uMinY) / uH;          // 0 pies, 1 cabeza (pose en T)
          float x = vRest.x / uH;
          float ax = abs(x);
          if (uShirtOnly > 0.5) {                    // malla de camiseta suelta: rayas en el torso, color liso en mangas
            if (ax > uCuts2.z && y > uCuts2.y) return uSleeves;
            float s = x / 0.1;
            float w = fwidth(s) * 1.2;
            return mix(uStripeA, uStripeB, smoothstep(0.5 - w, 0.5 + w, abs(fract(s + 0.25) - 0.5) * 2.0));
          }
          if (y > uCuts.x) return uSkin;             // cuello y cabeza
          if (ax > uCuts2.z && y > uCuts2.y) return ax < uCuts2.w ? uSleeves : uSkin; // brazos: manga corta
          if (y > uCuts.y) {                         // camiseta: rayas verticales de ~9 cm
            float s = x / 0.1;
            float w = fwidth(s) * 1.2;
            float k = smoothstep(0.5 - w, 0.5 + w, abs(fract(s + 0.25) - 0.5) * 2.0);
            return mix(uStripeA, uStripeB, k);
          }
          if (y > uCuts.z) return uShorts;
          if (y > uCuts.w) return uSkin;             // rodillas
          if (y > uCuts2.x) return uSocks;
          return uBoots;
        }`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = kitColor();');
  };
  m.customProgramCacheKey = () => 'kit' + (normalMap ? 'N' : '');
  return m;
}

// ---------- Camiseta como malla propia (Ch38): diseño Betis 26/27 o liso ----------
// Todo en metros sobre la pose de reposo: el modelo mira a +Z, su izquierda es +X, pies en y=0.
function numberTexture(num, color) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 200px "Arial Black", Impact, sans-serif';
  g.fillText(String(num ?? ''), 128, 136);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function shirtMaterial(kit, restMatrix, m, normalMap) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0, normalMap });
  const betis = kit.design === 'betis';
  const col = c => new THREE.Color(c);
  const u = {
    uRest: { value: restMatrix.clone() },
    uBetis: { value: betis ? 1 : 0 },
    uM1: { value: new THREE.Vector4(m.neckY, m.shoulderY, m.armX, m.hipsY) },
    uM2: { value: new THREE.Vector4(m.zc, m.sleeveLen, 0, 0) },
    uGreen: { value: col(kit.stripeA) }, uWhite: { value: col(kit.stripeB ?? kit.stripeA) },
    uSleeve: { value: col(kit.sleeves) }, uCuff: { value: col(kit.cuff ?? kit.sleeves) },
    uCollar: { value: col(kit.collar ?? kit.stripeA) },
    uSkin: { value: col(kit.skin) },
    uNum: { value: numberTexture(kit.number, betis ? '#00954c' : '#ffffff') },
    // estampados (decals.js); rectángulos en metros: (x0, x1, y0, y1)
    uDecals: { value: kit.decals ? 1 : 0 },
    uFront: { value: kit.decals?.front ?? null }, uFrontR: { value: rectV(FRONT_RECT) },
    uBack: { value: kit.decals?.back ?? null }, uBackR: { value: rectV(BACK_RECT) },
    uTrain: { value: kit.decals?.train ?? null }, uTrainR: { value: rectV(TRAIN_RECT) },
    uPatch: { value: kit.decals?.sleeve ?? null },
    uPatchR: { value: new THREE.Vector4(SLEEVE_RECT.l0, SLEEVE_RECT.l1, SLEEVE_RECT.z0, SLEEVE_RECT.z1) },
  };
  mat.userData.uniforms = u; // main.ts sube sus texturas a la GPU antes de usarlas
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRest;
        uniform mat4 uRest;
        uniform float uBetis;
        uniform vec4 uM1, uM2;
        uniform vec3 uGreen, uWhite, uSleeve, uCuff, uCollar, uSkin;
        uniform sampler2D uNum, uFront, uBack, uTrain, uPatch;
        uniform float uDecals;
        uniform vec4 uFrontR, uBackR, uTrainR, uPatchR;
        float aa(float v, float edge) { float w = fwidth(v) * 0.75 + 1e-5; return smoothstep(edge - w, edge + w, v); }
        vec4 decal(sampler2D t, vec4 r, float x, float y) {
          vec2 uv = vec2((x - r.x) / (r.y - r.x), (y - r.z) / (r.w - r.z));
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
          return texture2D(t, uv);
        }
        vec3 over(vec3 base, vec4 d) { return mix(base, d.rgb, d.a); }
        vec3 shirtColor() {
          vec3 p = (uRest * vec4(vRest, 1.0)).xyz;
          float neckY = uM1.x, shY = uM1.y, armX = uM1.z, hipsY = uM1.w;
          float ax = abs(p.x);
          bool front = p.z > uM2.x;
          // Mangas cortas: la malla del modelo es de manga larga y no hay brazo debajo,
          // así que a partir de ~20 cm del hombro la manga se pinta como piel
          if (ax > armX - 0.015 && p.y > shY - 0.14) {
            float L = ax - armX;
            if (L > uM2.y + 0.004) return uSkin;
            float cuff = aa(L, uM2.y - 0.028) * (1.0 - aa(L, uM2.y - 0.008));
            vec3 sc = mix(uSleeve, uCuff, cuff);
            // parche de LaLiga en la cara externa de la manga derecha (en pose en T mira hacia arriba)
            if (uDecals > 0.5 && p.x < 0.0 && p.y > shY) sc = over(sc, decal(uPatch, uPatchR, L, p.z));
            return sc;
          }
          // Cuello de polo
          if (p.y > neckY - 0.03) return mix(uCollar, uGreen, aa(p.y, neckY - 0.03) * (1.0 - aa(p.y, neckY - 0.018)) * uBetis);
          if (uBetis < 0.5) return uGreen;
          // Espalda: blanca con hombros verdes, dorsal verde, rayas solo abajo
          float stripeTop = hipsY + 0.085;
          if (!front && p.y > stripeTop) {
            float t = clamp((neckY - p.y) / (neckY - (shY - 0.12)), 0.0, 1.0);
            float rx = mix(0.07, armX - 0.01, t);
            if (ax > rx) return uGreen;
            if (uDecals > 0.5) {
              // vista de espaldas: la izquierda del espectador es +x, por eso -p.x
              vec3 b = over(uWhite, decal(uBack, uBackR, -p.x, p.y - shY));
              return over(b, decal(uTrain, uTrainR, -p.x, p.y - hipsY));
            }
            vec2 uv = vec2(0.5 - p.x / 0.30, (p.y - (shY - 0.40)) / 0.28);
            if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) return mix(uWhite, uGreen, texture2D(uNum, uv).a);
            return uWhite;
          }
          // Rayas verticales de ~6,5 cm (unas 9 por delante, como la 26/27), con raya verde en el centro
          float s = p.x / 0.13;
          float g = aa(abs(fract(s) - 0.5), 0.25);
          vec3 c = mix(uWhite, uGreen, g);
          // Banda diagonal de líneas finas (sube hacia la izquierda del jugador por delante)
          float d = front ? p.y - 1.2 * p.x : p.y + 0.9 * p.x;
          float center = front ? hipsY + 0.29 : hipsY + 0.07;
          float v = (d - center) / (front ? 0.15 : 0.08);
          if (abs(v) < 1.0) {
            float thick = 0.45 * (1.0 - abs(v));
            float h = 1.0 - aa(fract(d / 0.013), thick);
            c = mix(c, mix(uGreen, uWhite, g), h);
          }
          if (uDecals > 0.5 && front) c = over(c, decal(uFront, uFrontR, p.x, p.y - shY));
          return c;
        }`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = shirtColor();');
  };
  mat.customProgramCacheKey = () => 'shirt2' + (normalMap ? 'N' : '');
  mat.side = THREE.DoubleSide;
  return mat;
}

// ---------- Carga ----------
export async function loadBase(url) {
  if (url.endsWith('.fbx')) {
    const root = await new FBXLoader().loadAsync(url);
    root.scale.setScalar(0.01); // Mixamo exporta en centímetros
    root.animations = [];
    return root;
  }
  return (await new GLTFLoader().loadAsync(url)).scene;
}

const V = () => new THREE.Vector3();
const basisQuat = (xAxis, upAxis, out = new THREE.Quaternion()) => {
  const Y = upAxis.clone().normalize();
  const X = xAxis.clone().addScaledVector(Y, -xAxis.dot(Y)).normalize();
  const Z = V().crossVectors(X, Y);
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
};

export class Avatar {
  constructor(base, kit) {
    this.root = SkeletonUtils.clone(base);
    this.holder = new THREE.Group();
    this.holder.add(this.root);
    this.root.updateMatrixWorld(true);

    // Huesos: el primero que aparece con cada nombre (el FBXLoader duplica cada hueso con un hijo homónimo)
    this.bones = {};
    const meshes = [];
    this.root.traverse(o => {
      if (o.isBone && !this.bones[short(o.name)]) this.bones[short(o.name)] = o;
      if (o.isSkinnedMesh) meshes.push(o);
    });
    const wp = n => this.bones[n].getWorldPosition(V());

    // Cortes de la equipación a partir de los huesos, normalizados por la altura del cuerpo
    const body = meshes.reduce((a, b) => (a.geometry.attributes.position.count >= b.geometry.attributes.position.count ? a : b));
    body.geometry.computeBoundingBox();
    const worldBox = new THREE.Box3().copy(body.geometry.boundingBox).applyMatrix4(body.matrixWorld);
    const H = worldBox.max.y - worldBox.min.y, y0 = worldBox.min.y;
    this.height = wp('HeadTop_End').y - Math.min(wp('LeftToeBase').y, 0) + 0.03; // altura aproximada en metros
    const ny = n => (wp(n).y - y0) / H, nx = n => Math.abs(wp(n).x) / H;
    const knee = ny('LeftLeg'), hipJ = ny('LeftUpLeg');
    const cuts = {
      neck: ny('Neck') + 0.005,
      shirt: ny('Hips') + 0.035,
      shorts: knee + 0.38 * (hipJ - knee),
      knee: knee + 0.01,
      ankle: ny('LeftFoot') + 0.012,
      armY: ny('LeftArm') - 0.065,
      armX: nx('LeftArm') + 0.18 * (nx('LeftForeArm') - nx('LeftArm')),
      sleeveX: nx('LeftArm') + 0.5 * (nx('LeftForeArm') - nx('LeftArm')),
    };
    // Personajes con la ropa en mallas separadas (p. ej. Ch38: Shirt, Shorts, Socks, Shoes, Body, Hair):
    // se viste cada pieza. Si no, se pinta todo el cuerpo por regiones.
    const nm = m => [].concat(m.material)[0]?.normalMap ?? null;
    const std = (color, src, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, normalMap: nm(src), ...extra });
    const pieces = meshes.some(m => /shirt/i.test(m.name));
    this.hair = null;
    for (const m of meshes) {
      const n = m.name.toLowerCase();
      if (!pieces) m.material = kitMaterial(kit, body.geometry.boundingBox, cuts);
      else if (n.includes('shirt')) {
        m.geometry.computeBoundingBox();
        const wb = new THREE.Box3().copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
        const meters = {
          neckY: wp('Neck').y, shoulderY: wp('LeftArm').y, armX: Math.abs(wp('LeftArm').x), hipsY: wp('Hips').y,
          zc: (wb.min.z + wb.max.z) / 2,
          sleeveLen: 0.42 * Math.abs(wp('LeftForeArm').x - wp('LeftArm').x),
        };
        m.material = shirtMaterial(kit, m.matrixWorld, meters, nm(m));
      }
      else if (n.includes('shorts')) m.material = std(kit.shorts, m);
      else if (n.includes('socks')) m.material = std(kit.socks, m);
      else if (n.includes('shoe')) m.material = std(kit.boots ?? 0x15171a, m, { roughness: 0.45 });
      else if (n.includes('eyelash')) m.material = std(0x1a1410, m, { transparent: true, opacity: 0.8 });
      else if (n.includes('hair')) { m.material = std(kit.hair ?? 0x2a1d14, m, { roughness: 0.65 }); this.hair = m; m.visible = kit.hair !== null; }
      else m.material = std(kit.skin, m, { roughness: 0.6 });
      m.castShadow = true; m.frustumCulled = false;
    }

    this.rest = {};
    for (const [n, b] of Object.entries(this.bones)) this.rest[n] = b.getWorldQuaternion(new THREE.Quaternion());
    const dir = (a, b) => wp(b).sub(wp(a)).normalize();
    this.restDir = {
      Neck: dir('Neck', 'Head'),
      LeftArm: dir('LeftArm', 'LeftForeArm'), LeftForeArm: dir('LeftForeArm', 'LeftHand'), LeftHand: dir('LeftHand', 'LeftHandMiddle1'),
      RightArm: dir('RightArm', 'RightForeArm'), RightForeArm: dir('RightForeArm', 'RightHand'), RightHand: dir('RightHand', 'RightHandMiddle1'),
      LeftUpLeg: dir('LeftUpLeg', 'LeftLeg'), LeftLeg: dir('LeftLeg', 'LeftFoot'), LeftFoot: dir('LeftFoot', 'LeftToeBase'),
      RightUpLeg: dir('RightUpLeg', 'RightLeg'), RightLeg: dir('RightLeg', 'RightFoot'), RightFoot: dir('RightFoot', 'RightToeBase'),
    };
    const lateral = new THREE.Vector3(1, 0, 0); // el modelo en reposo mira a +Z con su izquierda en +X
    this.restBasis = {
      hips: basisQuat(wp('LeftUpLeg').sub(wp('RightUpLeg')), wp('Neck').sub(wp('Hips'))),
      chest: basisQuat(wp('LeftArm').sub(wp('RightArm')), wp('Neck').sub(wp('Hips'))),
      head: basisQuat(lateral, wp('HeadTop_End').sub(wp('Head'))),
    };
    this.legLen = wp('LeftUpLeg').distanceTo(wp('LeftLeg')) + wp('LeftLeg').distanceTo(wp('LeftFoot'));
    this.hipOffset = wp('Hips').sub(wp('LeftUpLeg').add(wp('RightUpLeg')).multiplyScalar(0.5));
    this.D = {}; // delta de rotación en mundo por hueso
    this._q2 = new THREE.Quaternion();
  }

  setScale(s) { this.holder.scale.setScalar(s); }

  // P: array de Vector3 (coords three) indexado por articulación; J: nombre -> índice
  pose(P, J) {
    const g = n => P[J[n]];
    const mid = (a, b) => V().addVectors(g(a), g(b)).multiplyScalar(0.5);
    const D = this.D, rest = this.rest;

    const up = V().subVectors(g('neck'), g('midHip'));
    const dHips = basisQuat(V().subVectors(g('lHip'), g('rHip')), up).multiply(this.restBasis.hips.clone().invert());
    const dChest = basisQuat(V().subVectors(g('lShoulder'), g('rShoulder')), up).multiply(this.restBasis.chest.clone().invert());
    const headC = mid('lEar', 'rEar');
    const dHead = basisQuat(V().subVectors(g('lEar'), g('rEar')), V().subVectors(headC, g('neck'))).multiply(this.restBasis.head.clone().invert());

    D.Hips = dHips;
    D.Spine = dHips.clone().slerp(dChest, 0.33);
    D.Spine1 = dHips.clone().slerp(dChest, 0.66);
    D.Spine2 = dChest;

    const swing = (name, parentD, a, b) => {
      const from = this.restDir[name].clone().applyQuaternion(parentD);
      const to = V().subVectors(b, a).normalize();
      D[name] = new THREE.Quaternion().setFromUnitVectors(from, to).multiply(parentD);
    };
    swing('Neck', dChest, g('neck'), headC);
    D.Head = dHead;
    for (const [S, s] of [['Left', 'l'], ['Right', 'r']]) {
      D[S + 'Shoulder'] = dChest;
      swing(S + 'Arm', dChest, g(s + 'Shoulder'), g(s + 'Elbow'));
      swing(S + 'ForeArm', D[S + 'Arm'], g(s + 'Elbow'), g(s + 'Wrist'));
      swing(S + 'Hand', D[S + 'ForeArm'], g(s + 'Wrist'), mid(s + 'Thumb', s + 'Pinky'));
      swing(S + 'UpLeg', dHips, g(s + 'Hip'), g(s + 'Knee'));
      swing(S + 'Leg', D[S + 'UpLeg'], g(s + 'Knee'), g(s + 'Ankle'));
      swing(S + 'Foot', D[S + 'Leg'], g(s + 'Ankle'), mid(s + 'BigToe', s + 'SmallToe'));
    }

    // aplicar: local = (mundo del padre)^-1 * (D * reposo). Huesos sin dato (dedos, puntas) heredan el D del padre.
    const world = {};
    const apply = (b, parentDelta) => {
      const name = short(b.name);
      const d = D[name] ?? parentDelta;
      const w = d.clone().multiply(rest[name]);
      world[name] = w;
      const pw = b.parent.isBone ? world[short(b.parent.name)] : b.parent.getWorldQuaternion(this._q2);
      b.quaternion.copy(pw.clone().invert().multiply(w));
      for (const c of b.children) if (c.isBone && c.name !== b.name) apply(c, d);
    };
    const hips = this.bones.Hips;
    hips.parent.updateMatrixWorld(true);
    apply(hips, dHips);

    // posición de la cadera: centro de las articulaciones de cadera de los datos + desfase del hueso Hips
    const target = mid('lHip', 'rHip').add(this.hipOffset.clone().applyQuaternion(dHips).multiplyScalar(this.holder.scale.x));
    hips.position.copy(hips.parent.worldToLocal(target));
  }
}
