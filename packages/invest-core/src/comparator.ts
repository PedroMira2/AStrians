import type { RadarComparisonResult, RadarOpportunity, RadarReport, RadarTickerDelta } from '@nexus/contracts';

/**
 * Compara dois relatórios históricos do RadarInvest (baseline -> target) identificando entradas, saídas e deltas.
 */
export function compareRadarReports(baseline: RadarReport, target: RadarReport): RadarComparisonResult {
  const baseMap = new Map<string, RadarOpportunity>();
  const targetMap = new Map<string, RadarOpportunity>();

  for (const op of baseline.opportunities ?? []) {
    const key = String(op.ticker || op.name).trim().toUpperCase();
    if (key) baseMap.set(key, op);
  }
  for (const op of target.opportunities ?? []) {
    const key = String(op.ticker || op.name).trim().toUpperCase();
    if (key) targetMap.set(key, op);
  }

  const allKeys = Array.from(new Set([...baseMap.keys(), ...targetMap.keys()]));
  const addedTickers: string[] = [];
  const removedTickers: string[] = [];
  const retainedTickers: string[] = [];
  const deltas: RadarTickerDelta[] = [];

  for (const key of allKeys) {
    const b = baseMap.get(key);
    const t = targetMap.get(key);

    if (!b && t) {
      addedTickers.push(key);
      deltas.push({
        ticker: t.ticker || key,
        name: t.name,
        status: 'added',
        targetPrice: t.currentPriceNative,
        targetReturnBasePct: t.returnBasePct,
        targetWeightPct: t.weightPct,
        targetDecision: t.decision,
      });
      continue;
    }

    if (b && !t) {
      removedTickers.push(key);
      deltas.push({
        ticker: b.ticker || key,
        name: b.name,
        status: 'removed',
        baselinePrice: b.currentPriceNative,
        baselineReturnBasePct: b.returnBasePct,
        baselineWeightPct: b.weightPct,
        baselineDecision: b.decision,
      });
      continue;
    }

    if (b && t) {
      retainedTickers.push(key);
      const priceDelta = Number((t.currentPriceNative - b.currentPriceNative).toFixed(4));
      const priceDeltaPct =
        b.currentPriceNative > 0
          ? Number((((t.currentPriceNative - b.currentPriceNative) / b.currentPriceNative) * 100).toFixed(2))
          : undefined;
      const returnBaseDeltaPct = Number((t.returnBasePct - b.returnBasePct).toFixed(2));
      const weightDeltaPct = Number((t.weightPct - b.weightPct).toFixed(2));
      const decisionFlipped = String(b.decision).trim() !== String(t.decision).trim();
      const hasNumericChange =
        Math.abs(priceDelta) > 1e-6 || Math.abs(returnBaseDeltaPct) > 1e-6 || Math.abs(weightDeltaPct) > 1e-6;

      deltas.push({
        ticker: t.ticker || key,
        name: t.name,
        status: decisionFlipped || hasNumericChange ? 'changed' : 'retained',
        baselinePrice: b.currentPriceNative,
        targetPrice: t.currentPriceNative,
        priceDelta,
        priceDeltaPct,
        baselineReturnBasePct: b.returnBasePct,
        targetReturnBasePct: t.returnBasePct,
        returnBaseDeltaPct,
        baselineWeightPct: b.weightPct,
        targetWeightPct: t.weightPct,
        weightDeltaPct,
        baselineDecision: b.decision,
        targetDecision: t.decision,
      });
    }
  }

  return {
    baselineId: baseline.id,
    targetId: target.id,
    addedTickers,
    removedTickers,
    retainedTickers,
    deltas,
    summary: {
      baselineCount: baseline.opportunities?.length ?? 0,
      targetCount: target.opportunities?.length ?? 0,
      addedCount: addedTickers.length,
      removedCount: removedTickers.length,
      retainedCount: retainedTickers.length,
      changedCount: deltas.filter((d) => d.status === 'changed').length,
    },
  };
}
