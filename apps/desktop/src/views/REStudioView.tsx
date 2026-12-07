import React, { useEffect, useState } from 'react';
import { Binary, CheckCircle2, FolderOpen, Play, Stethoscope, XCircle } from 'lucide-react';
import type { ReAnalysisResult, ReCommandName } from '@nexus/contracts';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Notice } from '../components/ui/Notice.js';
import { PageHeader } from '../components/ui/PageHeader.js';

export const REStudioView: React.FC = () => {
  const [status, setStatus] = useState<{ available: boolean; reaRootPath: string; reason?: string } | null>(null);
  const [command, setCommand] = useState<ReCommandName>('analyze-javascript-application');
  const [targetPath, setTargetPath] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ReAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void window.nexus.reStatus().then(setStatus);
  }, []);

  const handleBrowse = async () => {
    const picked =
      command === 'analyze-javascript-application'
        ? await window.nexus.selectFolder('Selecionar pasta de app JS/Electron')
        : await window.nexus.selectFile('Selecionar artefacto (.asar, .exe, binário)');
    if (picked) setTargetPath(picked);
  };

  const handleRun = async () => {
    if (running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await window.nexus.reRun(command, command === 'doctor' ? undefined : targetPath);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao executar análise REA.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Laboratório RE (REA Studio)"
        description="Inspeção estática de aplicações Electron/JS, pacotes .asar e binários PE/ELF via reaproject v6.4.0."
        actions={
          status && (
            <Badge tone={status.available ? 'success' : 'warning'}>
              {status.available ? (
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{status.available ? 'Motor REA pronto' : 'REA não compilado'}</span>
            </Badge>
          )
        }
      />

      {status && !status.available && (
        <Notice tone="warning" title="Motor REA indisponível">
          {status.reason || 'Compile o pacote reaproject para habilitar a inspeção estática.'}
        </Notice>
      )}

      {error && <Notice tone="error">{error}</Notice>}

      <div className="nx-surface p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label htmlFor="nx-rea-command" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
              Operação REA
            </label>
            <select
              id="nx-rea-command"
              value={command}
              onChange={(e) => setCommand(e.target.value as ReCommandName)}
              className="nx-input"
            >
              <option value="analyze-javascript-application">Analisar App JS / Electron</option>
              <option value="inspect-artifact">Inspecionar Artefacto (.asar / .zip / .apk)</option>
              <option value="inspect-pe-resources">Inspecionar Recursos PE (.exe / .dll)</option>
              <option value="doctor">Diagnóstico (rea doctor)</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="nx-rea-target" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
              Alvo da Análise
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="nx-rea-target"
                value={targetPath}
                onChange={(e) => setTargetPath(e.target.value)}
                disabled={command === 'doctor'}
                placeholder={command === 'doctor' ? 'Não aplicável ao diagnóstico' : 'Caminho para pasta ou ficheiro...'}
                className="nx-input flex-1 min-w-[200px] font-mono text-xs disabled:opacity-50"
              />
              {command !== 'doctor' && (
                <Button variant="secondary" onClick={() => void handleBrowse()}>
                  <FolderOpen className="w-4 h-4" aria-hidden="true" />
                  <span>Escolher</span>
                </Button>
              )}
              <Button
                variant="primary"
                loading={running}
                disabled={command !== 'doctor' && !targetPath.trim()}
                onClick={() => void handleRun()}
              >
                {command === 'doctor' ? (
                  <Stethoscope className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{running ? 'A analisar...' : 'Executar'}</span>
              </Button>
            </div>
          </div>
        </div>
      </div>

      {result && (
        <section
          className="nx-terminal overflow-hidden"
          aria-label="Resultado da análise REA"
        >
          <div
            className="px-4 py-2.5 border-b flex items-center justify-between text-xs"
            style={{ borderColor: 'var(--nx-border)' }}
          >
            <span className="flex items-center gap-2 font-mono">
              <Binary className="w-4 h-4" style={{ color: 'var(--nx-accent-fg)' }} aria-hidden="true" />
              <span>{result.command}</span>
              <Badge tone={result.ok ? 'success' : 'danger'}>
                {result.ok ? 'Sucesso' : 'Falha'}
              </Badge>
            </span>
            <span className="tabular-nums opacity-75">{result.durationMs} ms</span>
          </div>
          <div className="p-4 space-y-2">
            {result.stderr && (
              <pre
                className="text-xs font-mono whitespace-pre-wrap"
                style={{ color: 'var(--nx-terminal-error)' }}
              >
                {result.stderr}
              </pre>
            )}
            <pre
              className="text-xs font-mono max-h-96 overflow-y-auto whitespace-pre-wrap"
              style={{ color: 'var(--nx-terminal-text)' }}
            >
              {result.parsedJson ? JSON.stringify(result.parsedJson, null, 2) : result.stdout || '(sem saída)'}
            </pre>
          </div>
        </section>
      )}
    </div>
  );
};
