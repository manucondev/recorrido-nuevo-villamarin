// Jugada de 12 s con movimiento real (SkillCorner Open Data, MIT) en el césped del nuevo Villamarín.
// El tratamiento de los datos y los jugadores vienen de la prueba de `spike-pose/`; aquí solo se monta
// dentro del visor: sin campo ni gradas propias, con sombra de contacto barata (el mapa de sombras del sol
// se calcula una vez y no sigue a los jugadores).
import * as THREE from 'three';
import { Avatar, loadBase } from './avatar.js';
import { loadLogos, frontTexture, backTexture, trainlineTexture, sleeveTexture } from './decals.js';

const BETIS_GREEN = 0x00954c;
const KITS = {
  home: { design: 'betis', stripeA: BETIS_GREEN, stripeB: 0xffffff, sleeves: BETIS_GREEN, cuff: 0xffffff, collar: 0xffffff, shorts: 0xffffff, socks: BETIS_GREEN },
  away: { stripeA: 0x1d2b53, stripeB: null, sleeves: 0x1d2b53, shorts: 0x1d2b53, socks: 0x1d2b53 },
  homeGK: { stripeA: 0xe7d21c, stripeB: null, sleeves: 0xe7d21c, shorts: 0x222222, socks: 0xe7d21c },
  awayGK: { stripeA: 0xff5fa2, stripeB: null, sleeves: 0xff5fa2, shorts: 0x222222, socks: 0xff5fa2 },
};
const SKINS = [0xe0b08f, 0xc8956f, 0xa8714d, 0x7a4a2e, 0xedc3a3];
const HAIRS = [0x15110e, 0x15110e, 0x2a1d14, 0x3b2716, 0x5a3a1e, 0x8a6a3a, 0xb8955a, 0x6b2e14, null];
const BOOTS = [0x15171a, 0x15171a, 0xf4f4f4, 0xe8432b, 0x2a6cf0, 0xf2c614];
const pick = (arr, id, salt) => arr[Math.abs(Math.imul(id ^ salt, 2654435761)) % arr.length];
const STAR_ID = 965698;
// Las articulaciones del pie de SkillCorner quedan algo por encima de la suela del modelo: sin este ajuste
// los jugadores parecen flotar. Se bajan 15 cm (Manu lo vio a 10-20 cm del suelo).
const SINK = 0.15;
const STAR = { skin: 0xb07a52, hair: 0x120d0a };
// Plantilla del Betis (web oficial, 13-12-2026) asignada por puesto a los jugadores de los datos
const SQUAD = {
  50999: [1, 'VALLES'], 51043: [2, 'BELLERÍN'], 965697: [3, 'LLORENTE'], 69111: [4, 'NATAN'], 51050: [5, 'BARTRA'],
  287934: [6, 'BERNAL'], 797298: [7, 'ANTONY'], 795537: [9, 'CUCHO'], 965698: [10, 'EZ ABDE'], 51722: [12, 'ORTIZ'],
  560986: [17, 'RIQUELME'], 795541: [20, 'LO CELSO'], 51002: [21, 'ROCA'], 560882: [22, 'ISCO'], 560983: [23, 'FIRPO'],
  333110: [24, 'AITOR RUIBAL'],
};

// ---------- Tratamiento de los datos (igual que en la prueba) ----------
function prepare(data) {
  const J = Object.fromEntries(data.joints.map((n, i) => [n, i]));
  const N = data.frames.length;
  const players = {};
  data.frames.forEach((f, fi) => {
    for (const p of f.players) {
      const pl = (players[p.id] ??= { id: p.id, meta: data.players[p.id], raw: new Array(N).fill(null), xy: new Array(N).fill(null) });
      pl.xy[fi] = [p.x, p.y];
      if (p.j) {
        const a = new Float32Array(p.j.length);
        for (let k = 0; k < p.j.length; k++) a[k] = p.j[k] ?? NaN;
        pl.raw[fi] = a;
      }
    }
  });
  const fillJointNaN = seq => {
    for (let i = 0; i < N; i++) {
      const a = seq[i]; if (!a) continue;
      for (let k = 0; k < a.length; k++) if (Number.isNaN(a[k])) {
        for (let d = 1; d < N; d++) {
          const b = seq[i - d] ?? seq[i + d];
          if (b && !Number.isNaN(b[k])) { a[k] = b[k]; break; }
          if (i - d < 0 && i + d >= N) break;
        }
      }
    }
  };
  const fillGaps = (seq, maxGap = 8) => {
    const out = seq.slice();
    let last = -1;
    for (let i = 0; i < N; i++) {
      if (!seq[i]) continue;
      if (last >= 0 && i - last > 1 && i - last <= maxGap) {
        for (let g = last + 1; g < i; g++) {
          const t = (g - last) / (i - last), a = seq[last], b = seq[i], c = new Float32Array(a.length);
          for (let k = 0; k < a.length; k++) c[k] = a[k] + (b[k] - a[k]) * t;
          out[g] = c;
        }
      }
      last = i;
    }
    return out;
  };
  const smooth = (seq, w = [1, 3, 5, 3, 1]) => {
    const h = (w.length - 1) / 2;
    return seq.map((a, i) => {
      if (!a) return null;
      const c = new Float32Array(a.length); let ws = 0;
      for (let d = -h; d <= h; d++) {
        const b = seq[i + d]; if (!b) continue;
        const wt = w[d + h]; ws += wt;
        for (let k = 0; k < a.length; k++) c[k] += b[k] * wt;
      }
      for (let k = 0; k < a.length; k++) c[k] /= ws;
      return c;
    });
  };
  const FOOT = ['lAnkle', 'rAnkle', 'lHeel', 'rHeel', 'lBigToe', 'rBigToe', 'lSmallToe', 'rSmallToe'].map(n => J[n]);
  const groundOffsets = seq => {
    const footMin = seq.map(a => a ? Math.min(...FOOT.map(j => a[j * 3 + 2])) : null);
    const win = 12, minW = footMin.map((_, i) => {
      let m = Infinity;
      for (let d = -win; d <= win; d++) { const v = footMin[i + d]; if (v != null && v < m) m = v; }
      return m === Infinity ? 0 : m - 0.03;
    });
    return minW.map((_, i) => {
      let s = 0, n = 0;
      for (let d = -6; d <= 6; d++) if (minW[i + d] != null) { s += minW[i + d]; n++; }
      return s / n;
    });
  };
  for (const pl of Object.values(players)) {
    fillJointNaN(pl.raw);
    pl.filled = fillGaps(pl.raw);
    pl.smooth = smooth(pl.filled);
    pl.gOff = groundOffsets(pl.smooth);
  }
  return { J, N, players };
}

const medianLeg = (seq, J) => {
  const v = [];
  for (const a of seq) if (a) for (const s of ['l', 'r']) {
    const p = n => new THREE.Vector3(a[J[n] * 3], a[J[n] * 3 + 1], a[J[n] * 3 + 2]);
    v.push(p(s + 'Hip').distanceTo(p(s + 'Knee')) + p(s + 'Knee').distanceTo(p(s + 'Ankle')));
  }
  v.sort((x, y) => x - y);
  return v.length ? v[v.length >> 1] : 0.9;
};

// Sombra de contacto: mancha oscura bajo cada jugador y el balón
function blobTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * Carga la jugada. `base` es la carpeta pública (con pose.json, logos/ y models/).
 * `onProgress(texto)` informa de cada fase.
 */
export async function loadMatch(base, onProgress = () => {}) {
  onProgress('Cargando la jugada');
  const data = await (await fetch(base + 'pose.json')).json();
  const { J, N, players } = prepare(data);
  onProgress('Cargando a los jugadores');
  const [baseModel, logos] = await Promise.all([loadBase(base + 'models/jugador.glb'), loadLogos(base)]);
  onProgress('Vistiendo a los jugadores');
  const shared = { front: frontTexture(logos), train: trainlineTexture(logos), sleeve: sleeveTexture(logos) };
  const surname = n => (n ?? '').split(' ').slice(-1)[0];

  const group = new THREE.Group();
  group.name = 'jugada';
  const blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

  const legs = Object.fromEntries(Object.values(players).map(pl => [pl.id, pl.filled.some(Boolean) ? medianLeg(pl.filled, J) : null]));
  const legVals = Object.values(legs).filter(Boolean).sort((a, b) => a - b);
  const legMed = legVals[legVals.length >> 1];
  const bodies = [];
  for (const pl of Object.values(players)) {
    if (!pl.smooth.some(Boolean)) continue; // sin postura en toda la jugada: no se dibuja
    const m = pl.meta, kitKey = m.team + (m.gk ? 'GK' : '');
    const star = pl.id === STAR_ID;
    const squad = m.team === 'home' ? SQUAD[pl.id] : null;
    const number = squad ? squad[0] : m.number;
    const betis = KITS[kitKey].design === 'betis';
    const av = new Avatar(baseModel, {
      ...KITS[kitKey],
      skin: star ? STAR.skin : pick(SKINS, pl.id, 0x51),
      hair: star ? STAR.hair : pick(HAIRS, pl.id, 0x7a),
      boots: pick(BOOTS, pl.id, 0x3c), number,
      decals: betis ? { ...shared, back: backTexture(logos, squad ? squad[1] : surname(m.name), number) } : null,
    });
    const target = THREE.MathUtils.clamp(1.81 * (legs[pl.id] ?? legMed) / legMed, 1.66, 1.96);
    av.setScale(target / av.height);
    const blob = new THREE.Mesh(blobGeo, blobMat);
    blob.scale.setScalar(1.3);
    blob.renderOrder = 1;
    group.add(av.holder, blob);
    bodies.push({ pl, av, blob, P: data.joints.map(() => new THREE.Vector3()) });
  }

  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 }));
  const ballBlob = new THREE.Mesh(blobGeo, blobMat);
  ballBlob.scale.setScalar(0.4);
  group.add(ball, ballBlob);

  // SkillCorner (x largo, y ancho, z arriba) → escena (x, z, -y); mismo centro y mismas medidas de campo
  const toV = (x, y, z, out) => out.set(x, z, -y);
  const lerpPose = (seq, f) => {
    const i = Math.floor(f), j = Math.min(i + 1, N - 1), u = f - i;
    const a = seq[i], b = seq[j];
    if (a && b) return { a, b, u };
    if (a) return { a, b: a, u: 0 };
    return null;
  };

  /** Coloca a todos en el fotograma f (fraccionario) */
  function setFrame(f) {
    f = THREE.MathUtils.clamp(f, 0, N - 1);
    const i = Math.floor(f);
    for (const B of bodies) {
      const lp = lerpPose(B.pl.smooth, f);
      B.av.holder.visible = B.blob.visible = !!lp;
      if (!lp) continue;
      const g = B.pl.gOff, gOff = g[i] + (g[Math.min(i + 1, N - 1)] - g[i]) * (f - i);
      const { a, b, u } = lp;
      for (let k = 0; k < B.P.length; k++) {
        toV(a[k * 3] + (b[k * 3] - a[k * 3]) * u, a[k * 3 + 1] + (b[k * 3 + 1] - a[k * 3 + 1]) * u,
          a[k * 3 + 2] + (b[k * 3 + 2] - a[k * 3 + 2]) * u - gOff - SINK, B.P[k]);
      }
      B.av.pose(B.P, J);
      const hip = B.P[J.midHip];
      B.blob.position.set(hip.x, 0.02, hip.z);
    }
    const b0 = data.frames[i].ball, b1 = data.frames[Math.min(i + 1, N - 1)].ball;
    ball.visible = ballBlob.visible = !!b0;
    if (b0) {
      const u = b1 ? f - i : 0, bb = b1 ?? b0;
      toV(b0[0] + (bb[0] - b0[0]) * u, b0[1] + (bb[1] - b0[1]) * u, Math.max(0.11, b0[2] + (bb[2] - b0[2]) * u), ball.position);
      ballBlob.position.set(ball.position.x, 0.02, ball.position.z);
      ballBlob.scale.setScalar(0.35 + ball.position.y * 0.15);
    }
  }
  setFrame(0);

  return {
    group,
    frames: N,
    fps: data.fps,
    duration: (N - 1) / data.fps,
    setFrame,
    /** Texto del crédito obligatorio */
    credit: 'Movimiento real: SkillCorner Open Data',
  };
}
