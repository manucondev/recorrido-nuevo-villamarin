import { STADIUM as S } from '../stadium.config';
import { makeLoop, type LoopSample } from './loop';

/** Borde del área de juego (campo más bandas): de aquí salen todas las distancias de la sección */
export const FIELD = {
  length: S.pitch.length + 2 * S.runOff.ends.value,
  width: S.pitch.width + 2 * S.runOff.sides.value,
};
// cada 2 m en los rectos: la transición de la zona premium necesita muestras finas
export const LOOP: LoopSample[] = makeLoop(FIELD.length, FIELD.width, S.cornerRadius.value, 20, 2);
