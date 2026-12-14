import * as THREE from 'three';
import { STADIUM as S } from '../stadium.config';
import { FIELD } from '../geometry/field';
import { roofLevels } from '../geometry/section';

/**
 * Bajo la cubierta solo llega luz de cielo por el hueco sobre el césped. Cuanto más al fondo y más alto
 * en la grada, más baja queda la visual al borde de la cubierta y menos cielo se ve: menos luz ambiente.
 * Es lo que hace que en una foto las gradas de atrás queden en penumbra y el césped brille.
 *
 * Se calcula en el sombreador de todos los materiales iluminados a partir de la forma del estadio (sin
 * texturas ni coste por objeto): distancia al contorno del campo (rectángulo de esquinas redondeadas),
 * altura y elevación hasta el borde interior de la cubierta. Solo toca la luz indirecta (cielo y rebote);
 * el sol ya lo tapan las sombras.
 */
export function patchSkyOcclusion() {
  const { inner, outer } = roofLevels();
  const r = S.cornerRadius.value;
  const f = (v: number) => v.toFixed(3);
  const code = /* glsl */ `
  {
    vec3 wpSO = (inverse(viewMatrix) * vec4(-vViewPosition, 1.0)).xyz;
    vec2 qSO = max(abs(wpSO.xz) - vec2(${f(FIELD.length / 2 - r)}, ${f(FIELD.width / 2 - r)}), 0.0);
    float offSO = length(qSO) - ${f(r)};
    float edgeSO = ${f(inner.under)};
    if (offSO > ${f(inner.offset)} && offSO < ${f(outer.offset + 3)} && wpSO.y < edgeSO) {
      // elevación desde este punto hasta el borde interior de la cubierta
      float elevSO = atan(edgeSO - wpSO.y, offSO - ${f(inner.offset)});
      float so = mix(0.62, 1.0, smoothstep(0.17, 1.4, elevSO));
      reflectedLight.indirectDiffuse *= so;
      reflectedLight.indirectSpecular *= mix(1.0, so, 0.7);
    }
  }`;
  if (!THREE.ShaderChunk.lights_fragment_end.includes('wpSO')) THREE.ShaderChunk.lights_fragment_end += code;
}
