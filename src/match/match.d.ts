import type * as THREE from 'three';

export interface Match {
  group: THREE.Group;
  frames: number;
  fps: number;
  /** segundos */
  duration: number;
  /** Coloca jugadores y balón en el fotograma f (admite decimales) */
  setFrame(f: number): void;
  credit: string;
}

export function loadMatch(base: string, onProgress?: (text: string) => void): Promise<Match>;
