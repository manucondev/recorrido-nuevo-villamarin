// Estampados de la camiseta Betis 26/27: escudo, marcas, nombre y dorsal.
// Se dibujan en canvas en coordenadas de metros sobre el pecho/espalda y el shader los pega encima de las rayas.
import * as THREE from 'three';

const GREEN = '#00954c';

// Rectángulos (en metros, relativos al hueso del hombro shY) que cubre cada canvas
export const FRONT_RECT = { x0: -0.26, x1: 0.26, y0: -0.40, y1: 0.06 };
export const BACK_RECT = { x0: -0.26, x1: 0.26, y0: -0.40, y1: 0.10 };
export const SLEEVE_RECT = { l0: 0.03, l1: 0.13, z0: -0.05, z1: 0.05 };
const PX = 2000; // px por metro

const loadImg = src => new Promise(res => {
  const i = new Image();
  i.onload = () => res(i);
  i.onerror = () => res(null);
  i.src = src;
});

export async function loadLogos(base = './') {
  const [hummel, gree, trainline, laliga, crest] = await Promise.all(
    ['hummel_logo.svg', 'gree.svg', 'trainline.svg', 'laliga.svg', 'crest.png'].map(f => loadImg(base + 'logos/' + f)));
  return { hummel, gree, trainline, laliga, crest };
}

function canvasFor(rect, w = rect.x1 - rect.x0, h = rect.y1 - rect.y0) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * PX); c.height = Math.round(h * PX);
  return c;
}
// (x, y) en metros del rectángulo -> píxeles. x = izquierda del jugador positiva.
// Vista de frente: la izquierda del espectador es -x, así que no hace falta espejo.
const toPx = (rect, x, y, mirrorX) => [
  ((mirrorX ? -x : x) - rect.x0) * PX,
  (rect.y1 - y) * PX,
];

function tinted(img, color) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || 512; c.height = img.naturalHeight || 512;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  return c;
}

// Dibuja una imagen centrada en (x, y) con altura h (m), o anchura w si se da
function place(g, rect, img, x, y, { h, w, mirrorX }) {
  if (!img) return;
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const W = (w ?? h * iw / ih) * PX, Hh = (h ?? w * ih / iw) * PX;
  const [cx, cy] = toPx(rect, x, y, mirrorX);
  g.drawImage(img, cx - W / 2, cy - Hh / 2, W, Hh);
}

function tex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Escudo de reserva si no hay ./logos/crest.png: escudo verdiblanco con corona
function drawCrestFallback(g, rect, x, y, h, mirrorX) {
  const [cx, cy] = toPx(rect, x, y, mirrorX);
  const s = h * PX;
  g.save(); g.translate(cx, cy);
  g.fillStyle = '#d4a017';
  g.beginPath(); g.moveTo(-0.28 * s, -0.36 * s); g.lineTo(-0.2 * s, -0.5 * s); g.lineTo(-0.1 * s, -0.4 * s); g.lineTo(0, -0.52 * s);
  g.lineTo(0.1 * s, -0.4 * s); g.lineTo(0.2 * s, -0.5 * s); g.lineTo(0.28 * s, -0.36 * s); g.closePath(); g.fill();
  g.beginPath();
  g.moveTo(-0.32 * s, -0.33 * s); g.lineTo(0.32 * s, -0.33 * s); g.lineTo(0.32 * s, 0.1 * s);
  g.quadraticCurveTo(0.3 * s, 0.4 * s, 0, 0.5 * s); g.quadraticCurveTo(-0.3 * s, 0.4 * s, -0.32 * s, 0.1 * s); g.closePath();
  g.save(); g.clip();
  for (let i = 0; i < 7; i++) { g.fillStyle = i % 2 ? '#ffffff' : GREEN; g.fillRect(-0.32 * s + i * (0.64 * s / 7), -0.33 * s, 0.64 * s / 7 + 1, 0.9 * s); }
  g.restore();
  g.lineWidth = 0.035 * s; g.strokeStyle = '#d4a017'; g.stroke();
  g.restore();
}

export function frontTexture(logos) {
  const r = FRONT_RECT, c = canvasFor(r), g = c.getContext('2d');
  // hummel (pecho derecho del jugador), escudo (pecho izquierdo), GREE (centro)
  place(g, r, logos.hummel && tinted(logos.hummel, '#111'), -0.085, -0.085, { h: 0.055, mirrorX: false });
  if (logos.crest) place(g, r, logos.crest, 0.085, -0.085, { h: 0.085, mirrorX: false });
  else drawCrestFallback(g, r, 0.085, -0.085, 0.085, false);
  if (logos.gree) {
    // GREE: negro con contorno blanco
    const black = tinted(logos.gree, '#111'), white = tinted(logos.gree, '#fff');
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-0.7, -0.7], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7]])
      place(g, r, white, dx * 0.003, -0.2 + dy * 0.003, { w: 0.25, mirrorX: false });
    place(g, r, black, 0, -0.2, { w: 0.25, mirrorX: false });
  }
  return tex(c);
}

export function backTexture(logos, name, number) {
  const r = BACK_RECT, c = canvasFor(r), g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // "prima" bajo el cuello
  g.fillStyle = '#4a4f55';
  g.font = `600 ${0.03 * PX}px "Trebuchet MS", "Segoe UI", sans-serif`;
  g.fillText('prima', ...toPx(r, 0, 0.022, false));
  // Nombre en arco suave
  if (name) {
    g.fillStyle = GREEN;
    g.font = `900 ${0.042 * PX}px "Arial Black", Impact, sans-serif`;
    const text = name.toUpperCase(), [cx, cy] = toPx(r, 0, -0.035, false);
    const R = 0.5 * PX, total = g.measureText(text).width * 1.04;
    let a = -total / 2 / R;
    for (const ch of text) {
      const w = g.measureText(ch).width * 1.04;
      g.save(); g.translate(cx, cy + R); g.rotate(a + w / 2 / R); g.fillText(ch, 0, -R); g.restore();
      a += w / R;
    }
  }
  // Dorsal
  if (number != null) {
    g.fillStyle = GREEN;
    g.font = `900 ${0.235 * PX}px "Arial Black", Impact, sans-serif`;
    g.fillText(String(number), ...toPx(r, 0, -0.165, false));
  }
  return tex(c);
}

// trainline en la parte baja de la espalda (rectángulo propio, relativo a la cadera)
export const TRAIN_RECT = { x0: -0.2, x1: 0.2, y0: 0.09, y1: 0.19 }; // y relativo a hipsY
export function trainlineTexture(logos) {
  const r = TRAIN_RECT, c = canvasFor(r), g = c.getContext('2d');
  place(g, r, logos.trainline && tinted(logos.trainline, '#111'), 0, 0.14, { w: 0.27, mirrorX: false });
  return tex(c);
}

export function sleeveTexture(logos) {
  const r = { x0: SLEEVE_RECT.l0, x1: SLEEVE_RECT.l1, y0: SLEEVE_RECT.z0, y1: SLEEVE_RECT.z1 };
  const c = canvasFor(r), g = c.getContext('2d');
  if (logos.laliga) {
    // parche blanco redondeado con el logo de LaLiga
    const [cx, cy] = toPx(r, 0.08, 0, false);
    g.fillStyle = '#fff';
    g.beginPath(); g.roundRect(cx - 0.034 * PX, cy - 0.03 * PX, 0.068 * PX, 0.06 * PX, 0.008 * PX); g.fill();
    place(g, r, logos.laliga, 0.08, 0, { w: 0.06, mirrorX: false });
  }
  return tex(c);
}
