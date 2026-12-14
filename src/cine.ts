import * as THREE from 'three';

/**
 * Modo cine: un recorrido de cámara fijo para grabar el vídeo de redes (LinkedIn). No es una opción de la web:
 * solo se entra con ?cine en la dirección, sin botones ni nada a la vista, y se graba con ?cine&grabar.
 *
 * Seis planos encadenados por corte (≈ 46 s):
 *  1. de día, aproximación aérea en arco hacia el estadio;
 *  2. a pie de calle por la avenida de la Palmera, con el tráfico y la fachada;
 *  3. vuelo sobre las terrazas del anexo;
 *  4. entrada por el hueco de la cubierta, con la grada llena (empieza a sonar la afición);
 *  5. de noche, a ras de césped hacia Gol Sur, con las banderas;
 *  6. de noche, subida desde el centro del campo hasta la vista aérea final.
 * Cada plano es una curva suave de posiciones y otra de puntos a los que mira, recorridas con entrada y
 * salida suaves.
 */
type V = [number, number, number];
export interface Shot { dur: number; pos: V[]; look: V[]; mood?: 'dia' | 'noche'; fov?: number; onStart?: string }

export const SHOTS: Shot[] = [
  { dur: 9, mood: 'dia', fov: 40, onStart: 'piano', pos: [[460, 270, 420], [330, 190, 300], [230, 120, 190]], look: [[0, 0, 0], [0, 8, 0], [0, 12, 0]] },
  { dur: 7, mood: 'dia', fov: 45, pos: [[-150, 3.5, 152], [-50, 4, 145], [50, 5, 140]], look: [[-80, 22, 60], [-10, 24, 60], [70, 26, 60]] },
  { dur: 7, mood: 'dia', fov: 45, pos: [[-150, 56, -218], [-155, 47, -168], [-142, 40, -126]], look: [[-10, 12, -112], [0, 12, -110], [10, 10, -105]] },
  { dur: 8, mood: 'dia', fov: 50, onStart: 'aficion', pos: [[-160, 110, 10], [-70, 70, 5], [-10, 30, 0], [30, 22, -10]], look: [[0, 10, 0], [20, 10, 0], [60, 14, -10], [90, 18, -40]] },
  { dur: 8, mood: 'noche', fov: 50, pos: [[-35, 5, -28], [-36, 5.5, 0], [-35, 6, 28]], look: [[-80, 12, -10], [-80, 13, 0], [-80, 12, 10]] },
  { dur: 9, mood: 'noche', fov: 45, pos: [[0, 3, 2], [0, 25, 40], [120, 90, 150], [260, 170, 280]], look: [[-60, 10, 0], [0, 10, 0], [0, 5, 0], [0, 0, 0]] },
];
/**
 * Recorrido «asiento» (?cine=asiento): de noche, de fuera hacia dentro por el hueco de la cubierta; luego
 * aparece la interfaz y se elige un asiento con el buscador (ver `tourScript` en main.ts).
 */
export const SHOTS_ASIENTO: Shot[] = [
  { dur: 8, mood: 'noche', fov: 40, onStart: 'piano', pos: [[-430, 240, 330], [-320, 180, 200], [-205, 122, 62]], look: [[0, 0, 0], [0, 5, 0], [0, 10, 0]] },
  { dur: 7, mood: 'noche', fov: 45, onStart: 'aficion', pos: [[-205, 122, 62], [-95, 82, 12], [-15, 40, 0], [35, 36, 35]], look: [[0, 10, 0], [10, 8, 0], [40, 6, -5], [-20, 4, -10]] },
];
export const sequenceLength = (shots: Shot[]) => shots.reduce((t, s) => t + s.dur, 0);
export const CINE_LENGTH = sequenceLength(SHOTS);

const ease = (t: number) => t * t * (3 - 2 * t);
const curvesOf = (shots: Shot[]) => shots.map(s => ({
  pos: new THREE.CatmullRomCurve3(s.pos.map(p => new THREE.Vector3(...p)), false, 'centripetal'),
  look: new THREE.CatmullRomCurve3(s.look.map(p => new THREE.Vector3(...p)), false, 'centripetal'),
}));
const CURVES = new Map<Shot[], ReturnType<typeof curvesOf>>();

/** Plano y punto de cámara en el instante t (segundos desde el principio); null al acabar */
export function cineAt(t: number, pos: THREE.Vector3, look: THREE.Vector3, shots: Shot[] = SHOTS): { shot: number; shotT: number } | null {
  if (!CURVES.has(shots)) CURVES.set(shots, curvesOf(shots));
  const curves = CURVES.get(shots)!;
  let start = 0;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i]!;
    if (t < start + s.dur) {
      const u = ease(Math.min(1, Math.max(0, (t - start) / s.dur)));
      curves[i]!.pos.getPoint(u, pos);
      curves[i]!.look.getPoint(u, look);
      return { shot: i, shotT: t - start };
    }
    start += s.dur;
  }
  return null;
}

/** Grabador del lienzo y del sonido: MP4 si el navegador sabe, si no WebM (se pasa a MP4 con ffmpeg) */
export function recorder(source: HTMLCanvasElement | MediaStream, audio: MediaStream | null, name = 'villamarin-cine') {
  const stream = source instanceof MediaStream ? new MediaStream(source.getVideoTracks()) : source.captureStream(30);
  audio?.getAudioTracks().forEach(t => stream.addTrack(t));
  const types = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  const mimeType = types.find(t => MediaRecorder.isTypeSupported(t)) ?? '';
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 16_000_000, audioBitsPerSecond: 192_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<void>(res => {
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: rec.mimeType });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${name}.${rec.mimeType.includes('mp4') ? 'mp4' : 'webm'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      res();
    };
  });
  return { start: () => rec.start(1000), stop: () => { rec.stop(); source instanceof MediaStream && source.getTracks().forEach(t => t.stop()); return done; }, mimeType: () => rec.mimeType };
}
