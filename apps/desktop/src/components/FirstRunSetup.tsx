import React from 'react';
import { Server, Settings2, ShieldCheck } from 'lucide-react';
import { NexusBrandMark } from './NexusBrandMark.js';
import { Button } from './ui/Button.js';
import { PageHeader } from './ui/PageHeader.js';

interface Props {
  onComplete: (destination: 'cloud' | 'dashboard') => void;
}

const PILLARS = [
  {
    Icon: Server,
    title: 'Cloud & Dev Host',
    desc: 'Alojamento local com WAF integrado, variáveis .env, túneis Cloudflare e backups portáveis.',
  },
  {
    Icon: Settings2,
    title: 'Estúdios Modulares',
    desc: 'Laboratório RE, Voz IA, RadarInvest, CAPFACE e Vocalis AI podem ser ativados a qualquer momento em Definições.',
  },
  {
    Icon: ShieldCheck,
    title: 'Cofre Nativo do SO',
    desc: 'Chaves de integração só são guardadas quando a encriptação segura do sistema operativo está disponível.',
  },
];

export const FirstRunSetup: React.FC<Props> = ({ onComplete }) => (
  <section className="max-w-4xl mx-auto py-4 space-y-6" aria-labelledby="nx-first-run-title">
    <PageHeader
      eyebrow="Configuração Inicial • Astral Atelier"
      icon={<NexusBrandMark size={26} />}
      title="Bem-vindo ao AStrians Nexus"
      description="Comece pelo seu workspace de desenvolvimento e sistema. As extensões especializadas permanecem desligadas até as ativar."
    />

    <div className="nx-raised p-6 space-y-5">
      <div className="space-y-1">
        <h2 id="nx-first-run-title" className="text-base font-semibold nx-display">
          Arquitetura do seu espaço de trabalho
        </h2>
        <p className="text-xs" style={{ color: 'var(--nx-text-secondary)' }}>
          Três núcleos integrados operam localmente com isolamento por permissões.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {PILLARS.map(({ Icon, title, desc }) => (
          <div key={title} className="nx-surface p-4 space-y-2">
            <div
              className="w-8 h-8 rounded-[var(--nx-radius-sm)] flex items-center justify-center border"
              style={{
                backgroundColor: 'var(--nx-accent-soft)',
                borderColor: 'rgba(196, 60, 11, 0.2)',
                color: 'var(--nx-accent-fg)',
              }}
              aria-hidden="true"
            >
              <Icon className="w-4 h-4" />
            </div>
            <div className="text-sm font-semibold nx-display">{title}</div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--nx-text-secondary)' }}>
              {desc}
            </p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--nx-border)' }}>
        <Button variant="primary" onClick={() => onComplete('cloud')}>
          Abrir Cloud & Dev Host
        </Button>
        <Button variant="secondary" onClick={() => onComplete('dashboard')}>
          Ir para a visão geral
        </Button>
      </div>
    </div>
  </section>
);
