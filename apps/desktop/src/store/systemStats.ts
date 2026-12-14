import { useMemo, useSyncExternalStore } from 'react';
import type { SystemStats } from '@nexus/contracts';

type Listener = () => void;

export interface StatsSample {
  cpu: number;
  ram: number;
  at: number;
}

export interface SystemStatsStoreOptions {
  fetchStats: () => Promise<SystemStats>;
  intervalMs?: number;
  historyLimit?: number;
  isHidden?: () => boolean;
  setTimer?: (handler: () => void, timeout: number) => number;
  clearTimer?: (id: number) => void;
  onError?: (error: unknown) => void;
  now?: () => number;
}

export interface SystemStatsStore {
  subscribe: (listener: Listener) => () => void;
  getSnapshot: () => SystemStats | null;
  getHistory: () => StatsSample[];
  getSubscriberCount: () => number;
  getIntervalMs: () => number;
  setIntervalMs: (ms: number) => void;
  isPaused: () => boolean;
  setPaused: (paused: boolean) => void;
  refresh: () => Promise<void>;
  syncVisibility: () => void;
  stop: () => void;
}

export function createSystemStatsStore({
  fetchStats,
  intervalMs = 1000,
  historyLimit = 60,
  isHidden,
  setTimer,
  clearTimer,
  onError,
  now = () => Date.now(),
}: SystemStatsStoreOptions): SystemStatsStore {
  const hidden = isHidden ?? (() => (typeof document === 'undefined' ? false : document.hidden));
  const schedule =
    setTimer ??
    ((handler: () => void, timeout: number) => window.setInterval(handler, timeout) as unknown as number);
  const cancel = clearTimer ?? ((id: number) => window.clearInterval(id));

  let snapshot: SystemStats | null = null;
  let history: StatsSample[] = [];
  let timer: number | null = null;
  let busy = false;
  let currentIntervalMs = Math.max(500, intervalMs);
  let paused = false;
  const listeners = new Set<Listener>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const refresh = async () => {
    if (busy) return;
    busy = true;
    try {
      snapshot = await fetchStats();
      history = [
        ...history,
        { cpu: snapshot.cpuUsagePercent, ram: snapshot.usedMemPercent, at: now() },
      ].slice(-historyLimit);
      emit();
    } catch (error) {
      // Telemetry is best-effort: a failed poll must never surface as an app error.
      onError?.(error);
    } finally {
      busy = false;
    }
  };

  const stop = () => {
    if (timer !== null) cancel(timer);
    timer = null;
  };

  const start = () => {
    if (timer !== null || listeners.size === 0 || hidden() || paused) return;
    void refresh();
    timer = schedule(() => {
      void refresh();
    }, currentIntervalMs);
  };

  const syncVisibility = () => {
    if (hidden() || paused) stop();
    else start();
  };

  const setIntervalMs = (ms: number) => {
    const next = Math.max(500, Math.round(ms));
    if (next === currentIntervalMs) return;
    currentIntervalMs = next;
    stop();
    if (!paused) start();
    emit();
  };

  const setPaused = (nextPaused: boolean) => {
    if (paused === nextPaused) return;
    paused = nextPaused;
    if (paused) stop();
    else start();
    emit();
  };

  const subscribe = (listener: Listener) => {
    listeners.add(listener);
    start();
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) stop();
    };
  };

  return {
    subscribe,
    getSnapshot: () => snapshot,
    getHistory: () => history,
    getSubscriberCount: () => listeners.size,
    getIntervalMs: () => currentIntervalMs,
    setIntervalMs,
    isPaused: () => paused,
    setPaused,
    refresh,
    syncVisibility,
    stop,
  };
}

export const systemStatsStore = createSystemStatsStore({
  fetchStats: () => window.nexus.getSystemStats(),
});

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => systemStatsStore.syncVisibility());
}

export function useSystemStats(): SystemStats | null {
  return useSyncExternalStore(
    systemStatsStore.subscribe,
    systemStatsStore.getSnapshot,
    () => null
  );
}

export function useStatsHistory(): StatsSample[] {
  const stats = useSystemStats();
  return useMemo(() => systemStatsStore.getHistory(), [stats]);
}

export function useSystemStatsControl() {
  const intervalMs = useSyncExternalStore(
    systemStatsStore.subscribe,
    systemStatsStore.getIntervalMs,
    () => 1000
  );
  const paused = useSyncExternalStore(
    systemStatsStore.subscribe,
    systemStatsStore.isPaused,
    () => false
  );
  return {
    intervalMs,
    paused,
    setIntervalMs: systemStatsStore.setIntervalMs,
    setPaused: systemStatsStore.setPaused,
    refreshNow: systemStatsStore.refresh,
  };
}
