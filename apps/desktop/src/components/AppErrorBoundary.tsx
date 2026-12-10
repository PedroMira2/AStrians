import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './ui/Button.js';

interface State {
  error: Error | null;
}

export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  public state: State = { error: null };

  public static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  private reset = () => this.setState({ error: null });

  public render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        role="alert"
        className="min-h-screen flex items-center justify-center p-6"
        style={{ backgroundColor: 'var(--nx-bg-canvas)', color: 'var(--nx-text-primary)' }}
      >
        <div className="nx-surface w-full max-w-lg p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--nx-danger)' }} aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <h1 className="text-base font-semibold">O AStrians Nexus encontrou um erro inesperado</h1>
              <p className="text-sm" style={{ color: 'var(--nx-text-secondary)' }}>
                O estado da aplicação ficou inconsistente. Pode tentar recuperar a interface ou recarregar a aplicação.
              </p>
            </div>
          </div>
          <pre
            className="nx-terminal p-3 text-[11px] whitespace-pre-wrap break-words max-h-40 overflow-y-auto"
            aria-label="Detalhe técnico do erro"
          >
            {error.message || 'Erro sem mensagem.'}
          </pre>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
              Recarregar aplicação
            </Button>
            <Button variant="primary" size="sm" onClick={this.reset}>
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tentar novamente</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
