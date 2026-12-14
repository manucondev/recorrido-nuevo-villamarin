/**
 * Calidad según el equipo. En móviles y tabletas (pantalla táctil) va el modo ligero: menos resolución
 * interna, sin oclusión ambiental (que pinta la escena dos veces), menos antialias y sombras más pequeñas.
 * `?ligero` y `?completo` lo fuerzan; el modo cine siempre va completo (es para grabar en un ordenador).
 */
const params = new URLSearchParams(location.search);
const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
export const LITE = !params.has('cine') && !params.has('completo') && (params.has('ligero') || touch);

export const QUALITY = LITE
  ? { pixelRatio: Math.min(devicePixelRatio, 1.25), minPixelRatio: 0.85, msaa: 2, ao: false, shadow: 2048 }
  : { pixelRatio: Math.min(devicePixelRatio, 2), minPixelRatio: 1, msaa: 4, ao: true, shadow: 4096 };
