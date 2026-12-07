import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './ui/Button.js';

interface State {
  hasError: boolean;
  message: string;
}

export class ModuleErrorBoundary extends React.Component<
  { moduleName: string; children: React.ReactNode },
  State
> {
  public state: State = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="nx-surface border-l-2 p-6 space-y-3"
          style={{
            borderLeftColor: 'var(--nx-danger)',
            backgroundColor: 'var(--nx-danger-soft)',
          }}
        >
          <div
            className="flex items-center gap-2 font-semibold text-sm"
            style={{ color: 'var(--nx-danger)' }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Erro isolado no módulo {this.props.moduleName}</span>
          </div>
          <p className="text-sm text-[color:var(--nx-text-secondary)]">
            {this.state.message || 'Ocorreu uma exceção inesperada neste módulo.'}
          </p>
          <Button
            variant="danger"
            size="sm"
            onClick={() => this.setState({ hasError: false, message: '' })}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Tentar recarregar módulo</span>
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
