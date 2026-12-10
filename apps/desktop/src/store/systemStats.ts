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
  refresh: () => Promise<void>;
  syncVisibility: () => void;
  stop: () => void;
}

export function createSystemStatsStore({
  fetchStats,
  intervalMs = 3000,
  historyLimit = 40,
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
    if (timer !== null || listeners.size === 0 || hidden()) return;
    void refresh();
    timer = schedule(() => {
      void refresh();
    }, intervalMs);
  };

  const syncVisibility = () => {
    if (hidden()) stop();
    else start();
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
