import * as THREE from 'three';
import { STADIUM as S } from '../stadium.config';
import { LOOP } from '../geometry/field';
import { loopPoint } from '../geometry/loop';

/**
 * Videomarcadores colgados del borde interior de la cubierta, en dos esquinas opuestas (como en los
 * renders del club de 12-2026), y vallas LED alrededor del césped.
 */
const SCREEN_W = 22, SCREEN_H = 9;

function screenTexture(crest: HTMLImageElement | null) {
  const c = document.createElement('canvas');
  c.width = 1408; c.height = 576;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, c.width, c.height);
  grd.addColorStop(0, '#006b35'); grd.addColorStop(1, '#00a654');
  g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
  // ondas verdiblancas de fondo
  g.globalAlpha = 0.18; g.strokeStyle = '#c9ffd9'; g.lineWidth = 6;
  for (let k = 0; k < 14; k++) {
    g.beginPath();
    g.arc(c.width * 0.82, c.height * 0.55, 60 + k * 34, Math.PI * 0.6, Math.PI * 1.9);
    g.stroke();
  }
  g.globalAlpha = 1;
  if (crest) {
    const h = 360, w = (crest.width / crest.height) * h;
    g.drawImage(crest, 90, (c.height - h) / 2, w, h);
  }
  g.fillStyle = '#ffffff';
  g.font = '900 116px "Arial Black", Arial, sans-serif';
  g.fillText('MUCHO', 440, 260);
  g.fillText('BETIS', 440, 390);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function boardTexture() {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#00954c'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffffff';
  g.font = '900 40px "Arial Black", Arial, sans-serif';
  g.textBaseline = 'middle';
  let x = 30;
  for (const w of ['REAL BETIS BALOMPIÉ', 'MUCHO BETIS', 'NUEVO VILLAMARÍN', 'MANQUE PIERDA']) { g.fillText(w, x, 34); x += g.measureText(w).width + 90; }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function buildScreens(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'pantallas';

  // --- videomarcadores ---
  const face = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.4 });
  const crest = new Image();
  crest.onload = () => { face.emissiveMap = screenTexture(crest); face.needsUpdate = true; };
  crest.src = '/crest.png';
  face.emissiveMap = screenTexture(null);
  const housing = new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.6, metalness: 0.4 });
  const top = S.roof.height.value - 2.7 - 0.6;

  // esquinas de Gol Sur–Fondo y Gol Norte–Preferencia: la muestra a mitad de cada arco
  const corners = [Math.PI * 1.25, Math.PI * 0.25];
  for (const ang of corners) {
    let best = LOOP[0]!, bd = Infinity;
    for (const sm of LOOP) {
      const a = Math.atan2(sm.n[1], sm.n[0]);
      const diff = Math.abs(Math.atan2(Math.sin(a - ang), Math.cos(a - ang)));
      if (diff < bd) { bd = diff; best = sm; }
    }
    const [x, z] = loopPoint(best, S.roof.innerEdgeSetback.value + 4);
    const box = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(SCREEN_W + 0.6, SCREEN_H + 0.6, 1.2), housing);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), face);
    screen.position.z = 0.61;
    // tirantes hasta la cubierta
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6), housing);
    for (const sx of [-SCREEN_W / 3, SCREEN_W / 3]) {
      const r = rod.clone(); r.position.set(sx, SCREEN_H / 2 + 1.5, 0); box.add(r);
    }
    box.add(body, screen);
    box.position.set(x, top - SCREEN_H / 2 - 1.8, z);
    box.lookAt(0, box.position.y - 6, 0); // mirando al centro del campo, algo inclinado hacia abajo
    group.add(box);
  }

  // --- vallas LED alrededor del césped ---
  const boardMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: boardTexture(), emissiveIntensity: 1.2 });
  const backMat = new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.7 });
  const pl = S.pitch.length / 2, pw = S.pitch.width / 2, H = 0.9;
  const board = (len: number, x: number, z: number, rotY: number) => {
    const tex = (boardMat.emissiveMap as THREE.Texture).clone();
    tex.repeat.set(len / 60, 1); tex.needsUpdate = true;
    const m = boardMat.clone(); m.emissiveMap = tex;
    const g = new THREE.Group();
    const front = new THREE.Mesh(new THREE.PlaneGeometry(len, H), m);
    const back = new THREE.Mesh(new THREE.BoxGeometry(len, H, 0.25), backMat);
    back.position.z = -0.13;
    g.add(back, front);
    g.position.set(x, H / 2 + 0.05, z);
    g.rotation.y = rotY;
    group.add(g);
  };
  const side = pw + 3.5, end = pl + 4.5;
  // Preferencia (mira a -z): partida en el centro, donde sale el túnel de vestuarios
  const half = pl - 3 - 4;
  board(half, -(4 + half / 2), side, Math.PI);
  board(half, 4 + half / 2, side, Math.PI);
  board(2 * pl - 6, 0, -side, 0); // Fondo
  for (const sgn of [1, -1]) {
    // detrás de cada portería, dejando hueco en el centro
    board(24, sgn * end, -22, sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
    board(24, sgn * end, 22, sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
  }
  return group;
}
