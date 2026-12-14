import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity, ArrowDown, ArrowUp, Cpu, HardDrive, Pause, Play, X } from 'lucide-react';
import { useStatsHistory, useSystemStats, useSystemStatsControl } from '../store/systemStats.js';
import { RadialGauge } from './charts/RadialGauge.js';
import { Sparkline } from './charts/Sparkline.js';
import { MeterBar } from './ui/MeterBar.js';
import { getModalRoot } from '../lib/portal.js';

function formatRate(bytesPerSec?: number): string {
  if (bytesPerSec === undefined || !Number.isFinite(bytesPerSec)) return '--';
  if (bytesPerSec < 1024) return `${bytesPerSec} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
}

function formatGb(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return '--';
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatUptime(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '--';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d}d ${h % 24}h`;
  }
  return `${h}h ${m}m`;
}

export const LiveTelemetryWidget: React.FC<{ compact: boolean }> = ({ compact }) => {
  const stats = useSystemStats();
  const history = useStatsHistory();
  const { intervalMs, paused, setIntervalMs, setPaused } = useSystemStatsControl();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const cpu = stats?.cpuUsagePercent ?? 0;
  const ram = stats?.usedMemPercent ?? 0;
  const cpuSeries = history.map((s) => s.cpu);
  const ramSeries = history.map((s) => s.ram);

  const diskUsedPct =
    stats?.diskTotalBytes && stats.diskFreeBytes !== undefined && stats.diskTotalBytes > 0
      ? Math.round(((stats.diskTotalBytes - stats.diskFreeBytes) / stats.diskTotalBytes) * 100)
      : null;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  const popover = open
    ? createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Monitor de telemetria em tempo real"
          className="fixed bottom-4 left-4 md:left-[16.75rem] z-50 w-[min(22rem,calc(100vw-2rem))] rounded-[var(--nx-radius-lg)] border p-4 space-y-3.5"
          style={{
            backgroundColor: 'var(--nx-bg-raised)',
            borderColor: 'var(--nx-border-strong)',
            boxShadow: 'var(--nx-shadow-overlay)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={paused ? 'w-2 h-2 rounded-full shrink-0' : 'nx-beacon w-2 h-2 rounded-full shrink-0'}
                style={{
                  backgroundColor: paused ? 'var(--nx-text-muted)' : 'var(--nx-success)',
                  color: paused ? 'var(--nx-text-muted)' : 'var(--nx-success)',
                }}
                aria-hidden="true"
              />
              <span className="text-xs font-semibold nx-display truncate" style={{ color: 'var(--nx-text-primary)' }}>
                Telemetria em Tempo Real
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setPaused(false);
                  setIntervalMs(1000);
                }}
                className="px-2 py-0.5 text-[10px] font-mono rounded-full border nx-control"
                style={{
                  backgroundColor: !paused && intervalMs === 1000 ? 'var(--nx-accent-soft)' : 'transparent',
                  borderColor: !paused && intervalMs === 1000 ? 'var(--nx-accent)' : 'var(--nx-border)',
                  color: !paused && intervalMs === 1000 ? 'var(--nx-accent-fg)' : 'var(--nx-text-muted)',
                }}
              >
                1s
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaused(false);
                  setIntervalMs(3000);
                }}
                className="px-2 py-0.5 text-[10px] font-mono rounded-full border nx-control"
                style={{
                  backgroundColor: !paused && intervalMs === 3000 ? 'var(--nx-accent-soft)' : 'transparent',
                  borderColor: !paused && intervalMs === 3000 ? 'var(--nx-accent)' : 'var(--nx-border)',
                  color: !paused && intervalMs === 3000 ? 'var(--nx-accent-fg)' : 'var(--nx-text-muted)',
                }}
              >
                3s
              </button>
              <button
                type="button"
                onClick={() => setPaused(!paused)}
                className="p-1 rounded-full border nx-control nx-hover-row"
                style={{ borderColor: 'var(--nx-border)', color: 'var(--nx-text-secondary)' }}
                aria-label={paused ? 'Retomar telemetria' : 'Pausar telemetria'}
              >
                {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded-full nx-hover-row"
                style={{ color: 'var(--nx-text-muted)' }}
                aria-label="Fechar telemetria"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="nx-subtle p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="nx-kicker">CPU</span>
                <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--nx-text-primary)' }}>
                  {stats ? `${cpu.toFixed(1)}%` : '--'}
                </span>
              </div>
              <Sparkline values={cpuSeries} width={128} height={30} tone="accent" label="Histórico CPU" />
              <div className="text-[10px] font-mono truncate" style={{ color: 'var(--nx-text-muted)' }}>
                {stats ? `${stats.cpuCores} núcleos • load ${stats.loadAvg1m ?? 0}` : '--'}
              </div>
            </div>

            <div className="nx-subtle p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="nx-kicker">RAM</span>
                <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--nx-text-primary)' }}>
                  {stats ? `${ram.toFixed(1)}%` : '--'}
                </span>
              </div>
              <Sparkline values={ramSeries} width={128} height={30} tone="info" label="Histórico RAM" />
              <div className="text-[10px] font-mono truncate" style={{ color: 'var(--nx-text-muted)' }}>
                {stats ? `${formatGb(stats.freeMemBytes)} livres` : '--'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-[11px]">
            <div className="nx-subtle p-2.5 space-y-1">
              <div className="nx-kicker">Rede em Direto</div>
              <div className="flex items-center justify-between font-mono tabular-nums">
                <span className="inline-flex items-center gap-1" style={{ color: 'var(--nx-success)' }}>
                  <ArrowDown className="w-3 h-3" aria-hidden="true" />
                  {formatRate(stats?.netRxBytesPerSec)}
                </span>
                <span className="inline-flex items-center gap-1" style={{ color: 'var(--nx-info)' }}>
                  <ArrowUp className="w-3 h-3" aria-hidden="true" />
                  {formatRate(stats?.netTxBytesPerSec)}
                </span>
              </div>
            </div>

            <div className="nx-subtle p-2.5 space-y-1">
              <div className="flex items-center justify-between">
                <span className="nx-kicker">Disco & Uptime</span>
                <span className="text-[10px] font-mono" style={{ color: 'var(--nx-text-muted)' }}>
                  {formatUptime(stats?.uptimeSeconds)}
                </span>
              </div>
              {diskUsedPct !== null ? (
                <>
                  <MeterBar value={diskUsedPct} tone={diskUsedPct > 88 ? 'danger' : 'accent'} label="Uso de disco" />
                  <div className="text-[10px] font-mono" style={{ color: 'var(--nx-text-muted)' }}>
                    {formatGb(stats?.diskFreeBytes)} livres
                  </div>
                </>
              ) : (
                <div className="text-[10px] font-mono" style={{ color: 'var(--nx-text-muted)' }}>
                  {stats?.hostname ?? '--'}
                </div>
              )}
            </div>
          </div>

          {stats?.topProcesses && stats.topProcesses.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="nx-kicker">Top Processos (CPU)</span>
                <span className="text-[10px] font-mono" style={{ color: 'var(--nx-text-muted)' }}>
                  CPU / RAM
                </span>
              </div>
              <div className="divide-y rounded-[var(--nx-radius-sm)] border overflow-hidden" style={{ borderColor: 'var(--nx-border)' }}>
                {stats.topProcesses.slice(0, 5).map((proc) => (
                  <div
                    key={proc.pid}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                    style={{ borderColor: 'var(--nx-border)' }}
                  >
                    <span className="truncate font-medium" style={{ color: 'var(--nx-text-primary)' }}>
                      {proc.name}
                    </span>
                    <span className="font-mono tabular-nums shrink-0 text-[10px]" style={{ color: 'var(--nx-text-secondary)' }}>
                      {proc.cpuPercent.toFixed(1)}% · {proc.memPercent.toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>,
        getModalRoot()
      )
    : null;

  if (compact) {
    return (
      <>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="w-full p-2.5 border-t flex flex-col items-center gap-2 nx-hover-row nx-control"
          style={{ borderColor: 'var(--nx-border)' }}
          aria-label="Abrir monitor de telemetria em tempo real"
          aria-expanded={open}
          title={`CPU ${stats ? `${cpu.toFixed(1)}%` : '--'} • RAM ${stats ? `${ram.toFixed(1)}%` : '--'}`}
        >
          <div className="w-7 space-y-1">
            <div className="h-1 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--nx-border-strong)' }}>
              <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${cpu}%`, backgroundColor: 'var(--nx-accent-fg)' }} />
            </div>
            <div className="h-1 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--nx-border-strong)' }}>
              <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${ram}%`, backgroundColor: 'var(--nx-info)' }} />
            </div>
          </div>
        </button>
        {popover}
      </>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="m-2.5 p-2.5 nx-subtle nx-hover-row nx-control flex items-center justify-between gap-2 text-left"
        style={{
          borderColor: open ? 'var(--nx-accent)' : 'var(--nx-border)',
        }}
        aria-label="Abrir monitor de telemetria em tempo real"
        aria-expanded={open}
      >
        <div className="flex items-center gap-2 min-w-0">
          <RadialGauge
            value={cpu}
            size={36}
            strokeWidth={3.5}
            tone={cpu > 85 ? 'danger' : cpu > 65 ? 'warning' : 'accent'}
            label="CPU"
            centerLabel={<Cpu className="w-3 h-3" style={{ color: 'var(--nx-accent-fg)' }} aria-hidden="true" />}
          />
          <div className="leading-tight min-w-0">
            <div className="flex items-center gap-1">
              <span className="nx-kicker">CPU</span>
              <span
                className={paused ? 'w-1.5 h-1.5 rounded-full' : 'nx-beacon w-1.5 h-1.5 rounded-full'}
                style={{
                  backgroundColor: paused ? 'var(--nx-text-muted)' : 'var(--nx-success)',
                  color: paused ? 'var(--nx-text-muted)' : 'var(--nx-success)',
                }}
                aria-hidden="true"
              />
            </div>
            <div className="text-xs font-mono font-semibold tabular-nums" style={{ color: 'var(--nx-text-primary)' }}>
              {stats ? `${cpu.toFixed(1)}%` : '--'}
            </div>
          </div>
        </div>

        <div className="w-px h-7 shrink-0" style={{ backgroundColor: 'var(--nx-border-strong)' }} aria-hidden="true" />

        <div className="flex items-center gap-2 min-w-0">
          <RadialGauge
            value={ram}
            size={36}
            strokeWidth={3.5}
            tone={ram > 85 ? 'danger' : ram > 70 ? 'warning' : 'info'}
            label="RAM"
            centerLabel={<HardDrive className="w-3 h-3" style={{ color: 'var(--nx-info)' }} aria-hidden="true" />}
          />
          <div className="leading-tight min-w-0">
            <div className="flex items-center gap-1">
              <span className="nx-kicker">RAM</span>
              <Activity className="w-2.5 h-2.5 opacity-55" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
            </div>
            <div className="text-xs font-mono font-semibold tabular-nums" style={{ color: 'var(--nx-text-primary)' }}>
              {stats ? `${ram.toFixed(1)}%` : '--'}
            </div>
          </div>
        </div>
      </button>
      {popover}
    </>
  );
};
