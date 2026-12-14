import { describe, expect, it } from 'vitest';
import { generateSeats } from '../seats/generate';
import { FIELD } from '../geometry/field';
import { EYE_HEIGHT, sectorCamera, seatCamera } from './views';

const seats = generateSeats();
const sample = Array.from({ length: 400 }, (_, k) => Math.floor((k / 400) * seats.count));
const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

describe('cámara desde el asiento', () => {
  it('los ojos quedan a la altura de una persona sentada sobre su asiento', () => {
    for (const i of sample) {
      const { eye } = seatCamera(seats, i);
      expect(eye[1] - seats.y[i]!).toBeCloseTo(EYE_HEIGHT, 5);
      expect(Math.hypot(eye[0] - seats.x[i]!, eye[2] - seats.z[i]!)).toBeLessThan(0.2);
    }
  });

  it('mira hacia el campo y hacia abajo, nunca hacia la grada', () => {
    for (const i of sample) {
      const { eye, target } = seatCamera(seats, i);
      const dir = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
      expect(dir[1]).toBeLessThan(0);
      expect(dot(dir, [-eye[0], 0, -eye[2]])).toBeGreaterThan(0);
    }
  });

  it('el punto al que mira cae dentro del área de juego', () => {
    for (const i of sample) {
      const { eye, target } = seatCamera(seats, i);
      // prolonga la mirada hasta el césped
      const t = eye[1] / (eye[1] - target[1]);
      const gx = eye[0] + (target[0] - eye[0]) * t, gz = eye[2] + (target[2] - eye[2]) * t;
      expect(Math.abs(gx)).toBeLessThan(FIELD.length / 2);
      expect(Math.abs(gz)).toBeLessThan(FIELD.width / 2);
    }
  });
});

describe('cámara de sector', () => {
  it('se coloca sobre el campo, delante del sector, y mira al asiento', () => {
    for (const i of sample) {
      const { position, target } = sectorCamera(seats, i);
      expect(Math.abs(position[0])).toBeLessThan(FIELD.length / 2);
      expect(Math.abs(position[2])).toBeLessThan(FIELD.width / 2);
      expect(position[1]).toBeGreaterThan(seats.y[i]!);
      expect(Math.hypot(target[0] - seats.x[i]!, target[2] - seats.z[i]!)).toBeLessThan(0.01);
    }
  });
});
