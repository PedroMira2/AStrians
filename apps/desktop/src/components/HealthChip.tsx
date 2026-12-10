import React, { useEffect, useState } from 'react';
import type { ShieldStatus } from '@nexus/contracts';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { usePageVisible } from '../hooks/useViewportState.js';

interface Props {
  onOpenShields: () => void;
}

type ChipState = 'loading' | 'active' | 'reduced' | 'unknown';

export const HealthChip: React.FC<Props> = ({ onOpenShields }) => {
  const [shields, setShields] = useState<ShieldStatus | null>(null);
  const [error, setError] = useState(false);
  const pageVisible = usePageVisible();

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const status = await window.nexus.shieldsStatus();
        if (mounted) {
          setShields(status);
          setError(false);
        }
      } catch {
        if (mounted) setError(true);
      }
    };

    void load();
    if (!pageVisible) return () => { mounted = false; };

    const timer = window.setInterval(() => void load(), 60_000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [pageVisible]);

  const state: ChipState = error
    ? 'unknown'
    : !shields
      ? 'loading'
      : shields.fileShield && shields.webShield && shields.behaviorShield
        ? 'active'
        : 'reduced';

  const label =
    state === 'active'
      ? 'Proteção ativa'
      : state === 'reduced'
        ? 'Proteção reduzida'
        : state === 'unknown'
          ? 'Proteção indisponível'
          : 'A verificar proteção';

  const color =
    state === 'active'
      ? 'var(--nx-success)'
      : state === 'reduced'
        ? 'var(--nx-warning)'
        : 'var(--nx-text-muted)';

  const Icon = state === 'active' ? ShieldCheck : ShieldAlert;

  return (
    <button
      type="button"
      onClick={onOpenShields}
      className="hidden md:inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md border text-[11px] font-medium transition-colors hover:border-[color:var(--nx-border-strong)] shrink-0"
      style={{
        borderColor: 'var(--nx-border)',
        backgroundColor: 'var(--nx-bg-canvas)',
        color: 'var(--nx-text-secondary)',
      }}
      aria-label={`${label}. Abrir escudos em tempo real.`}
      title={
        shields
          ? `Ficheiros: ${shields.fileShield ? 'on' : 'off'} · Web: ${shields.webShield ? 'on' : 'off'} · Comportamento: ${shields.behaviorShield ? 'on' : 'off'}`
          : label
      }
    >
      <Icon className="w-3.5 h-3.5" style={{ color }} aria-hidden="true" />
      <span className="hidden lg:inline">{label}</span>
      <span aria-hidden="true" className="lg:hidden w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
    </button>
  );
};
