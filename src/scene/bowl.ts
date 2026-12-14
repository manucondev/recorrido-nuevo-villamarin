import { rowOcclusion } from '../geometry/occlusion';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STADIUM as S } from '../stadium.config';
import { FIELD, LOOP } from '../geometry/field';
import { aisleSpacing } from '../seats/generate';
import { openings, quadInOpening } from '../geometry/openings';
import { buildBarriers, buildOpenings } from './openings3d';
import { sweep, sweepFlat } from '../geometry/sweep';
import { bowlSection, type PartKind } from '../geometry/section';
import { premiumBlend } from '../geometry/premium';
import { loopPoint } from '../geometry/loop';
import { ANNEX_MATRIX, buildAnnex } from './annex';
import { buildRoof } from './roof';

export { FIELD, LOOP };

const BETIS_GREEN = new THREE.Color(0x00954c);

// ---------- Texturas de canvas (en metros vía UV) ----------
function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat: [number, number]) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}

/** Ventanas de palcos: una planta cada 4 m, montantes cada 2 m, luz cálida con algunas apagadas */
/**
 * Chapa de aluminio de las bandas de fachada: paneles de 1,5 m con junta oscura, cada uno con un tono
 * algo distinto (así se fabrican y así se ven en las fotos) y un poco de suciedad abajo. 6 × 3 m por tesela.
 */
function panelTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pw = 512 / 4, ph = 256 / 2;
  for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) {
    const v = 232 + Math.floor(rnd() * 18);
    g.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    g.fillRect(x * pw, y * ph, pw, ph);
    // velo suave de abajo arriba (polvo y agua que escurre)
    const grd = g.createLinearGradient(0, y * ph, 0, (y + 1) * ph);
    grd.addColorStop(0, 'rgba(120,115,105,0)'); grd.addColorStop(1, 'rgba(120,115,105,0.10)');
    g.fillStyle = grd; g.fillRect(x * pw, y * ph, pw, ph);
  }
  // grano fino
  const img = g.getImageData(0, 0, 512, 256);
  for (let i = 0; i < img.data.length; i += 4) { const n = (rnd() - 0.5) * 8; img.data[i]! += n; img.data[i + 1]! += n; img.data[i + 2]! += n; }
  g.putImageData(img, 0, 0);
  g.fillStyle = 'rgba(60,62,66,0.85)';
  for (let x = 0; x <= 4; x++) g.fillRect(x * pw - 1.5, 0, 3, 256);
  for (let y = 0; y <= 2; y++) g.fillRect(0, y * ph - 1.5, 512, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 6, 1 / 3);
  t.anisotropy = 8;
  return t;
}

function windowsTexture(lit: string, off: string, frame: string, floorH = 4, bay = 2, cols = 16, rows = 4) {
  const W = 512, H = 256, cw = W / cols, rh = H / rows;
  const tex = canvasTexture(W, H, g => {
    g.fillStyle = frame; g.fillRect(0, 0, W, H);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      g.fillStyle = Math.random() < 0.8 ? lit : off;
      g.fillRect(c * cw + 2, r * rh + rh * 0.18, cw - 4, rh * 0.72);
    }
  }, [1 / (bay * cols), 1 / (floorH * rows)]);
  return tex;
}

/** Vidrio de fachada: tono uniforme con montantes cada 1,5 m y el canto de cada forjado (12 × 5,2 m) */
function facadeLightTexture() {
  return canvasTexture(512, 256, g => {
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#fffaf0'); grd.addColorStop(0.5, '#efe7d8'); grd.addColorStop(1, '#fffaf0');
    g.fillStyle = grd; g.fillRect(0, 0, 512, 256);
    g.fillStyle = 'rgba(70,64,58,0.3)';
    for (let x = 0; x < 512; x += 64) g.fillRect(x, 0, 3, 256);
    g.fillStyle = 'rgba(70,64,58,0.22)';
    g.fillRect(0, 0, 512, 8); g.fillRect(0, 128, 512, 5);
  }, [1 / 12, 1 / 5.2]);
}

/** Banda LED de los frentes de anfiteatro: verde Betis con rótulos blancos */
function ledTexture() {
  return canvasTexture(2048, 64, g => {
    g.fillStyle = '#00954c'; g.fillRect(0, 0, 2048, 64);
    g.fillStyle = '#ffffff';
    g.font = '900 40px "Arial Black", Arial, sans-serif';
    g.textBaseline = 'middle';
    const words = ['REAL BETIS BALOMPIÉ', '★', 'MUCHO BETIS', '★'];
    let x = 20;
    for (const w of words) { g.fillText(w, x, 34); x += g.measureText(w).width + 60; }
  }, [1 / 60, 1 / S.tierSlabDepth.value]);
}

// ---------- Materiales ----------
function seatsMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  m.defines = { USE_UV: '' };
  // Escaleras radiales cada 14 m (medidas en la primera fila de cada anfiteatro, así cuadran fila a fila)
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      // u viene reescalado para que cada sector mida 14 unidades; la escalera, centrada en el corte
      float a = mod(vUv.x, 14.0);
      if (min(a, 14.0 - a) < 0.5) diffuseColor.rgb = vec3(0.16, 0.17, 0.18);`);
  };
  return m;
}

/** Materiales de hormigón del cuenco (gradas, muros, suelos), para texturizarlos */
export const CONCRETE_MATS: THREE.MeshStandardMaterial[] = [];

export function buildBowl(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cuenco';

  const concrete = new THREE.MeshStandardMaterial({ color: 0x8a8d91, roughness: 0.9 });
  // Panza de los vuelos: con downlights, así que brilla un poco en vez de quedar negra
  const soffit = new THREE.MeshStandardMaterial({ color: 0x3a3e44, roughness: 0.95, emissive: 0xfff0dc, emissiveIntensity: 0.06 });
  const floor = new THREE.MeshStandardMaterial({ color: 0x6d7176, roughness: 0.9 });
  const roof = new THREE.MeshStandardMaterial({ color: 0xf2f3f4, roughness: 0.55, side: THREE.DoubleSide });
  const roofEdge = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.6, side: THREE.DoubleSide });
  const fin = new THREE.MeshStandardMaterial({ color: 0xffffff, map: panelTexture(), roughness: 0.42, metalness: 0.15, emissive: 0xdfe6ee, emissiveIntensity: 0.05 });
  const floodlight = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 14 });
  const fascia = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: ledTexture(), emissiveIntensity: 4 });
  const glassTex = windowsTexture('#ffd9a0', '#3a3026', '#15171a');
  const glass = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.12, metalness: 0.5, emissive: 0xffffff, emissiveMap: glassTex, emissiveIntensity: 1.6 });
  glass.name = 'vidrio-palcos'; // setMood: de día refleja el cielo; de noche se ve el palco encendido
  // Detrás de las bandas: vidrio claro con montantes finos, sin ventanas sueltas. De día se ve gris muy
  // claro; de noche brilla parejo y cálido entre banda y banda, como en el render nocturno.
  const facadeTex = facadeLightTexture();
  const facadeGlass = new THREE.MeshStandardMaterial({ color: 0xc4cad0, map: facadeTex, roughness: 0.3, metalness: 0.1, emissive: 0xfff2dc, emissiveMap: facadeTex, emissiveIntensity: 0.9 });
  const seats = seatsMaterial();
  // hormigón visto: textures.ts les pone textura cuando carga
  CONCRETE_MATS.push(concrete, floor, seats);

  // El entorno de luz representa el interior del cuenco: fuera (cubierta, fachada) apenas debe notarse
  for (const m of [roof, roofEdge, fin, facadeGlass]) m.envMapIntensity = 0.12;
  fin.name = 'bandas-fachada'; // setMood las ilumina de noche (en el render nocturno la fachada brilla)
  facadeGlass.name = 'vidrio-fachada'; // setMood baja su brillo de día
  facadeGlass.envMapIntensity = 0.6; // de día refleja el cielo
  const mats: Record<Exclude<PartKind, 'steps'>, THREE.Material> = { concrete, soffit, floor, roof, roofEdge, fin, floodlight, fascia, glass, facadeGlass };
  const byKind = new Map<PartKind, THREE.BufferGeometry[]>();

  // Con asientos de verdad encima, los peldaños son de hormigón
  const tread = new THREE.Color(0x7b7f84);
  const riser = new THREE.Color(0x5d6166);
  // Sección en cada muestra del contorno: igual en todo el estadio salvo en la zona premium de Preferencia
  const sections = LOOP.map(sm => bowlSection(S, premiumBlend(loopPoint(sm, 0)[0], sm.n[1])));
  const base = sections[0]!;
  // segmentos de cada hueco de fila: huella, tabica o vidrio, techo de palco, banda
  const stepColor = (tier: number, j: number) => {
    const slot = Math.max(0, (j - 1) >> 2), seg = j === 0 ? 0 : (j - 1) & 3;
    return (seg === 0 || seg === 2 ? tread : riser).clone().multiplyScalar(rowOcclusion(tier, slot));
  };
  // Huecos (vomitorios, salidas, túnel): esos tramos de peldaños no se generan, y en las salidas a pie
  // de campo tampoco el muro del frente
  const holes = openings();
  const N = LOOP.length;
  const holeAt = (tier: number, i: number, slot: number) => holes.some(o => o.tier === tier && slot >= o.r0 && slot < o.r1 && quadInOpening(o, i, N));
  for (const [pi, part] of base.entries()) {
    const profileAt = (i: number) => sections[i]![pi]!.profile;
    const frontWall = part.kind === 'concrete' && part.tier === 0 && part.profile.length === 2 && part.profile[0]![1] === 0;
    const g = part.kind === 'steps'
      // los peldaños bajo el vuelo de encima, más oscuros (ver geometry/occlusion)
      ? sweepFlat(LOOP, profileAt, j => stepColor(part.tier!, j), part.profile[0]![0], (i, j) => holeAt(part.tier!, i, j >> 2))
      : sweep(LOOP, profileAt, undefined, frontWall ? i => holeAt(0, i, 0) : undefined);
    if (part.kind === 'steps') {
      const uv = g.getAttribute('uv'), k = 14 / aisleSpacing(part.tier!);
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * k);
    }
    if (part.kind !== 'steps') g.deleteAttribute('normal'), g.computeVertexNormals();
    const list = byKind.get(part.kind) ?? [];
    list.push(part.kind === 'steps' ? g : g.toNonIndexed());
    byKind.set(part.kind, list);
  }

  for (const [kind, geos] of byKind) {
    // Unimos por material: una llamada de dibujo por tipo de pieza
    const prepared = geos.map(g => (g.index ? g.toNonIndexed() : g));
    if (kind !== 'steps') prepared.forEach(g => g.deleteAttribute('color'));
    const merged = mergeGeometries(prepared);
    if (!merged) continue;
    if (kind !== 'steps') merged.computeVertexNormals();
    const mesh = new THREE.Mesh(merged, kind === 'steps' ? seats : mats[kind]);
    mesh.name = kind;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const steelRail = new THREE.MeshStandardMaterial({ color: 0xb9bfc5, roughness: 0.35, metalness: 0.8 });
  const railGlass = new THREE.MeshStandardMaterial({ color: 0xbfd6de, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
  group.add(buildOpenings({ concrete, glass: railGlass, steel: steelRail }));
  group.add(buildBarriers({ concrete, glass: railGlass, steel: steelRail }));
  group.add(buildRoof());
  const annex = buildAnnex({ fin, glass: facadeGlass, slab: new THREE.MeshStandardMaterial({ color: 0xcfc9bd, roughness: 0.85, envMapIntensity: 0.12 }) });
  // en la explanada del Fondo (−z), hasta Doctor Fleming: ver annex.ts
  annex.matrixAutoUpdate = false;
  annex.matrix.copy(ANNEX_MATRIX);
  group.add(annex);
  return group;
}
