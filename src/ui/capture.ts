import * as THREE from 'three';
import type { EffectComposer } from 'postprocessing';
import { renderPhotoHD, type PhotoLight } from '../scene/photoHD';

export interface CaptureInfo {
  zone: string;
  sector: string;
  row: number;
  seat: number;
}

const W = 1080, H = 1920;
let crest: HTMLImageElement | null = null;
const crestReady = new Promise<void>(resolve => {
  const img = new Image();
  img.onload = () => { crest = img; resolve(); };
  img.onerror = () => resolve();
  img.src = '/crest.png';
});

/**
 * Foto vertical (1080 × 1920, formato stories y reels) de lo que se ve desde el asiento, con el escudo
 * y la ubicación encima. Se renderiza a ese tamaño aparte y luego se devuelve el lienzo a su tamaño.
 */
export async function captureVertical(
  renderer: THREE.WebGLRenderer, composer: EffectComposer, camera: THREE.PerspectiveCamera, info: CaptureInfo,
): Promise<HTMLCanvasElement> {
  await crestReady;
  const size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio();
  const { aspect, fov } = camera;

  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  composer.setSize(W, H, false);
  camera.aspect = W / H;
  // En vertical el campo de visión horizontal se queda corto: se abre para que entre el campo
  camera.fov = Math.min(90, fov * 1.45);
  camera.updateProjectionMatrix();
  composer.render(0);

  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const g = out.getContext('2d')!;
  g.drawImage(renderer.domElement, 0, 0, W, H);

  renderer.setPixelRatio(pr);
  renderer.setSize(size.x, size.y, false);
  composer.setSize(size.x, size.y, false);
  camera.aspect = aspect; camera.fov = fov;
  camera.updateProjectionMatrix();

  decorate(g, info);
  return out;
}

function decorate(g: CanvasRenderingContext2D, info: CaptureInfo) {
  // Misma letra que la interfaz: estrecha y en mayúsculas, como la del Betis
  const font = (w: number, px: number) => `${w} ${Math.round(px * 1.12)}px Bahnschrift, "Roboto Condensed", "Arial Narrow", sans-serif`;
  g.fontStretch = 'condensed';
  // Degradados arriba y abajo para que el texto se lea sobre cualquier fondo
  let grd = g.createLinearGradient(0, 0, 0, 300);
  grd.addColorStop(0, 'rgba(0,0,0,.65)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, W, 300);
  grd = g.createLinearGradient(0, H - 640, 0, H);
  grd.addColorStop(0, 'rgba(0,30,16,0)'); grd.addColorStop(0.45, 'rgba(0,30,16,.82)'); grd.addColorStop(1, 'rgba(0,30,16,.95)');
  g.fillStyle = grd; g.fillRect(0, H - 640, W, 640);

  // Cabecera: escudo y nombre del estadio
  if (crest) {
    const h = 132, w = (crest.width / crest.height) * h;
    g.drawImage(crest, 64, 64, w, h);
  }
  g.fillStyle = '#fff';
  g.font = font(800, 44);
  g.fillText('NUEVO BENITO VILLAMARÍN', 230, 122);
  g.font = font(500, 32);
  g.globalAlpha = 0.8;
  g.fillText('REAL BETIS BALOMPIÉ', 230, 168);
  g.globalAlpha = 1;

  // Pie: ubicación
  g.fillStyle = '#7fe0a8';
  g.font = font(700, 34);
  g.fillText('MI SITIO', 72, H - 330);
  g.fillStyle = '#fff';
  g.font = font(600, 46);
  g.fillText(info.zone.toUpperCase(), 72, H - 266);

  const cols: [string, string][] = [['SECTOR', info.sector], ['FILA', String(info.row)], ['ASIENTO', String(info.seat)]];
  cols.forEach(([k, v], c) => {
    const x = 72 + c * 300;
    g.globalAlpha = 0.65; g.font = font(600, 28); g.fillText(k, x, H - 182);
    g.globalAlpha = 1; g.font = font(800, 92); g.fillText(v, x, H - 90);
  });
  // franjas verdiblancas
  for (let k = 0; k < 9; k++) {
    g.fillStyle = k % 2 ? '#ffffff' : '#00954c';
    g.fillRect((k * W) / 9, H - 22, W / 9 + 1, 22);
  }
}

/**
 * La misma foto vertical calculada con trazado de rayos (ver scene/photoHD.ts): tarda unos segundos
 * y la luz rebota de verdad.
 */
export async function captureVerticalHD(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, info: CaptureInfo, light: PhotoLight,
  onProgress: (fraction: number, stage: 'preparando' | 'compilando' | 'revelando') => void,
): Promise<HTMLCanvasElement> {
  await crestReady;
  const cam = camera.clone();
  cam.fov = Math.min(90, camera.fov * 1.45);
  const img = await renderPhotoHD(renderer, scene, cam, light, { width: W, height: H, scale: 0.75, samples: 300, budgetMs: 35_000, onProgress });
  decorate(img.getContext('2d')!, info);
  return img;
}
