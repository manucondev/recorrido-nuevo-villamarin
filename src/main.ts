import * as THREE from 'three';
import CameraControls from 'camera-controls';
import { BlendFunction, BloomEffect, BrightnessContrastEffect, HueSaturationEffect, EffectComposer, EffectPass, NormalPass, RenderPass, SSAOEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing';
import { STADIUM as S } from './stadium.config';
import { buildBowl, FIELD, LOOP } from './scene/bowl';
import { buildPitch } from './scene/pitch';
import { buildScreens } from './scene/screens';
import { buildCity, setCityNight } from './scene/city';
import { buildSky, type Mood } from './scene/sky';
import { buildEnvironments } from './scene/environment';
import { loadDaySky } from './scene/daySky';
import { patchSkyOcclusion } from './scene/skyOcclusion';
import { STREET_LIGHT, applyStreetLight } from './scene/streetLight';
import { loadCityTextures } from './scene/textures';
import { loopPoint } from './geometry/loop';
import { STANDS, TIER_NAMES, generateSeats, sectorCode, seatId, seatLabel } from './seats/generate';
import { buildSeatIndex, parseSeatHash, seatHash, seatZones } from './seats/find';
import { ZONE_UNIFORMS } from './scene/zoneHighlight';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { loadMatch, type Match } from './match/match.js';
import { buildCrowd } from './seats/crowd';
import { buildFlags } from './scene/flags';
import { buildWalkers } from './scene/walkers';
import { audioStream, isMuted, playIntro, setCrowdSound, setMuted } from './audio';
import { LITE, QUALITY } from './quality';
import { CINE_LENGTH, SHOTS, SHOTS_ASIENTO, cineAt, recorder, sequenceLength } from './cine';
import { buildCrowd3D } from './scene/crowd';
import { rowOcclusion } from './geometry/occlusion';
import { captureVertical, captureVerticalHD, type CaptureInfo } from './ui/capture';
import type { PhotoLight } from './scene/photoHD';
import { GradientEquirectTexture } from 'three-gpu-pathtracer';
import { buildSeats } from './scene/seats';
import { sectorCamera, seatCamera } from './camera/views';

CameraControls.install({ THREE });

// La pantalla de carga se pinta con la letra de la web: hay que esperarla antes de montar la escena, porque
// mientras se monta el hilo principal está ocupado y el navegador no puede cambiar la letra de reserva por
// la buena (se quedaba con la del sistema toda la carga). Como mucho 1,5 s, por si la red va lenta.
await Promise.race([
  Promise.all(['400', '600'].map(w => document.fonts.load(`${w} 15px 'Barlow SC'`))),
  new Promise(r => setTimeout(r, 1500)),
]);
await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

// ---------- Render ----------
// Penumbra bajo la cubierta en todos los materiales: antes de compilar ninguno
patchSkyOcclusion();
const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance', antialias: false, stencil: false, depth: true });
let pixelRatio = QUALITY.pixelRatio;
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NoToneMapping; // lo hace el postprocesado
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 1, 6000);

const sky = buildSky();
const bowl = buildBowl();
const seats = generateSeats();
// Luz que llega a cada asiento según lo que lo tapa el anfiteatro de encima
const occlusion = new Float32Array(seats.count);
for (let i = 0; i < seats.count; i++) occlusion[i] = rowOcclusion(seats.tier[i]!, seats.row[i]!);
const index = buildSeatIndex(seats);
// Zona y sector de cada asiento: se resaltan al pasar el puntero
const zones = seatZones(seats, index.zones);
const seatLayer = buildSeats(seats, occlusion, zones);
const crowdLayer = buildCrowd3D(seats, zones);
const pitch = buildPitch();
const city = buildCity();
scene.add(sky.mesh, city, bowl, pitch, seatLayer.mesh, seatLayer.near, crowdLayer.group, buildScreens());
applyStreetLight(city); // explanada y suelo (lo de OpenStreetMap se parchea al cargar)
applyStreetLight(bowl.getObjectByName('anexo') ?? bowl);

// Sombras del sol (día y atardecer): el estadio no se mueve, así que el mapa de sombras se calcula
// una vez por cambio de luz y no en cada fotograma
renderer.shadowMap.enabled = true;
// PCF a secas: three ya no tiene PCFSoft y lo cambia a PCF al pintar la primera sombra, lo que invalidaba
// todos los shaders precompilados (el primer cambio de noche a día tardaba casi un segundo)
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
bowl.traverse(o => { if ((o as THREE.Mesh).isMesh && o.name !== 'floodlight') o.castShadow = true; });
pitch.traverse(o => { o.receiveShadow = true; });
seatLayer.mesh.receiveShadow = true;
seatLayer.near.receiveShadow = true;
crowdLayer.group.traverse(o => { o.receiveShadow = true; });

// ---------- Luz ----------
// La luz ambiente sale del mapa de entorno (anillo de focos, cielo, rebote del césped)
const envs = buildEnvironments(renderer);
const hemi = new THREE.HemisphereLight(0x8fa6d6, 0x1a1a1f, 0.35);
const sun = new THREE.DirectionalLight(0xffc28a, 0);
sun.position.set(-400, 120, 300);
sun.shadow.mapSize.set(QUALITY.shadow, QUALITY.shadow);
Object.assign(sun.shadow.camera, { left: -230, right: 230, top: 230, bottom: -230, near: 10, far: 1400 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.05;
scene.add(hemi, sun);

// Focos del anillo de la cubierta, apuntando al césped
const ROOF_UNDER = S.roof.height.value - 2.7;
const spots: THREE.SpotLight[] = [];
const N_SPOTS = 14;
for (let i = 0; i < N_SPOTS; i++) {
  const s = LOOP[Math.floor((i / N_SPOTS) * LOOP.length)]!;
  const [x, z] = loopPoint(s, S.roof.innerEdgeSetback.value + 1);
  // Cada foco cruza el campo hacia el lado contrario, como los proyectores reales: así la luz llega
  // de varias direcciones a cada punto y el césped tiene relieve en vez de un brillo plano
  const spot = new THREE.SpotLight(0xf4f7ff, 0, 0, 0.62, 0.9, 2);
  spot.position.set(x, ROOF_UNDER - 0.3, z);
  spot.target.position.set(-x * 0.25, 0, -z * 0.25);
  scene.add(spot, spot.target);
  spots.push(spot);
}

let mood: Mood = 'noche';
/** Sol de día; cuando carga el cielo fotografiado, se pone donde está el sol en la foto */
const daySun = new THREE.Vector3(-180, 420, 160);
function setMood(m: Mood) {
  mood = m;
  sky.setMood(m);
  setCityNight(city, m === 'noche' ? 1 : m === 'atardecer' ? 0.5 : 0);
  const night = m === 'noche', day = m === 'dia';
  if (day) sun.position.copy(daySun); else sun.position.set(-400, 120, 300);
  // siempre con sombras: si se apagan de noche cambia la iluminación de todos los shaders y hay que
  // recompilarlos al cambiar de día a noche (de noche el sol no luce y su sombra no se nota)
  sun.castShadow = true;
  sun.color.set(day ? 0xffeed8 : 0xffc28a); // sol de Sevilla: cálido
  renderer.shadowMap.needsUpdate = true;
  // Se asigna material a material: con scene.environment three ignora envMapIntensity de cada uno
  // (WebGLRenderer usa scene.environmentIntensity para todos) y la cubierta salía blanca de noche
  // De día la luz ambiente sale del cielo fotografiado (IBL), así que pesa más y el relleno plano menos
  // de día menos relleno del cielo y más sol: sombras con cuerpo y colores con contraste
  const k = night ? 0.42 : day ? 1.9 : 0.8;
  scene.traverse(o => {
    const mats = (o as THREE.Mesh).material;
    if (!mats) return;
    for (const mat of Array.isArray(mats) ? mats : [mats]) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (mat.userData.envBase === undefined) mat.userData.envBase = mat.envMapIntensity;
      if (mat.envMap !== envs[m]) { mat.envMap = envs[m]; mat.needsUpdate = true; }
      mat.envMapIntensity = mat.userData.envBase * k;
    }
  });
  // Bruma: lo lejano se aclara y toma el color del horizonte, como en una foto (sin ella todo parece maqueta)
  scene.fog = new THREE.FogExp2(night ? 0x0b0e15 : day ? 0xc2d3e6 : 0xd2a083, night ? 0.0006 : day ? 0.00048 : 0.0007);
  sky.setFog((scene.fog as THREE.FogExp2).color);
  hemi.intensity = night ? 0 : day ? 0.45 : 1.2;
  sun.intensity = night ? 0 : day ? 4.6 : 2.2;
  saturation.saturation = day ? 0.08 : 0.04;
  contrast.contrast = day ? 0.04 : 0;
  for (const s of spots) s.intensity = night ? 9_000 : 0;
  STREET_LIGHT.on.value = night ? 1 : 0;
  bloom.intensity = night ? 0.6 : day ? 0.15 : 0.3;
  // De día los focos de la cubierta están apagados (y al atardecer, a medio gas)
  const lamps = bowl.getObjectByName('floodlight') as THREE.Mesh | undefined;
  if (lamps) (lamps.material as THREE.MeshStandardMaterial).emissiveIntensity = night ? 14 : day ? 0.4 : 6;
  // Vidrio de la fachada y del anexo: de noche se ve el interior encendido; de día, reflejo del cielo
  bowl.traverse(o => {
    const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (mat && mat.name === 'vidrio-fachada') mat.emissiveIntensity = night ? 0.85 : day ? 0.12 : 0.45;
    if (mat && mat.name === 'bandas-fachada') mat.emissiveIntensity = night ? 0.3 : day ? 0.05 : 0.15;
    if (o.name === 'bombillas-terraza') o.visible = night;
    if (mat && mat.name === 'vidrio-quiosco') mat.emissiveIntensity = night ? 1.1 : 0.15;
    if (mat && mat.name === 'vidrio-palcos') mat.emissiveIntensity = night ? 1.6 : day ? 0.12 : 0.7;
  });
}

// ---------- Postprocesado ----------
const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: Math.min(QUALITY.msaa, renderer.capabilities.maxSamples) });
const bloom = new BloomEffect({ luminanceThreshold: 2.2, luminanceSmoothing: 0.4, mipmapBlur: true, intensity: 1.25, radius: 0.7 });
composer.addPass(new RenderPass(scene, camera));
// Oclusión ambiental en pantalla: oscurece rincones, juntas, bajo los vuelos y entre asientos y personas,
// que es lo que más delata un render sin luz indirecta. `?sinao` la quita (equipos flojos).
const useAO = QUALITY.ao && !new URLSearchParams(location.search).has('sinao');
const normalPass = new NormalPass(scene, camera);
const ssao = new SSAOEffect(camera, normalPass.texture, {
  blendFunction: BlendFunction.MULTIPLY,
  samples: 16, rings: 7,
  worldDistanceThreshold: 420, worldDistanceFalloff: 80,
  worldProximityThreshold: 0.6, worldProximityFalloff: 0.4,
  luminanceInfluence: 0.4, radius: 0.035, intensity: 1.8, bias: 0.035, fade: 0.02,
  resolutionScale: 0.75,
});
if (useAO) composer.addPass(normalPass);
// ACES: curva de cámara de cine, con más contraste que la neutra y sin quemar los blancos de la cubierta
const toneMap = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
if (useAO) composer.addPass(new EffectPass(camera, ssao));
// Etalonaje: de día algo más de saturación y contraste, como una foto a pleno sol (sin él, el ACES deja
// los colores lavados); de noche casi neutro
const saturation = new HueSaturationEffect({ saturation: 0 });
const contrast = new BrightnessContrastEffect({ contrast: 0 });
composer.addPass(new EffectPass(camera, bloom, new VignetteEffect({ darkness: 0.35, offset: 0.35 }), toneMap, saturation, contrast));

// ---------- Cámara ----------
const controls = new CameraControls(camera, renderer.domElement);
controls.smoothTime = 0.6;
controls.draggingSmoothTime = 0.15;
controls.minDistance = 40;
controls.maxDistance = 900;
controls.maxPolarAngle = Math.PI * 0.47;

const VIEWS = {
  // Vista aérea general, girando despacio
  general: [250, 170, 290, 0, 12, 0],
  // Mismo encuadre que el render del club (12-2026): desde el lado de Preferencia, el hotel a la izquierda
  render: [-5, 185, 410, -45, 0, 0],
} as const;
type View = keyof typeof VIEWS;
let autoRotate = true;
/** rad/s del giro automático: más lento dentro del estadio, como una toma de cine */
let autoRotateSpeed = 0.04;

/**
 * Modos de cámara:
 *  - general: órbita alrededor del estadio, desde fuera.
 *  - inside: dentro, en alto sobre el césped; gira despacio mostrando todas las gradas para elegir zona.
 *  - sector: desde el aire, delante del asiento elegido.
 *  - seat: desde el asiento; se mira alrededor arrastrando y se acerca con la rueda (zoom, no se mueve).
 * Todo vuelo se interrumpe al tocar: camera-controls cede el control en cuanto el usuario arrastra.
 */
type Mode = 'general' | 'inside' | 'sector' | 'seat';
let mode: Mode = 'general';
let targetFov = 38;
const A = CameraControls.ACTION;
/** En vertical (móvil) el campo de visión se abre para que desde el asiento entre el campo entero */
const seatFov = (seat: boolean) => (seat ? (camera.aspect < 1 ? 78 : 60) : 38);
function configure(m: Mode) {
  const was = mode;
  mode = m;
  if (m === 'seat' && was !== 'seat') startMatch();
  if (m !== 'seat' && was === 'seat') stopMatch();
  const seat = m === 'seat', inside = m === 'inside';
  // Dentro del estadio la cámara gira sobre sí misma como en el asiento (el objetivo está a 1 m delante)
  const pano = seat || inside;
  controls.minDistance = seat ? 0.05 : m === 'sector' ? 0.5 : inside ? 0.9 : 40;
  controls.maxDistance = seat ? 0.12 : inside ? 1.1 : 900;
  controls.minPolarAngle = seat ? 0.35 : inside ? 1.0 : 0;
  controls.maxPolarAngle = seat ? 2.2 : inside ? 1.7 : Math.PI * 0.47;
  // "Agarrar" el mundo como en una foto 360: arrastrar a la derecha gira la vista a la izquierda
  controls.azimuthRotateSpeed = pano ? -0.35 : 1;
  controls.polarRotateSpeed = pano ? -0.35 : 1;
  controls.mouseButtons.right = pano ? A.NONE : A.TRUCK;
  controls.mouseButtons.wheel = pano ? A.ZOOM : A.DOLLY;
  controls.touches.two = pano ? A.TOUCH_ZOOM : A.TOUCH_DOLLY_TRUCK;
  // Plano cercano: 10 cm desde el asiento para que la fila de delante no se recorte
  camera.near = seat ? 0.1 : 1;
  targetFov = inside ? 58 : seatFov(seat);
  if (!seat) controls.zoomTo(1, true);
  camera.updateProjectionMatrix();
  document.body.dataset.mode = m;
  updateBar();
  paintHome();
}

const goTo = (v: View, smooth = true) => {
  configure('general');
  const [a, b, c, d, e, f] = VIEWS[v];
  controls.smoothTime = 0.8;
  controls.setLookAt(a, b, c, d, e, f, smooth);
  autoRotate = v === 'general';
  autoRotateSpeed = 0.04;
};

/**
 * Entrar al estadio: la cámara baja desde donde esté hasta 18 m sobre el círculo central, mirando a la grada
 * del lado contrario por el que entra y algo hacia abajo. Luego gira sobre sí misma despacio (una vuelta en
 * ~80 s), como una toma de cine, enseñando todas las gradas; al pasar el puntero se resaltan las zonas.
 */
const INSIDE = { height: 18, tilt: 0.16 };
function enterStadium() {
  selectSeat(-1);
  configure('inside');
  // mira hacia donde ya miraba la cámara desde fuera: el vuelo es corto y no da media vuelta
  const az = Math.atan2(-camera.position.z, -camera.position.x);
  const h = INSIDE.height, c = Math.cos(INSIDE.tilt);
  controls.smoothTime = 1.3;
  startFlight(1.3);
  controls.setLookAt(0, h, 0, Math.cos(az) * c, h - Math.sin(INSIDE.tilt), Math.sin(az) * c, true);
  autoRotate = true;
  autoRotateSpeed = 0.08;
}
// Si el usuario toca a mitad de un vuelo hacia el asiento, el vuelo se cancela y se queda en vista libre
// donde esté (con los límites del modo asiento la cámara acabaría pegada al respaldo)
let flightEnds = 0;
const flying = () => performance.now() < flightEnds;
// el amortiguado de camera-controls llega al destino en unas 5 veces su smoothTime
const startFlight = (smooth: number) => { flightEnds = performance.now() + smooth * 5000; };
let touched = false;
controls.addEventListener('controlstart', () => {
  touched = true;
  autoRotate = false;
  if (flying() && mode === 'seat') configure('sector');
  flightEnds = 0;
});

function flyToSector(i: number) {
  if (!(i >= 0 && i < seats.count)) return;
  configure('sector');
  autoRotate = false;
  const { position: p, target: t } = sectorCamera(seats, i);
  controls.smoothTime = 0.5;
  startFlight(0.5);
  controls.setLookAt(p[0], p[1], p[2], t[0], t[1], t[2], true);
}

function flyToSeat(i: number, smooth = true) {
  if (!(i >= 0 && i < seats.count)) return;
  configure('seat');
  autoRotate = false;
  const { eye: e, target: t } = seatCamera(seats, i);
  controls.smoothTime = 0.45;
  if (smooth) startFlight(0.45);
  controls.setLookAt(e[0], e[1], e[2], t[0], t[1], t[2], smooth);
}

/** Escape: de vuelta a la vista general (el paso intermedio por el sector ya no tiene botones) */
function back() {
  selectSeat(-1);
  goTo('general');
}
addEventListener('keydown', e => { if (e.key === 'Escape') back(); });

// ---------- Interfaz ----------
const params = new URLSearchParams(location.search);
// El atardecer se quitó (el cielo quedaba marrón apagado): solo día y noche
const MOODS: Mood[] = ['dia', 'noche'];
// Público: se añade con su botón (o ?publico). Se genera igual en cada visita (semilla fija)
// modo cine (?cine): recorrido fijo para grabar el vídeo de redes; no hay botón que lleve a él
const cineMode = params.has('cine');
// ?cine=asiento: de fuera a dentro y se elige un asiento con la interfaz a la vista (se graba la pestaña)
const tourMode = params.get('cine') === 'asiento';
let crowdOn = params.has('publico') || cineMode;
// Banderas en la grada de animación (Gol Sur, grada baja): van con el público
const flags = buildFlags(seats, { stand: STANDS.findIndex(s => s.id === 'golSur'), tier: 0, every: 80, max: 55 });
crowdLayer.group.add(flags.mesh);
// y gente llegando andando por la explanada
const walkers = buildWalkers();
crowdLayer.group.add(walkers.mesh);
(city.userData.ready as Promise<void>).then(() => walkers.setStreets((city.userData.calles as { p: [number, number][]; w: number }[] | undefined) ?? []));
function refreshCrowd() {
  crowdLayer.group.visible = crowdOn;
  const crowd = buildCrowd(seats, { fill: 0.93, seed: 1907 });
  crowdLayer.set(crowd, occlusion);
  flags.set(crowd.occupied);
}
refreshCrowd();

const ui = document.createElement('div');
ui.innerHTML = `
  <style>
    :root{--verde:#00954c;--verde-osc:#00602f;--panel:rgba(10,14,12,.62);--borde:rgba(255,255,255,.1);--glass:blur(20px) saturate(160%);--ring:inset 0 0 0 1px rgba(255,255,255,.08);--sombra:0 10px 30px rgba(0,0,0,.28);--ease:cubic-bezier(.2,.8,.2,1);--font:'Barlow SC',Bahnschrift,"Roboto Condensed","Arial Narrow",sans-serif-condensed,sans-serif}
    .ui,.seatbar,.finder,.title,.toast,.finder-open,.zonetip{font:500 14px/1.25 var(--font);color:#fff;-webkit-font-smoothing:antialiased}
    /* Estética del Betis: letra estrecha y todo en mayúsculas (los «font:» abreviados reinician el ancho, por eso va aparte) */
    .ui,.ui *,.ui .ib::after,.seatbar,.seatbar *,.finder,.finder *,.title,.title *,.toast,.finder-open,.finder-open *,.zonetip,.zonetip *,.info,.info *,.veil,.veil *{font-stretch:75%;text-transform:uppercase;letter-spacing:.03em}
    /* Barra inferior: tres iconos en una pastilla de cristal, centrada */
    .ui{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);display:flex;gap:2px;padding:5px;border-radius:18px;background:rgba(10,14,12,.58);backdrop-filter:blur(20px) saturate(160%);-webkit-backdrop-filter:blur(20px) saturate(160%);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08),0 10px 30px rgba(0,0,0,.28);z-index:4}
    .ui .ib{position:relative;width:44px;height:44px;display:grid;place-items:center;border:0;border-radius:13px;background:transparent;color:rgba(255,255,255,.74);cursor:pointer;transition:background .18s,color .18s,transform .16s cubic-bezier(.2,.8,.2,1);-webkit-tap-highlight-color:transparent}
    .ui .ib:hover{background:rgba(255,255,255,.08);color:#fff}
    .ui .ib:active{transform:scale(.92)}
    .ui .ib .off{display:none}.ui .ib.muted .off{display:inline}.ui .ib.muted .on{display:none}
    .ui .ib:focus-visible{outline:2px solid #7fe0a8;outline-offset:1px}
    .ui .ib svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
    .ui .ib.on{color:#7fe0a8}
    /* la cámara solo aparece sentado en un asiento */
    .ui .ib.cam{display:none}
    body[data-mode="seat"] .ui .ib.cam{display:grid;animation:ibIn .35s var(--ease)}
    @keyframes ibIn{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}}
    .ui .ib.on::before{content:"";position:absolute;bottom:5px;left:50%;width:4px;height:4px;margin-left:-2px;border-radius:2px;background:#7fe0a8}
    .ui .ib .sw{display:grid;place-items:center;transition:transform .35s cubic-bezier(.2,.8,.2,1),opacity .2s}
    .ui .ib .sw.out{transform:rotate(-70deg) scale(.6);opacity:0}
    /* rótulo al pasar el ratón, encima del botón */
    .ui .ib::after{content:attr(data-tip);position:absolute;bottom:calc(100% + 10px);left:50%;transform:translate(-50%,4px);white-space:nowrap;padding:5px 9px;border-radius:8px;background:rgba(10,14,12,.86);color:#fff;font:500 12px/1 var(--font);letter-spacing:.01em;opacity:0;pointer-events:none;transition:opacity .15s,transform .15s}
    @media (hover:hover){.ui .ib:hover::after{opacity:1;transform:translate(-50%,0);transition-delay:.35s}}
    .info-open{position:fixed;right:14px;bottom:14px;width:30px;height:30px;display:grid;place-items:center;border:0;border-radius:15px;background:rgba(10,14,12,.45);backdrop-filter:blur(12px);color:rgba(255,255,255,.6);cursor:pointer;z-index:4;transition:color .18s,background .18s}
    .info-open:hover{color:#fff;background:rgba(10,14,12,.7)}
    .info-open svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round}
    .info{position:fixed;right:14px;bottom:52px;width:260px;padding:14px 16px;border-radius:14px;background:rgba(10,14,12,.86);backdrop-filter:blur(20px);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08),0 12px 32px rgba(0,0,0,.35);font:400 12px/1.5 var(--font);color:rgba(255,255,255,.78);opacity:0;transform:translateY(6px);pointer-events:none;transition:opacity .18s,transform .18s cubic-bezier(.2,.8,.2,1);z-index:6}
    .info.show{opacity:1;transform:none;pointer-events:auto}
    .info b{display:block;color:#fff;font-weight:600;font-size:13px;margin-bottom:6px}
    .info p{margin:0 0 6px}
    .info a{color:#7fe0a8;text-decoration:none}
    .info a:hover{text-decoration:underline}
    .title{position:fixed;left:16px;top:12px;display:flex;align-items:center;gap:10px;text-shadow:0 1px 8px #000;pointer-events:none}
    .title img{height:46px;filter:drop-shadow(0 2px 6px rgba(0,0,0,.6))}
    .title b{display:block;font-size:23px;font-weight:700;line-height:1}
    .title small{font-size:12px;opacity:.75}
    .fps{position:fixed;right:12px;bottom:4px;color:#9f9;font:11px ui-monospace,monospace}
    .finder-open{position:fixed;right:16px;top:16px;display:flex;align-items:center;gap:8px;border:0;border-radius:14px;background:var(--verde);color:#fff;font-weight:700;font-size:16px;padding:10px 16px 10px 14px;cursor:pointer;box-shadow:0 6px 20px rgba(0,149,76,.35),inset 0 1px 0 rgba(255,255,255,.18);transition:transform .16s var(--ease),background .18s}
    .finder-open:hover{background:#08a557}
    .finder-open:active{transform:scale(.96)}
    .finder-open svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
    .finder{position:fixed;z-index:5;right:16px;top:68px;width:300px;max-width:calc(100vw - 32px);box-sizing:border-box;background:rgba(10,14,12,.82);backdrop-filter:var(--glass);-webkit-backdrop-filter:var(--glass);border-radius:18px;padding:18px;display:none;box-shadow:var(--ring),0 16px 44px rgba(0,0,0,.4)}
    .finder.show{display:block}
    .finder h3{margin:0 0 4px;font-size:22px;font-weight:700}
    .finder p{margin:0 0 12px;opacity:.65;font-size:12px}
    .finder label{display:block;font-size:10px;letter-spacing:.08em;text-transform:uppercase;opacity:.6;margin:10px 0 6px}
    .chips{display:grid;grid-template-columns:1fr 1fr;gap:6px}
    .chips.three{grid-template-columns:1fr 1fr 1fr}
    .chips button{background:rgba(255,255,255,.06);color:#fff;border:1px solid var(--borde);border-radius:10px;padding:8px 6px;cursor:pointer;font:inherit}
    .chips button.on{background:var(--verde);border-color:var(--verde)}
    .selects{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px 6px}
    .selects span{font-size:10px;opacity:.55}
    .finder select{width:100%;background:#101814;color:#fff;border:1px solid var(--borde);border-radius:10px;padding:8px 6px;font:inherit}
    .finder .go{margin-top:14px;width:100%;background:var(--verde);color:#fff;border:0;border-radius:12px;padding:11px;font:600 14px var(--font);cursor:pointer}
    .finder .zone{margin-top:6px;width:100%;background:transparent;color:#fff;border:1px solid var(--borde);border-radius:12px;padding:9px;font:inherit;cursor:pointer}
    .toast{position:fixed;left:50%;top:18px;transform:translate(-50%,-80px);transition:transform .35s var(--ease);background:rgba(10,14,12,.82);backdrop-filter:var(--glass);box-shadow:var(--ring),var(--sombra);padding:10px 16px;border-radius:14px;font-weight:600;z-index:30}
    .toast.show{transform:translate(-50%,0)}
    .zonetip{position:fixed;z-index:20;pointer-events:none;transform:translate(16px,16px);padding:10px 13px;border-radius:12px;background:rgba(10,14,12,.8);backdrop-filter:var(--glass);box-shadow:var(--ring),var(--sombra);opacity:0;transition:opacity .15s}
    .zonetip.show{opacity:1}
    .zonetip b{display:block;font-size:18px;font-weight:700}
    .zonetip span{display:block;color:#7fe0a8;font-weight:600;margin-top:2px}
    .zonetip small{display:block;opacity:.6;margin-top:4px}
    .veil{position:fixed;inset:0;z-index:50;display:grid;place-items:center;background:rgba(0,20,10,.55);backdrop-filter:blur(6px);font:500 14px var(--font);color:#fff}
    .veil>div{display:grid;gap:8px;min-width:240px;padding:20px 24px;border-radius:14px;background:rgba(10,14,12,.85)}
    .veil i{display:block;height:6px;border-radius:3px;background:rgba(255,255,255,.15);overflow:hidden}
    .veil em{display:block;height:100%;width:0;background:var(--verde);transition:width .3s}
    @media (max-width:640px){
      .title{top:calc(12px + env(safe-area-inset-top));right:72px}.title img{height:36px}.title b{font-size:clamp(15px,5.2vw,19px)}
      .finder-open{top:calc(16px + env(safe-area-inset-top))}
      .finder-open{padding:10px 12px}.finder-open span{display:none}
      .finder{top:66px;max-height:calc(100vh - 300px);overflow-y:auto}
    }
  </style>
  <div class="title"><img src="/crest.png" alt=""><div><b>Nuevo Benito Villamarín</b><small>Real Betis Balompié</small></div></div>
  <nav class="ui" aria-label="Vista">
    <button class="ib" data-act="home" data-tip="Entrar al estadio" aria-label="Entrar al estadio"><span class="sw"></span></button>
    <button class="ib" data-act="mood" data-tip="Día" aria-label="Cambiar luz: día"><span class="sw"></span></button>
    <button class="ib" data-act="crowd" data-tip="Añadir público" aria-label="Añadir público" aria-pressed="false"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 19.5a6 6 0 0 1 12 0"/><circle cx="17.2" cy="9.2" r="2.6"/><path d="M16 14.1a5 5 0 0 1 5.5 5.4"/></svg></button>
    <button class="ib" data-act="sound" data-tip="Silenciar" aria-label="Silenciar" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="on" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/><path class="off" d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg></button>
    <button class="ib cam" data-act="photohd" data-tip="Foto HD" aria-label="Hacer foto HD desde este asiento"><svg viewBox="0 0 24 24"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.6-2.2h5.4L16.3 7h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.8" r="3.4"/></svg></button>
  </nav>
  <button class="info-open" aria-label="Créditos" aria-expanded="false"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.6v.1"/></svg></button>
  <div class="info" role="dialog" aria-label="Créditos">
    <b>Créditos</b>
    <p>Diseño y desarrollo: <strong>Manuel Conde</strong>.</p>
    <p>Entorno: datos © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">colaboradores de OpenStreetMap</a>.</p>
    <p>Jugada: movimiento real de <a href="https://github.com/SkillCorner/opendata" target="_blank" rel="noopener">SkillCorner Open Data</a>.</p>
  </div>
  <button class="finder-open" aria-label="Busca tu asiento"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg><span>Busca tu asiento</span></button>
  <div class="finder">
    <h3>Busca tu asiento</h3>
    <p>Elige la zona y verás el estadio desde allí.</p>
    <label>Grada</label>
    <div class="chips" data-k="stand"></div>
    <label>Anfiteatro</label>
    <div class="chips three" data-k="tier"></div>
    <button class="zone">Ver la zona</button>
    <label>Tu localidad</label>
    <div class="selects">
      <span>Sector</span><span>Fila</span><span>Asiento</span>
      <select data-k="sector" aria-label="Sector"></select>
      <select data-k="row" aria-label="Fila"></select>
      <select data-k="seat" aria-label="Asiento"></select>
    </div>
    <button class="go">Ver desde mi asiento</button>
  </div>
  <div class="toast"></div>
  <div class="fps"></div>`;
document.body.appendChild(ui);
const $ = <T extends HTMLElement>(sel: string) => ui.querySelector<T>(sel)!;
const toastEl = $<HTMLDivElement>('.toast');
let toastTimer = 0;
function toast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2200);
}

// Casa: vuelve a la vista general, que gira despacio alrededor del campo
// Primer botón: desde fuera es un estadio y te mete dentro; dentro (o en un asiento) es una casa y te saca
const homeBtn = $<HTMLButtonElement>('[data-act="home"]'), homeSwap = homeBtn.querySelector<HTMLElement>('.sw')!;
const HOME_ICONS = { stadium: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="9.5" rx="9" ry="3.6"/><ellipse cx="12" cy="9.5" rx="4.6" ry="1.6"/><path d="M3 9.5v5.2c0 2 4 3.8 9 3.8s9-1.8 9-3.8V9.5"/><path d="M5.5 4.5v3M18.5 4.5v3"/></svg>', home: '<svg viewBox="0 0 24 24"><path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v11h13V9"/><path d="M10 20v-5.5h4V20"/></svg>' };
let homeShown: 'stadium' | 'home' | '' = '';
function paintHome() {
  const k = mode === 'general' ? 'stadium' : 'home';
  if (k === homeShown) return;
  const first = homeShown === '';
  homeShown = k;
  const t = k === 'stadium' ? 'Entrar al estadio' : 'Vista exterior';
  const paint = () => { homeSwap.innerHTML = HOME_ICONS[k]; homeBtn.dataset.tip = t; homeBtn.setAttribute('aria-label', t); };
  if (first) { paint(); return; }
  homeSwap.classList.add('out');
  setTimeout(() => { paint(); homeSwap.classList.remove('out'); }, 140);
}
paintHome();
homeBtn.onclick = () => {
  if (mode === 'general') enterStadium();
  else { selectSeat(-1); goTo('general'); }
};

// Luz: un solo botón que pasa de día a atardecer y a noche; el icono es la luz actual
const MOOD_UI: Record<Mood, { name: string; icon: string }> = {
  dia: { name: 'Día', icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>' },
  atardecer: { name: 'Atardecer', icon: '<svg viewBox="0 0 24 24"><path d="M2.5 17.5h19M6 21h12"/><path d="M7 17.5a5 5 0 0 1 10 0"/><path d="M12 5.5v3M4.9 10.4l1.7 1.7M19.1 10.4l-1.7 1.7"/></svg>' },
  noche: { name: 'Noche', icon: '<svg viewBox="0 0 24 24"><path d="M19.5 14.6A7.8 7.8 0 1 1 9.4 4.5a6.2 6.2 0 0 0 10.1 10.1z"/></svg>' },
};
const moodBtn = $<HTMLButtonElement>('[data-act="mood"]'), moodSwap = moodBtn.querySelector<HTMLElement>('.sw')!;
let moodNow: Mood = 'noche';
function applyMood(m: Mood, animate = false) {
  moodNow = m;
  setMood(m);
  const paint = () => {
    moodSwap.innerHTML = MOOD_UI[m].icon;
    moodBtn.dataset.tip = MOOD_UI[m].name;
    moodBtn.setAttribute('aria-label', `Cambiar luz (ahora: ${MOOD_UI[m].name.toLowerCase()})`);
  };
  if (!animate) { paint(); return; }
  moodSwap.classList.add('out');
  setTimeout(() => { paint(); moodSwap.classList.remove('out'); }, 140);
}
moodBtn.onclick = () => applyMood(MOODS[(MOODS.indexOf(moodNow) + 1) % MOODS.length]!, true);

// Foto HD desde el asiento (solo visible en la vista desde el asiento)
$<HTMLButtonElement>('[data-act="photohd"]').onclick = () => { void photo(true); };

// Público: se añade y se quita
const crowdBtn = $<HTMLButtonElement>('[data-act="crowd"]');
function paintCrowd() {
  crowdBtn.classList.toggle('on', crowdOn);
  crowdBtn.setAttribute('aria-pressed', String(crowdOn));
  const t = crowdOn ? 'Quitar público' : 'Añadir público';
  crowdBtn.dataset.tip = t;
  crowdBtn.setAttribute('aria-label', t);
}
paintCrowd();
crowdBtn.onclick = () => {
  crowdOn = !crowdOn;
  paintCrowd();
  crowdLayer.group.visible = crowdOn;
  void setCrowdSound(crowdOn);
};

// Sonido: el piano de bienvenida suena con el primer gesto (el navegador no deja antes); botón para silenciar
const soundBtn = $<HTMLButtonElement>('[data-act="sound"]');
function paintSound() {
  const m = isMuted(), t = m ? 'Activar sonido' : 'Silenciar';
  soundBtn.classList.toggle('muted', m);
  soundBtn.setAttribute('aria-pressed', String(m));
  soundBtn.dataset.tip = t;
  soundBtn.setAttribute('aria-label', t);
}
paintSound();
soundBtn.onclick = () => { setMuted(!isMuted()); paintSound(); };
const firstGesture = () => {
  if (cineMode) return; // en el cine el sonido va con el recorrido
  removeEventListener('pointerdown', firstGesture, true);
  removeEventListener('keydown', firstGesture, true);
  playIntro();
  if (crowdOn) void setCrowdSound(true);
};
addEventListener('pointerdown', firstGesture, true);
addEventListener('keydown', firstGesture, true);

// Créditos: discretos, en la esquina
const infoBtn = $<HTMLButtonElement>('.info-open'), infoPanel = $<HTMLDivElement>('.info');
infoBtn.onclick = e => { e.stopPropagation(); const on = infoPanel.classList.toggle('show'); infoBtn.setAttribute('aria-expanded', String(on)); };
addEventListener('pointerdown', e => { if (!infoPanel.contains(e.target as Node) && e.target !== infoBtn) { infoPanel.classList.remove('show'); infoBtn.setAttribute('aria-expanded', 'false'); } });
const fpsEl = $<HTMLDivElement>('.fps');

// --- Buscador: grada → anfiteatro → sector → fila → asiento ---
const finder = $<HTMLDivElement>('.finder');
$<HTMLButtonElement>('.finder-open').onclick = () => finder.classList.toggle('show');
const standChips = $<HTMLDivElement>('[data-k="stand"]'), tierChips = $<HTMLDivElement>('[data-k="tier"]');
const selSector = $<HTMLSelectElement>('[data-k="sector"]'), selRow = $<HTMLSelectElement>('[data-k="row"]'), selSeat = $<HTMLSelectElement>('[data-k="seat"]');
let fStand = 1, fTier = 0;
const chip = (label: string, onClick: () => void) => {
  const b = document.createElement('button');
  b.textContent = label; b.onclick = onClick;
  return b;
};
STANDS.forEach((s, k) => standChips.append(chip(s.name, () => { fStand = k; refreshZone(true); })));
TIER_NAMES.forEach((t, k) => tierChips.append(chip(t.replace('Grada ', '').replace(/^./, c => c.toUpperCase()), () => { fTier = k; refreshZone(true); })));
const options = (sel: HTMLSelectElement, values: (string | number)[]) => {
  sel.replaceChildren(...values.map(v => new Option(String(v), String(v))));
};
const currentZone = () => index.zones.find(z => z.stand === fStand && z.tier === fTier)!;
function refreshZone(fly: boolean) {
  [...standChips.children].forEach((b, k) => b.classList.toggle('on', k === fStand));
  [...tierChips.children].forEach((b, k) => b.classList.toggle('on', k === fTier));
  options(selSector, currentZone().sectors);
  refreshRows();
  if (fly) showZone();
}
function refreshRows() {
  const info = index.sector(Number(selSector.value))!;
  options(selRow, Array.from({ length: info.rows }, (_, k) => k + 1));
  refreshSeats();
}
function refreshSeats() {
  const info = index.sector(Number(selSector.value))!;
  options(selSeat, Array.from({ length: info.seatsInRow(Number(selRow.value)) }, (_, k) => k + 1));
}
selSector.onchange = refreshRows;
selRow.onchange = refreshSeats;
function showZone() {
  const i = index.zoneCenter(currentZone());
  selectSeat(-1);
  flyToSector(i);
}
$<HTMLButtonElement>('.zone').onclick = showZone;
$<HTMLButtonElement>('.go').onclick = () => {
  const i = index.find(Number(selSector.value), Number(selRow.value), Number(selSeat.value));
  if (i < 0) return;
  finder.classList.remove('show');
  selectSeat(i);
  flyToSeat(i);
};
/** Deja el buscador apuntando al asiento elegido, para que se vea dónde está */
function syncFinder(i: number) {
  const z = index.zones.find(z => z.sectors.includes(Number(sectorCode(seats, i))));
  if (!z) return;
  fStand = z.stand; fTier = z.tier;
  refreshZone(false);
  selSector.value = sectorCode(seats, i); refreshRows();
  selRow.value = String(seats.row[i]! + 1); refreshSeats();
  selSeat.value = String(seats.num[i]);
}
refreshZone(false);

// ---------- Barra del asiento ----------
const bar = document.createElement('div');
bar.className = 'seatbar';
bar.innerHTML = `
  <style>
    .seatbar{position:fixed;left:50%;bottom:78px;white-space:nowrap;transform:translate(-50%,calc(100% + 90px));opacity:0;transition:transform .45s var(--ease),opacity .25s;display:flex;align-items:stretch;background:var(--panel);backdrop-filter:var(--glass);-webkit-backdrop-filter:var(--glass);box-shadow:var(--ring),var(--sombra);border-radius:18px;overflow:hidden}
    .seatbar.show{transform:translate(-50%,0);opacity:1}
    .seatbar .f{padding:11px 16px;border-left:1px solid var(--borde)}
    .seatbar .f:first-of-type{border-left:0}
    .seatbar small{display:block;font-size:11px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;opacity:.5;margin-bottom:2px}
    .seatbar b{font-size:22px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.05}
    @media (max-width:640px){
      .seatbar{left:8px;right:8px;bottom:76px;transform:translateY(calc(100% + 200px));flex-wrap:wrap}
      .seatbar.show{transform:none}
      .seatbar .f{flex:1;padding:8px 10px}
      .seatbar .f:first-of-type{flex-basis:100%;border-bottom:1px solid rgba(255,255,255,.1)}
      .seatbar .f:nth-of-type(2){border-left:0}
    }
  </style>
  <div class="f"><small>Grada</small><b data-k="stand"></b></div>
  <div class="f"><small>Sector</small><b data-k="sector"></b></div>
  <div class="f"><small>Fila</small><b data-k="row"></b></div>
  <div class="f"><small>Asiento</small><b data-k="seat"></b></div>
`;
document.body.appendChild(bar);
const fill = (k: string, v: string) => { bar.querySelector<HTMLElement>(`[data-k="${k}"]`)!.textContent = v; };
function updateBar() {}

function captureInfo(i: number): CaptureInfo {
  const l = seatLabel(seats, i);
  return { zone: `${l.stand} · ${l.tier}`, sector: l.sector, row: l.row, seat: l.seat };
}
/** Luz de la foto HD según el ambiente: de día el cielo fotografiado (sol incluido); si no, cielo de color y luces */
let dayTex: THREE.Texture | null = null;
function photoLight(): PhotoLight {
  if (mood === 'dia' && dayTex) return { environment: dayTex, environmentIntensity: 1, lights: [], exposure: 1.1 };
  const g = new GradientEquirectTexture(256);
  if (mood === 'noche') {
    g.topColor.set(0x05070d); g.bottomColor.set(0x020203); g.exponent = 2; g.update();
    return { environment: g, environmentIntensity: 1, lights: spots, exposure: 1 };
  }
  g.topColor.set(0x3a5a8c); g.bottomColor.set(0xffa060); g.exponent = 3; g.update();
  return { environment: g, environmentIntensity: 0.8, lights: [sun], exposure: 0.9 };
}
let photoBusy = false;
async function photo(hd = false) {
  if (selectedSeat < 0 || photoBusy) return;
  let canvas: HTMLCanvasElement;
  if (hd) {
    photoBusy = true;
    const veil = document.createElement('div');
    veil.className = 'veil';
    veil.innerHTML = '<div><b>Revelando la foto</b><span>Preparando la escena…</span><i><em></em></i></div>';
    document.body.appendChild(veil);
    const label = veil.querySelector('span')!, barEl = veil.querySelector('em')!;
    const matchShown = match?.group.visible ?? false;
    if (match) match.group.visible = false;
    try {
      canvas = await captureVerticalHD(renderer, scene, camera, captureInfo(selectedSeat), photoLight(), (f, stage) => {
        label.textContent = stage === 'preparando' ? 'Preparando la escena…' : stage === 'compilando' ? 'Preparando el trazado de rayos…' : 'Calculando la luz…';
        barEl.style.width = `${Math.round((stage === 'preparando' ? f * 0.15 : 0.15 + f * 0.85) * 100)}%`;
      });
    } catch (e) {
      console.error(e);
      toast('No se pudo hacer la foto HD');
      return;
    } finally {
      veil.remove();
      photoBusy = false;
      if (match) match.group.visible = matchShown;
    }
  } else canvas = await captureVertical(renderer, composer, camera, captureInfo(selectedSeat));
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/png'));
  if (!blob) return;
  const name = `villamarin-${seatId(seats, selectedSeat)}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) { await navigator.share({ files: [file] }); return; }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Foto guardada');
}

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
// Lo que tapa los asientos al elegir: las piezas del cuenco y la membrana de la cubierta
const occluders = [...bowl.children.filter(o => (o as THREE.Mesh).isMesh), bowl.getObjectByName('membrana')!];
// Índice espacial (BVH) en esas piezas: 175.000 triángulos probados uno a uno costaban ~25 ms por consulta.
// Solo se cambia el raycast de estas mallas; las geometrías no se mueven, así que se calcula una vez.
for (const o of occluders) {
  const m = o as THREE.Mesh;
  m.geometry.boundsTree = computeBoundsTree.call(m.geometry);
  m.raycast = acceleratedRaycast;
}
raycaster.firstHitOnly = true;
function seatAt(clientX: number, clientY: number): number {
  pointer.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(occluders, false)[0];
  return seatLayer.pick(raycaster, hit ? hit.distance : Infinity);
}
let selectedSeat = -1;
function selectSeat(i: number) {
  selectedSeat = i;
  seatLayer.select(i);
  crowdLayer.hide(i); // el asiento elegido queda libre: es el tuyo
  bar.classList.toggle('show', i >= 0);
  // La URL siempre apunta al asiento elegido, para poder copiarla tal cual
  history.replaceState(null, '', i >= 0 ? seatHash(seats, i) : location.pathname + location.search);
  if (i < 0) return;
  syncFinder(i);
  const l = seatLabel(seats, i);
  fill('stand', `${l.stand} · ${l.tier}`); fill('sector', l.sector); fill('row', String(l.row)); fill('seat', String(l.seat));
}
// Zona bajo el puntero: se resalta (y su sector, más fuerte) con una etiqueta junto al cursor.
// Solo fuera de la vista desde el asiento, que es cuando se está eligiendo dónde sentarse.
const zoneTip = document.createElement('div');
zoneTip.className = 'zonetip';
zoneTip.setAttribute('aria-hidden', 'true');
document.body.appendChild(zoneTip);
let zoneTarget = 0;
function hoverZone(i: number, x: number, y: number) {
  const on = i >= 0 && mode !== 'seat' && zones.zone[i]! >= 0;
  zoneTarget = on ? 1 : 0;
  zoneTip.classList.toggle('show', on);
  if (!on) return;
  ZONE_UNIFORMS.uZone.value = zones.zone[i]!;
  ZONE_UNIFORMS.uSector.value = zones.sector[i]!;
  const l = seatLabel(seats, i);
  zoneTip.innerHTML = `<b></b><span></span><small>Clic para verlo desde aquí</small>`;
  zoneTip.querySelector('b')!.textContent = `${l.stand} · ${l.tier}`;
  zoneTip.querySelector('span')!.textContent = `Sector ${l.sector}`;
  // que no se salga por la derecha ni por abajo
  const w = zoneTip.offsetWidth, h = zoneTip.offsetHeight;
  zoneTip.style.left = `${Math.min(x, innerWidth - w - 24)}px`;
  zoneTip.style.top = `${Math.min(y, innerHeight - h - 24)}px`;
}
// El resaltado tiene que coincidir siempre con lo que elegiría un clic: se recalcula al mover el puntero
// y también cuando se mueve la cámara con el puntero quieto (vuelos, amortiguado, giro automático).
let hoverQueued = false, lastMove = { x: 0, y: 0 }, pointerIn = false, hoveredSeat = -1;
let camMoved = false, camWasMoving = false;
function queueHover() {
  if (hoverQueued) return;
  hoverQueued = true;
  requestAnimationFrame(() => {
    hoverQueued = false;
    if (!pointerIn) return;
    const i = seatAt(lastMove.x, lastMove.y);
    hoveredSeat = i;
    seatLayer.hover(i);
    crowdLayer.hover(i);
    hoverZone(i, lastMove.x, lastMove.y);
    renderer.domElement.style.cursor = i >= 0 ? 'pointer' : '';
  });
}
function clearHover() {
  hoveredSeat = -1;
  seatLayer.hover(-1);
  crowdLayer.hover(-1);
  hoverZone(-1, 0, 0);
}
renderer.domElement.addEventListener('pointermove', e => {
  lastMove = { x: e.clientX, y: e.clientY };
  pointerIn = e.pointerType !== 'touch' && !e.buttons; // táctil o arrastrando: sin resaltado
  if (!pointerIn) { clearHover(); return; }
  queueHover();
});
renderer.domElement.addEventListener('pointerleave', () => { pointerIn = false; clearHover(); });
// Clic sin arrastre: elige asiento (arrastrar sigue girando la cámara)
let down = { x: 0, y: 0 };
renderer.domElement.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('click', e => {
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  const i = seatAt(e.clientX, e.clientY);
  if (i < 0) return; // clic en vacío: no se pierde la selección
  selectSeat(i);
  flyToSeat(i);
});
// ---------- Jugada de 12 s al entrar en un asiento ----------
// Sin controles: al entrar en un asiento se reproduce desde el principio y se repite tras una breve pausa.
// Se carga la primera vez que se entra (modelo de jugador y 12 s de movimiento real); mientras tanto el
// campo está vacío y los jugadores aparecen en cuanto están listos.
const MATCH_REST = 2.5; // segundos quieto al final antes de repetir
let match: Match | null = null, matchLoading: Promise<void> | null = null, matchT = 0;
/**
 * Carga la jugada y compila sus shaders sin bloquear la página. Se llama en segundo plano al acabar de
 * cargar el estadio, así que al entrar en un asiento ya suele estar lista (antes, la primera entrada
 * congelaba la página unos 4 s compilando los jugadores).
 */
function ensureMatch(): Promise<void> {
  if (match) return Promise.resolve();
  matchLoading ??= loadMatch(`${import.meta.env.BASE_URL}jugada/`)
    .then(async m => {
      m.group.visible = false;
      scene.add(m.group);
      try {
        // con el entorno de cada ambiente (el de día es otro tamaño de mapa y cambia el shader)
        const mats: THREE.MeshStandardMaterial[] = [];
        m.group.traverse(o => { const mm = (o as THREE.Mesh).material; if (mm instanceof THREE.MeshStandardMaterial) mats.push(mm); });
        for (const env of new Set(MOODS.map(x => envs[x]))) {
          for (const mm of mats) { mm.envMap = env; mm.needsUpdate = true; }
          await precompile(m.group, scene);
        }
        for (const mm of mats) { mm.envMap = envs[mood]; mm.needsUpdate = true; }
        // y las texturas (equipaciones, dorsales, escudos: ~140) a la GPU de pocas en pocas, sin parar la imagen
        const texs = new Set<THREE.Texture>();
        m.group.traverse(o => {
          const mm = (o as THREE.Mesh).material as (THREE.Material & Record<string, unknown>) | undefined;
          if (!mm) return;
          for (const v of Object.values(mm)) if (v instanceof THREE.Texture) texs.add(v);
          const u = (mm.userData as { uniforms?: Record<string, { value: unknown }> }).uniforms;
          if (u) for (const x of Object.values(u)) if (x.value instanceof THREE.Texture) texs.add(x.value);
        });
        let n = 0;
        for (const t of texs) {
          renderer.initTexture(t);
          if (++n % 6 === 0) await new Promise(r => requestAnimationFrame(r));
        }
      } catch (e) { console.warn('Jugada sin precompilar', e); }
      match = m;
      m.group.visible = mode === 'seat';
      matchT = 0;
      m.setFrame(0);
    })
    .catch(e => { console.error('Jugada no disponible', e); })
    .finally(() => { matchLoading = null; });
  return matchLoading;
}
function startMatch() {
  matchT = 0;
  if (match) { match.group.visible = true; match.setFrame(0); return; }
  void ensureMatch();
}
function stopMatch() {
  if (match) match.group.visible = false;
}
function tickMatch(dt: number) {
  if (!match || !match.group.visible) return;
  matchT += Math.min(dt, 0.1);
  if (matchT > match.duration + MATCH_REST) matchT = 0;
  match.setFrame(Math.min(matchT, match.duration) * match.fps);
}

const showFps = params.has('fps');

// Parámetros de la URL: entrada no fiable, solo valores conocidos
const moodParam = params.get('mood') as Mood;
applyMood(MOODS.includes(moodParam) ? moodParam : 'noche');
const viewParam = params.get('view') as View;
goTo(viewParam in VIEWS ? viewParam : 'general', false);

/**
 * Enlace a un asiento (#s=207-6-22). Al abrir la página se aparece directamente en el asiento (sin vuelo,
 * para llegar a la vista cuanto antes); si cambia el hash con la página abierta, se vuela.
 */
function openFromHash(smooth: boolean) {
  const p = parseSeatHash(location.hash);
  if (!p) return false;
  const i = index.find(p.sector, p.row, p.num);
  if (i < 0) { toast('Ese asiento no existe'); return false; }
  selectSeat(i);
  flyToSeat(i, smooth);
  return true;
}
// Animación de entrada: si no se abre un asiento, la cámara llega desde lejos y alto hasta la vista
const introWanted = !cineMode && !openFromHash(false) && !viewParam && !params.has('sinintro');
if (introWanted) controls.setLookAt(900, 620, 1100, 0, 0, 0, false);
/** La entrada arranca cuando la escena ya está lista para pintarse (ver warmUp) */
function startIntro() {
  if (!introWanted) return;
  controls.smoothTime = 2.2;
  const [a, b, c, d, e, f] = VIEWS.general;
  controls.setLookAt(a, b, c, d, e, f, true);
  autoRotate = false;
  setTimeout(() => { if (mode === 'general' && !touched) autoRotate = true; }, 6000);
}
addEventListener('hashchange', () => { openFromHash(true); });

// ---------- Modo cine ----------
// ?cine: imagen de tamaño fijo (1920×1080, o 1080×1920 con &vertical) encajada en la ventana, sin interfaz.
// ?cine=asiento: de fuera a dentro y luego, con la interfaz, se elige un asiento con el buscador.
// Un clic en «Empezar» lanza el recorrido (y el sonido, que el navegador solo deja tras un gesto); con
// &grabar se graba (el lienzo, o la pestaña entera en «asiento») con el sonido y al acabar se descarga.
let cineStart = -1, cineShot = -1;
let cineRec: ReturnType<typeof recorder> | null = null;
const cineShots = tourMode ? SHOTS_ASIENTO : SHOTS;
const TOUR_UI = 22; // segundos de la parte con interfaz (buscador y vuelo al asiento)
if (cineMode) {
  autoRotate = false;
  const style = document.createElement('style');
  style.textContent = `body.cine > :not(canvas):not(#carga):not(.cine-start) { display: none !important; }
    body.cine { background: #000; }
    body.cine > canvas { position: fixed; inset: 0; width: 100vw !important; height: 100vh !important; object-fit: contain; }
    .cine-start { position: fixed; inset: auto 0 24px 0; margin: auto; width: max-content; padding: 10px 18px; border: 0; border-radius: 8px;
      background: #00954c; color: #fff; font: 600 15px system-ui, sans-serif; cursor: pointer; z-index: 100; }
    body.cine-oculta > :not(canvas):not(#carga):not(.cine-start) { opacity: 0 !important; pointer-events: none !important; }
    body.cine-tour > :not(canvas):not(#carga):not(.cine-start):not(.cine-cursor) { transition: opacity .8s ease; }
    .cine-cursor { position: fixed; left: 0; top: 0; z-index: 200; width: 26px; height: 26px; pointer-events: none; opacity: 0;
      transition: transform .95s cubic-bezier(.45,0,.2,1), opacity .4s; filter: drop-shadow(0 2px 4px rgba(0,0,0,.5)); }
    .cine-cursor.on { opacity: 1; }
    .cine-cursor i { position: absolute; left: -14px; top: -14px; width: 28px; height: 28px; border-radius: 50%; background: rgba(255,255,255,.55); transform: scale(0); opacity: 0; }
    .cine-cursor.click i { animation: cine-clic .45s ease-out; }
    @keyframes cine-clic { from { transform: scale(.2); opacity: .9; } to { transform: scale(1.6); opacity: 0; } }
    .cine-focus { outline: 2px solid #4fdc8f !important; outline-offset: 2px; transition: outline-color .2s; }`;
  document.head.append(style);
  if (tourMode) {
    // tamaño de la ventana (con la interfaz encima); se graba la pestaña entera, mejor a pantalla completa
    document.body.classList.add('cine-tour', 'cine-oculta');
  } else {
    // imagen de tamaño fijo encajada en la ventana, sin interfaz; se graba solo el lienzo
    const vertical = params.has('vertical'), W = vertical ? 1080 : 1920, H = vertical ? 1920 : 1080;
    document.body.classList.add('cine');
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    composer.setSize(W, H);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
  }
  const total = Math.round(sequenceLength(cineShots) + (tourMode ? TOUR_UI : 0));
  const btn = document.createElement('button');
  btn.className = 'cine-start';
  btn.textContent = params.has('grabar') ? `Empezar y grabar (${total} s)` : 'Empezar recorrido';
  btn.hidden = true;
  document.body.append(btn);
  const wait = setInterval(() => { if (sceneReady && !document.getElementById('carga')) { btn.hidden = false; clearInterval(wait); } }, 200);
  btn.onclick = async () => {
    btn.remove();
    setMuted(false);
    if (params.has('grabar')) {
      if (tourMode) {
        // la pestaña entera (lienzo + interfaz); el navegador pide permiso: «esta pestaña»
        let tab: MediaStream;
        try {
          tab = await navigator.mediaDevices.getDisplayMedia({
            video: { displaySurface: 'browser', frameRate: 60, width: { ideal: 1920 }, height: { ideal: 1080 }, cursor: 'never' },
            audio: false, preferCurrentTab: true, selfBrowserSurface: 'include',
          } as DisplayMediaStreamOptions);
        } catch { location.reload(); return; }
        cineRec = recorder(tab, audioStream(), 'villamarin-asiento');
        await new Promise(r => setTimeout(r, 700)); // que desaparezca el aviso de compartir
      } else {
        cineRec = recorder(renderer.domElement, audioStream());
      }
      cineRec.start();
    }
    if (tourMode) renderer.domElement.style.pointerEvents = 'none'; // el ratón real no resalta zonas
    cineStart = performance.now();
  };
}
function tickCine() {
  if (cineStart < 0) return;
  const pos = new THREE.Vector3(), look = new THREE.Vector3();
  const at = cineAt((performance.now() - cineStart) / 1000, pos, look, cineShots);
  if (!at) {
    cineStart = -1;
    if (tourMode) void tourScript().then(() => cineRec?.stop());
    else void cineRec?.stop();
    return;
  }
  if (at.shot !== cineShot) {
    cineShot = at.shot;
    const sh = cineShots[at.shot]!;
    if (sh.mood && sh.mood !== mood) setMood(sh.mood);
    if (sh.fov) { targetFov = sh.fov; camera.fov = sh.fov; camera.updateProjectionMatrix(); }
    if (sh.onStart === 'piano') playIntro(true);
    if (sh.onStart === 'aficion') void setCrowdSound(true);
  }
  void controls.setLookAt(pos.x, pos.y, pos.z, look.x, look.y, look.z, false);
}

/** Parte con interfaz del recorrido «asiento»: un cursor dibujado abre el buscador y elige el asiento */
async function tourScript() {
  const sleep = (s: number) => new Promise(r => setTimeout(r, s * 1000));
  const cur = document.createElement('div');
  cur.className = 'cine-cursor';
  cur.innerHTML = '<i></i><svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.8L4 20z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  cur.style.transform = `translate(${innerWidth * 0.62}px, ${innerHeight * 0.8}px)`;
  document.body.append(cur);
  const move = async (el: Element, dur = 1) => {
    const r = el.getBoundingClientRect();
    cur.style.transform = `translate(${r.left + r.width * 0.55}px, ${r.top + r.height * 0.55}px)`;
    await sleep(dur);
  };
  const click = async (el: HTMLElement) => {
    cur.classList.remove('click'); void cur.offsetWidth; cur.classList.add('click');
    await sleep(0.12);
    el.click();
  };
  const pick = async (sel: HTMLSelectElement, value: string) => {
    await move(sel, 0.8);
    sel.classList.add('cine-focus');
    cur.classList.remove('click'); void cur.offsetWidth; cur.classList.add('click');
    await sleep(0.25);
    if ([...sel.options].some(o => o.value === value)) sel.value = value;
    sel.dispatchEvent(new Event('change'));
    await sleep(0.5);
    sel.classList.remove('cine-focus');
  };
  document.body.classList.remove('cine-oculta');
  await sleep(1);
  cur.classList.add('on');
  await sleep(0.4);
  const open = $<HTMLButtonElement>('.finder-open');
  await move(open);
  await click(open);
  await sleep(0.9);
  const byText = (box: Element, t: string) => [...box.children].find(b => b.textContent?.trim().toLowerCase() === t) as HTMLElement;
  const pref = byText(standChips, 'preferencia');
  await move(pref); await click(pref);
  await sleep(2.2);
  const media = byText(tierChips, 'media');
  await move(media); await click(media);
  await sleep(2.2);
  await pick(selSector, '207');
  await pick(selRow, '6');
  await pick(selSeat, '22');
  const go = $<HTMLButtonElement>('.go');
  await move(go, 0.9); await click(go);
  await sleep(0.6);
  cur.classList.remove('on');
  await sleep(7);
}

// ---------- Bucle ----------
addEventListener('resize', () => {
  if (cineMode && !tourMode) return; // tamaño fijo: el lienzo se encaja por CSS
  camera.aspect = innerWidth / innerHeight;
  targetFov = seatFov(mode === 'seat');
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

let sceneReady = false;
const clock = new THREE.Clock();
let frames = 0, acc = 0, readyAt = -1, slowSecs = 0;
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  // con el puntero sobre la grada el estadio se queda quieto: lo resaltado es lo que se elegirá
  if (autoRotate && !(hoveredSeat >= 0 && mode !== 'seat')) controls.rotate(dt * autoRotateSpeed, 0, false);
  if (cineMode) tickCine();
  if (Math.abs(camera.fov - targetFov) > 0.01) { camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); camMoved = true; }
  if (controls.update(dt)) camMoved = true;
  // cámara en marcha con el puntero quieto: el resaltado se recalcula en cada fotograma (~0,2 ms con el BVH)
  // y una vez más al pararse: el último paso del amortiguado puede no contar como movimiento
  if (pointerIn && (camMoved || camWasMoving)) queueHover();
  camWasMoving = camMoved;
  camMoved = false;
  crowdLayer.update(clock.elapsedTime, camera);
  (city.userData.tick as ((dt: number) => void) | undefined)?.(Math.min(dt, 0.1)); // tráfico del barrio
  if (crowdOn) { flags.update(clock.elapsedTime); walkers.update(clock.elapsedTime, dt); }
  // el resaltado de zona entra y sale en ~0,15 s
  if (mode === 'seat' && zoneTarget) hoverZone(-1, 0, 0);
  ZONE_UNIFORMS.uZoneFade.value += (zoneTarget - ZONE_UNIFORMS.uZoneFade.value) * Math.min(1, dt * 12);
  seatLayer.update(camera);
  tickMatch(dt);
  if (!photoBusy && sceneReady) composer.render(dt);
  frames++; acc += dt;
  // modo ligero: si aun así va a tirones, se baja la resolución interna por pasos (nunca se vuelve a subir,
  // para que no oscile); solo con la escena ya cargada y la pestaña a la vista
  // (los primeros 6 s tras cargar no cuentan: compila shaders y llega el barrio; hacen falta 2 s lentos seguidos)
  if (acc >= 1 && LITE && sceneReady && !document.hidden) {
    if (readyAt < 0) readyAt = clock.elapsedTime;
    slowSecs = clock.elapsedTime - readyAt > 6 && frames / acc < 28 ? slowSecs + 1 : 0;
    if (slowSecs >= 2 && pixelRatio > QUALITY.minPixelRatio) {
      slowSecs = 0;
      pixelRatio = Math.max(QUALITY.minPixelRatio, pixelRatio - 0.15);
      renderer.setPixelRatio(pixelRatio);
      composer.setSize(innerWidth, innerHeight);
    }
  }
  if (acc >= 1) { if (showFps) fpsEl.textContent = `${Math.round(frames / acc)} fps`; (window as any).__fps = frames / acc; frames = 0; acc = 0; }
});

// Para depurar desde la consola
Object.assign(window, { __app: { THREE, scene, toneMap, ssao, camera, controls, renderer, FIELD, occluders, seatLayer, goTo, setMood, seats, seatAt, seatId, selectSeat, get selectedSeat() { return selectedSeat; }, get mode() { return mode; }, stopAuto() { autoRotate = false; }, flyToSeat, flyToSector, back, seatCamera, index, toast, capture: () => selectedSeat >= 0 ? captureVertical(renderer, composer, camera, captureInfo(selectedSeat)) : null, captureHD: async (p: (f: number, s: string) => void = () => {}) => { photoBusy = true; try { return await captureVerticalHD(renderer, scene, camera, captureInfo(selectedSeat), photoLight(), p); } finally { photoBusy = false; } } } });

// El entorno de OpenStreetMap llega después: repartirle el mapa de entorno y las sombras del ambiente actual
(city.userData.ready as Promise<void>).then(() => setMood(mood));
// mobiliario y arbustos de las terrazas del anexo (modelos que cargan aparte): luz y entorno del momento
(bowl.getObjectByName('anexo')?.userData.ready as Promise<void> | undefined)?.then(() => { applyStreetLight(bowl.getObjectByName('anexo')!); setMood(mood); });

// Cielo de día fotografiado: fondo, luz ambiente y posición del sol
const daySkyReady = loadDaySky(renderer).then(({ tex, env, sunDir }) => {
  sky.setPhoto(tex);
  dayTex = tex;
  envs.dia = env;
  daySun.copy(sunDir).multiplyScalar(470);
  if (daySun.y < 150) daySun.y = 150; // sin soles rasantes: las sombras taparían medio estadio
  setMood(mood);
}).catch(err => console.warn('Sin cielo fotografiado:', err));
// Texturas del entorno (asfalto, aceras, tejas, hierba)
loadCityTextures(renderer);

/**
 * Antes de pintar nada: espera a lo que llega aparte (barrio, terrazas, cielo de día) y compila los shaders
 * de día y de noche en paralelo (KHR_parallel_shader_compile), sin congelar la página. Antes se
 * compilaban al pintarse por primera vez: la carga se quedaba pillada a trozos y el primer cambio de día
 * a noche tardaba casi un segundo.
 */
/**
 * Compila sin bloquear (en paralelo) los shaders con que se pintará `root`: los de la escena, tal como
 * los pinta el compositor (en su buffer intermedio, sin tono ni sRGB: si se compilan para la pantalla son
 * otros y se recompilan al pintar), y los del pase de normales de la oclusión ambiental. Mientras dura,
 * los objetos de `root` llevan otro material: solo se llama con la escena sin pintarse o con `root` oculto.
 */
async function precompile(root: THREE.Object3D, target: THREE.Scene | null = null) {
  const prev = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget((composer as unknown as { inputBuffer: THREE.WebGLRenderTarget }).inputBuffer);
    await renderer.compileAsync(root, camera, target);
    if (!useAO) return;
    const normals = new THREE.MeshNormalMaterial(), saved = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.material) { saved.set(m, m.material); m.material = normals; } });
    renderer.setRenderTarget((normalPass as unknown as { renderTarget: THREE.WebGLRenderTarget }).renderTarget);
    try { await renderer.compileAsync(root, camera, target); } finally { saved.forEach((mat, m) => { m.material = mat; }); }
  } finally { renderer.setRenderTarget(prev); }
}

async function warmUp() {
  const wait = (p: Promise<unknown> | undefined) => Promise.race([p ?? Promise.resolve(), new Promise(r => setTimeout(r, 12_000))]);
  await Promise.all([wait(city.userData.ready as Promise<void>), wait(bowl.getObjectByName('anexo')?.userData.ready as Promise<void> | undefined), wait(daySkyReady)]);
  const start = mood;
  try {
    for (const m of [...MOODS.filter(x => x !== start), start]) { setMood(m); await precompile(scene); }
  } catch (e) { console.warn('Shaders sin precompilar', e); setMood(start); }
  // El primer fotograma aún compila lo que no se puede preparar aparte (las sombras y el pase de normales
  // de la oclusión ambiental, ~3 s en Windows): se pinta todavía bajo el velo de carga, cuya barra sigue
  // moviéndose porque va en CSS
  const veil = document.getElementById('carga');
  const label = veil?.querySelector('span');
  if (label) label.textContent = 'Encendiendo los focos…';
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  sceneReady = true;
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  veil?.classList.add('fuera');
  setTimeout(() => veil?.remove(), 700);
  startIntro();
  // la jugada del modo asiento, cuando la página esté tranquila
  setTimeout(() => void ensureMatch(), 2500);
}
void warmUp();

