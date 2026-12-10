export interface ChartPoint {
  x: number;
  y: number;
}

export function linePath(points: ChartPoint[]): string {
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(' ');
}

export function paddedDomain(
  values: number[],
  fallback: [number, number] = [0, 1],
  pad = 0.08
): [number, number] {
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length === 0) return fallback;

  const min = Math.min(...finite);
  const max = Math.max(...finite);
  if (min === max) {
    const delta = Math.abs(min) * pad || 1;
    return [min - delta, max + delta];
  }
  const span = max - min;
  return [min - span * pad, max + span * pad];
}

export function horizonMonths(label: string | undefined, fallback = 12): number {
  const match = (label ?? '').match(/(\d+)/);
  const parsed = match ? Number(match[1]) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(120, Math.max(1, Math.round(parsed)));
}
