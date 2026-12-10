import React from 'react';
import { Server, Settings2, ShieldCheck } from 'lucide-react';
import { Button } from './ui/Button.js';
import { PageHeader } from './ui/PageHeader.js';

interface Props {
  onComplete: (destination: 'cloud' | 'dashboard') => void;
}

export const FirstRunSetup: React.FC<Props> = ({ onComplete }) => (
  <section className="max-w-3xl mx-auto space-y-5" aria-labelledby="nx-first-run-title">
    <PageHeader
      title="Bem-vindo ao AStrians Nexus"
      description="Comece pelo seu workspace de desenvolvimento. As extensões especializadas ficam desligadas até você ativá-las."
    />

    <div className="nx-surface p-5 space-y-4">
      <h2 id="nx-first-run-title" className="font-semibold">
        Seu espaço de trabalho
      </h2>
      <ul className="space-y-3 text-sm text-[color:var(--nx-text-secondary)]">
        <li className="flex items-start gap-3">
          <Server className="w-4 h-4 mt-0.5 text-[color:var(--nx-accent)]" aria-hidden="true" />
          <span>
            <strong className="text-[color:var(--nx-text)]">Cloud & Dev Host</strong> é o fluxo principal para
            projetos locais, ambiente e backups.
          </span>
        </li>
        <li className="flex items-start gap-3">
          <Settings2 className="w-4 h-4 mt-0.5 text-[color:var(--nx-accent)]" aria-hidden="true" />
          <span>
            Laboratório RE, voz IA, RadarInvest e captura de mídia podem ser ativados depois em Definições →
            Módulos.
          </span>
        </li>
        <li className="flex items-start gap-3">
          <ShieldCheck className="w-4 h-4 mt-0.5 text-[color:var(--nx-accent)]" aria-hidden="true" />
          <span>
            Chaves de integração só serão guardadas quando a criptografia segura do sistema operacional estiver
            disponível.
          </span>
        </li>
      </ul>

      <div className="flex flex-wrap gap-2 pt-2">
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
