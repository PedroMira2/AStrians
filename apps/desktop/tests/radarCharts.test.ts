import { describe, expect, it } from 'vitest';
import { horizonMonths, linePath, paddedDomain } from '../src/components/charts/chartMath.js';

describe('radar chart math', () => {
  it('parses the horizon label with a safe fallback', () => {
    expect(horizonMonths('12 meses')).toBe(12);
    expect(horizonMonths('6-12 meses')).toBe(6);
    expect(horizonMonths(undefined)).toBe(12);
    expect(horizonMonths('sem número')).toBe(12);
    expect(horizonMonths('0 meses')).toBe(12);
    expect(horizonMonths('999 meses')).toBe(120);
  });

  it('pads domains without collapsing equal values or empty input', () => {
    expect(paddedDomain([])).toEqual([0, 1]);
    const [low, high] = paddedDomain([100, 100]);
    expect(low).toBeLessThan(100);
    expect(high).toBeGreaterThan(100);

    const [min, max] = paddedDomain([100, 200]);
    expect(min).toBeLessThan(100);
    expect(max).toBeGreaterThan(200);
  });

  it('builds finite SVG paths for negative and positive values', () => {
    const path = linePath([
      { x: 0, y: 120 },
      { x: 10.126, y: 80.5 },
      { x: 20, y: 60 },
    ]);
    expect(path).toBe('M0.00,120.00 L10.13,80.50 L20.00,60.00');
    expect(path).not.toContain('NaN');
  });
});
