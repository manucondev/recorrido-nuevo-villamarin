import * as THREE from 'three';

/**
 * Resaltado de la zona (grada × anfiteatro) y del sector bajo el puntero, en asientos y público.
 * Cada copia lleva su zona y su sector en atributos; el sombreador compara con dos uniformes, así que
 * cambiar de zona no recorre los 60.000 asientos.
 */
export const ZONE_UNIFORMS = {
  uZone: { value: -1 },
  uSector: { value: -1 },
  /** 0..1: aparece y se apaga suave */
  uZoneFade: { value: 0 },
};

/** Añade los atributos de zona y sector a una geometría instanciada */
export function addZoneAttributes(g: THREE.BufferGeometry, n: number) {
  const zone = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(-1), 1);
  const sector = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(-1), 1);
  g.setAttribute('aZone', zone);
  g.setAttribute('aSector', sector);
  return { zone, sector };
}

/** Parchea un MeshStandardMaterial ya preparado en onBeforeCompile (llamar dentro de él) */
export function patchZoneShader(sh: THREE.WebGLProgramParametersWithUniforms) {
  Object.assign(sh.uniforms, ZONE_UNIFORMS);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
      attribute float aZone; attribute float aSector; uniform float uZone; uniform float uSector; varying float vZoneHL;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vZoneHL = abs(aZone - uZone) < 0.5 ? (abs(aSector - uSector) < 0.5 ? 2.0 : 1.0) : 0.0;`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
      varying float vZoneHL; uniform float uZoneFade;`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      // zona: velo verde claro; sector: más intenso. Brilla un poco para que se lea también a la sombra
      if (vZoneHL > 0.5) {
        float sec = step(1.5, vZoneHL);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.78, 0.95, 0.85), vec3(0.45, 1.0, 0.62), sec), (0.4 + 0.25 * sec) * uZoneFade);
        totalEmissiveRadiance += mix(vec3(0.05, 0.16, 0.09), vec3(0.12, 0.45, 0.22), sec) * uZoneFade;
      }`);
}
