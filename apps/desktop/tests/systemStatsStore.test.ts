import { describe, expect, it, vi } from 'vitest';
import type { SystemStats } from '@nexus/contracts';
import { createSystemStatsStore } from '../src/store/systemStats.js';

const stats: SystemStats = {
  cpuUsagePercent: 12,
  cpuCores: 8,
  cpuModel: 'Test CPU',
  usedMemPercent: 40,
  totalMemBytes: 16_000,
  freeMemBytes: 9_600,
  platform: 'linux',
  localIp: '127.0.0.1',
  hostname: 'test-host',
  arch: 'x64',
};

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function harness(hidden = false) {
  let handler: (() => void) | null = null;
  let hiddenNow = hidden;
  let clock = 0;
  const clearTimer = vi.fn();
  const fetchStats = vi.fn().mockResolvedValue(stats);
  const store = createSystemStatsStore({
    fetchStats,
    historyLimit: 3,
    now: () => ++clock,
    isHidden: () => hiddenNow,
    setTimer: (callback) => {
      handler = callback;
      return 1;
    },
    clearTimer,
  });
  return {
    store,
    fetchStats,
    clearTimer,
    tick: async () => {
      handler?.();
      await flush();
    },
    setHidden: (value: boolean) => {
      hiddenNow = value;
    },
    hasTimer: () => handler !== null,
  };
}

describe('systemStats store', () => {
  it('polls immediately, keeps polling on the interval and stops on the last unsubscribe', async () => {
    const test = harness();
    const listener = vi.fn();

    const unsubscribe = test.store.subscribe(listener);
    await flush();

    expect(test.fetchStats).toHaveBeenCalledTimes(1);
    expect(test.store.getSnapshot()).toEqual(stats);
    expect(listener).toHaveBeenCalled();
    expect(test.hasTimer()).toBe(true);

    await test.tick();
    expect(test.fetchStats).toHaveBeenCalledTimes(2);

    unsubscribe();
    expect(test.clearTimer).toHaveBeenCalledWith(1);
    expect(test.store.getSubscriberCount()).toBe(0);
  });

  it('does not poll while the document is hidden and refreshes immediately when visible', async () => {
    const test = harness(true);
    const unsubscribe = test.store.subscribe(() => {});
    await flush();

    expect(test.fetchStats).not.toHaveBeenCalled();
    expect(test.hasTimer()).toBe(false);

    test.setHidden(false);
    test.store.syncVisibility();
    await flush();

    expect(test.fetchStats).toHaveBeenCalledTimes(1);
    expect(test.hasTimer()).toBe(true);

    test.setHidden(true);
    test.store.syncVisibility();
    expect(test.clearTimer).toHaveBeenCalledWith(1);

    unsubscribe();
  });

  it('keeps a bounded telemetry history for sparklines', async () => {
    const test = harness();
    const unsubscribe = test.store.subscribe(() => {});
    await flush();
    expect(test.store.getHistory()).toHaveLength(1);

    await test.tick();
    await test.tick();
    await test.tick();
    const history = test.store.getHistory();
    expect(history).toHaveLength(3);
    expect(history[history.length - 1]?.at).toBeGreaterThan(history[0]?.at ?? 0);
    expect(history.every((sample) => sample.cpu === stats.cpuUsagePercent)).toBe(true);

    unsubscribe();
  });

  it('keeps the previous snapshot when a poll fails', async () => {
    const failing = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(stats);
    const store = createSystemStatsStore({
      fetchStats: failing,
      isHidden: () => false,
      setTimer: () => 1,
      clearTimer: () => {},
    });

    const unsubscribe = store.subscribe(() => {});
    await flush();
    expect(store.getSnapshot()).toBeNull();

    await store.refresh();
    expect(store.getSnapshot()).toEqual(stats);

    unsubscribe();
  });
});
