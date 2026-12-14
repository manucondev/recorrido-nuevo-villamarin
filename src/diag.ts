import * as THREE from 'three';

/**
 * ?diag: datos para averiguar fallos que solo pasan en un teléfono concreto (sin herramientas de depuración
 * a mano). Muestra en pantalla la GPU, las extensiones que importan, los errores de shaders y de la página
 * y cuánta luz devuelve cada mapa de entorno (una bola metálica pintada aparte y leída píxel a píxel).
 */
export function startDiag(renderer: THREE.WebGLRenderer) {
  const errors: string[] = [];
  renderer.debug.onShaderError = (gl, program, vs, fs) => {
    errors.push('shader: ' + (gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(program) || '?').slice(0, 160));
  };
  addEventListener('error', e => errors.push('js: ' + e.message));
  addEventListener('unhandledrejection', e => errors.push('promesa: ' + String(e.reason).slice(0, 160)));
  renderer.domElement.addEventListener('webglcontextlost', () => errors.push('contexto WebGL perdido'));

  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:6px;right:6px;top:70px;z-index:99;margin:0;padding:8px;max-height:70vh;overflow:auto;background:rgba(0,0,0,.82);color:#9f9;font:11px/1.35 ui-monospace,monospace;white-space:pre-wrap;pointer-events:auto';
  document.body.append(box);

  return (envs: Record<string, THREE.Texture>, extra: Record<string, unknown>) => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const ext = (n: string) => (gl.getExtension(n) ? 'sí' : 'NO');
    const lines = [
      navigator.userAgent,
      `GPU: ${dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?'} · WebGL2: ${renderer.capabilities.isWebGL2 !== false}`,
      `pixelRatio ${renderer.getPixelRatio()} · lienzo ${renderer.domElement.width}×${renderer.domElement.height} · maxSamples ${renderer.capabilities.maxSamples}`,
      `half float RT: ${ext('EXT_color_buffer_half_float')} · float RT: ${ext('EXT_color_buffer_float')} · float lineal: ${ext('OES_texture_float_linear')}`,
      `uniforms frag: ${gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS)} · texturas frag: ${gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)} · tex máx ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}`,
      `programas: ${renderer.info.programs?.length} · ${Object.entries(extra).map(([k, v]) => `${k}: ${v}`).join(' · ')}`,
    ];
    // bola metálica con cada entorno, en un destino de 8 bits aparte
    const rt = new THREE.WebGLRenderTarget(16, 16);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); cam.position.z = 5;
    const sc = new THREE.Scene();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.5 });
    sc.add(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat));
    const px = new Uint8Array(4), prev = renderer.getRenderTarget(), tm = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    for (const [k, env] of Object.entries(envs)) {
      mat.envMap = env; mat.needsUpdate = true;
      renderer.setRenderTarget(rt); renderer.render(sc, cam);
      renderer.readRenderTargetPixels(rt, 8, 8, 1, 1, px);
      lines.push(`entorno ${k}: ${px[0]},${px[1]},${px[2]}`);
    }
    renderer.setRenderTarget(prev); renderer.toneMapping = tm;
    rt.dispose(); mat.dispose();
    lines.push(errors.length ? 'ERRORES:\n' + errors.join('\n') : 'sin errores');
    box.textContent = lines.join('\n');
  };
}
