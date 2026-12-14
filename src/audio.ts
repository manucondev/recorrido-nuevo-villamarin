/**
 * Sonido, todo con Web Audio:
 *  - al entrar (una vez por visita), un piano suave con el arranque del Himno del Centenario (sintetizado aquí);
 *  - con público, la grabación de la grada cantando el himno (`public/audio/aficion.mp3`), en bucle.
 * El navegador no deja sonar nada hasta que la persona toca la página: el piano suena con el primer gesto.
 * Silencio recordado en localStorage.
 */
const KEY = 'villamarin-sonido';

let ctx: AudioContext | null = null, master: GainNode, hall: ConvolverNode;
let muted = localStorage.getItem(KEY) === 'off';

function audio() {
  if (ctx) return ctx;
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(ctx.destination);
  hall = ctx.createConvolver();
  hall.buffer = impulse(ctx, 3.2, 2.6);
  hall.connect(master);
  return ctx;
}

/** Respuesta de un recinto grande: ruido que se apaga poco a poco (algo más rápido en los agudos) */
function impulse(c: AudioContext, seconds: number, decay: number) {
  const n = Math.round(c.sampleRate * seconds), b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      lp += (Math.random() * 2 - 1 - lp) * (0.9 - 0.6 * t); // se oscurece al apagarse
      d[i] = lp * Math.pow(1 - t, decay);
    }
  }
  return b;
}

const NOTE: Record<string, number> = {};
['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].forEach((n, i) => {
  for (let o = 1; o <= 6; o++) NOTE[n + o] = 440 * Math.pow(2, (i - 9) / 12 + (o - 4));
});

/** Nota de piano: parciales algo inarmónicos, ataque corto y caída exponencial; los agudos se apagan antes */
/** `release`: segundos que tarda en apagarse al soltar la tecla (corto = notas picadas) */
function piano(c: AudioContext, out: AudioNode, f: number, t: number, dur: number, vel: number, release = 1.6) {
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel, t + 0.004); // ataque de martillo: definido, no difuminado
  g.gain.exponentialRampToValueAtTime(vel * 0.35, t + Math.min(0.35, dur));
  g.gain.setValueAtTime(vel * 0.35, t + Math.min(0.35, dur) + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur + release);
  const tone = c.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.setValueAtTime(Math.min(8000, f * 8), t);
  tone.frequency.exponentialRampToValueAtTime(Math.max(600, f * 2.2), t + dur + release * 0.6);
  tone.connect(g).connect(out);
  [[1, 1], [2.003, 0.42], [3.009, 0.18], [4.02, 0.08], [5.04, 0.035]].forEach(([h, a]) => {
    const o = c.createOscillator();
    o.frequency.value = f * h!;
    const ga = c.createGain();
    ga.gain.value = a!;
    o.connect(ga).connect(tone);
    o.start(t);
    o.stop(t + dur + release + 0.4);
  });
  g.connect(hall);
}

/**
 * Bienvenida al piano, una sola vez por visita (no se repite al recargar ni al volver a tocar la página):
 * el arranque del himno, piano, con unos pocos acordes graves debajo.
 */
const INTRO_KEY = 'villamarin-piano';
export function playIntro(force = false) {
  if (sessionStorage.getItem(INTRO_KEY) && !force) return;
  sessionStorage.setItem(INTRO_KEY, '1');
  const c = audio();
  void c.resume();
  const out = c.createGain();
  out.gain.value = 0.07;
  out.connect(master);
  // Arranque del Himno del Centenario, como lo pidió Manu: sol la | si la si la | si la si re | la.
  // Con el aire de la partitura (12/8: larga-corta), lento y con un ritardando al final; el último la se
  // sostiene un poco. Tiempos en corcheas.
  const melody: [string, number, number][] = [
    ['G4', 0, 0.5], ['A4', 0.5, 0.5],
    ['B4', 1, 1], ['A4', 2, 0.5], ['B4', 2.5, 1], ['A4', 3.5, 0.5],
    ['B4', 4, 1], ['A4', 5, 0.5], ['B4', 5.5, 1], ['D5', 6.5, 0.5],
    ['A4', 7, 3],
  ];
  const chords: [string[], number, number][] = [
    [['G2', 'D3', 'B3'], 1, 3], [['G2', 'D3', 'G3'], 4, 3], [['D3', 'A3', 'F#3'], 7, 3],
  ];
  // corchea de 0,36 s que se alarga hacia el final (ritardando)
  const eighth = 0.36, t0 = c.currentTime + 0.25;
  const at = (b: number) => t0 + b * eighth * (1 + 0.012 * b * b / 10);
  melody.forEach(([n, b, d], k) => {
    const last = k === melody.length - 1;
    // las largas del compás algo más marcadas que las cortas, como se toca a mano
    const vel = last ? 0.62 : d >= 1 ? 0.7 : 0.55;
    piano(c, out, NOTE[n]!, at(b) + Math.sin(k * 2.3) * 0.012, (at(b + d) - at(b)) * (last ? 1 : 0.92), vel, last ? 1.4 : 0.6);
  });
  for (const [ns, b, d] of chords) ns.forEach((n, k) => piano(c, out, NOTE[n]!, at(b) + k * 0.035, (at(b + d) - at(b)) * 0.95, 0.18, b === 7 ? 1.4 : 0.6));
}

// ---------- Afición ----------
// Grabación de la grada cantando el himno (archivo de Manu, recortado sin los 7 primeros segundos).
// Ya suena «desde el estadio»: va tal cual, en bucle, entrando y saliendo poco a poco.
let crowdNodes: { stop(): void } | null = null;
let crowdBuf: Promise<AudioBuffer | null> | null = null;

function loadCrowd(c: AudioContext) {
  crowdBuf ??= fetch(`${import.meta.env.BASE_URL}audio/aficion.mp3`)
    .then(r => (r.ok && (r.headers.get('content-type') ?? '').startsWith('audio') ? r.arrayBuffer() : null))
    .then(b => (b ? c.decodeAudioData(b) : null))
    .catch(() => null);
  return crowdBuf;
}

export async function setCrowdSound(on: boolean) {
  const c = audio();
  void c.resume();
  crowdNodes?.stop();
  crowdNodes = null;
  if (!on) return;
  const bus = c.createGain();
  bus.gain.value = 0;
  bus.connect(master);
  let src: AudioBufferSourceNode | null = null;
  const stop = () => {
    const t = c.currentTime;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setValueAtTime(bus.gain.value, t);
    bus.gain.linearRampToValueAtTime(0, t + 1.2);
    setTimeout(() => { try { src?.stop(); } catch { /* ya parado */ } bus.disconnect(); }, 1300);
  };
  crowdNodes = { stop };
  const buf = await loadCrowd(c);
  if (!buf || crowdNodes?.stop !== stop) return;
  src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.connect(bus);
  const t = c.currentTime;
  bus.gain.setValueAtTime(0, t);
  bus.gain.linearRampToValueAtTime(0.55, t + 2);
  src.start(t);
}

/** Todo lo que suena, como pista de audio (para grabar el vídeo del modo cine) */
export function audioStream() {
  const c = audio();
  const dest = c.createMediaStreamDestination();
  master.connect(dest);
  return dest.stream;
}

export function isMuted() { return muted; }
export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem(KEY, m ? 'off' : 'on');
  if (ctx) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.08);
}
