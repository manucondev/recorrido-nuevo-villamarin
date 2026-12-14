import { STADIUM } from '../stadium.config';
import { rowHeight, soffitAt } from './section';

const deg = Math.PI / 180;

/**
 * "Lightmap" analítico: cuánta luz llega a una fila según lo que la tapa el anfiteatro de encima.
 * La luz del estadio de noche viene sobre todo del anillo de focos, entre ~17° y ~44° de elevación
 * mirando al campo. Una fila bajo un vuelo solo ve el anillo por debajo del borde del vuelo: cuanto
 * menor es ese ángulo, menos luz. Sin vuelo encima, 1. Nunca baja de 0,4 (rebote del césped y downlights).
 */
export function rowOcclusion(tier: number, row: number, s = STADIUM): number {
  const t = s.tiers[tier]!, above = s.tiers[tier + 1];
  if (!above) return 1;
  const d = s.seat.rowDepth.value;
  const offset = t.setback.value + row * d + d * 0.55;
  const edge = above.setback.value;
  if (offset <= edge) return 1;
  const eye = rowHeight(t, row) + 1.0;
  const edgeH = soffitAt(above, edge, s);
  const angle = Math.atan2(edgeH - eye, offset - edge) / deg; // elevación hasta el borde del vuelo
  const k = Math.min(1, Math.max(0, (angle - 8) / (65 - 8)));
  return 0.4 + 0.6 * k * k * (3 - 2 * k);
}
