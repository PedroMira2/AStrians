import React, { useEffect, useState } from 'react';
import { CheckCircle2, FolderOpen, HardDrive, Monitor, ShieldCheck, Trash2 } from 'lucide-react';
import type { InstallerRunResult, InstallerSystemInfo } from '../../electron/installerIpc.js';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { Notice } from '../components/ui/Notice.js';

interface Props {
  mode: 'installer' | 'uninstall';
}

export const InstallerView: React.FC<Props> = ({ mode }) => {
  const [info, setInfo] = useState<InstallerSystemInfo | null>(null);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [targetDir, setTargetDir] = useState('');
  const [desktopShortcut, setDesktopShortcut] = useState(true);
  const [startMenuShortcut, setStartMenuShortcut] = useState(true);
  const [registerApp, setRegisterApp] = useState(true);
  const [progress, setProgress] = useState({ percent: 5, message: 'A preparar instalação...' });
  const [result, setResult] = useState<InstallerRunResult | null>(null);
  const [launchAfter, setLaunchAfter] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uninstalled, setUninstalled] = useState(false);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    void window.nexus.installerInspect().then((data) => {
      setInfo(data);
      setTargetDir(data.defaultInstallDir);
    });
    const unsub = window.nexus.onInstallerProgress((ev) => {
      setProgress(ev);
    });
    return unsub;
  }, []);

  if (mode === 'uninstall') {
    return (
      <main className="min-h-screen bg-[color:var(--nx-bg-canvas)] text-[color:var(--nx-text-primary)] p-6 flex flex-col justify-between">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[var(--nx-radius-lg)] bg-[color:var(--nx-accent)] text-[color:var(--nx-accent-contrast)] font-bold flex items-center justify-center">
              AN
            </div>
            <div>
              <h1 className="text-lg font-semibold">Desinstalar AStrians Nexus</h1>
              <p className="text-xs text-[color:var(--nx-text-muted)]">
                {info ? `${info.osLabel} (${info.osDetail})` : 'A verificar sistema...'}
              </p>
            </div>
          </div>

          <section className="nx-surface p-5 space-y-3">
            {uninstalled ? (
              <Notice tone="success">
                Atalhos e registo do AStrians Nexus removidos. Pode fechar esta janela.
              </Notice>
            ) : (
              <p className="text-sm text-[color:var(--nx-text-secondary)]">
                Pretende remover os atalhos, o registo de aplicação instalada no Windows e os ficheiros do AStrians Nexus?
              </p>
            )}
            {errorMsg && <Notice tone="error">{errorMsg}</Notice>}
          </section>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => void window.nexus.installerClose()}>
            {uninstalled ? 'Fechar' : 'Cancelar'}
          </Button>
          {!uninstalled && (
            <Button
              variant="danger"
              onClick={async () => {
                try {
                  await window.nexus.installerUninstall();
                  setUninstalled(true);
                } catch (err) {
                  setErrorMsg(err instanceof Error ? err.message : 'Falha ao desinstalar.');
                }
              }}
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Desinstalar</span>
            </Button>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[color:var(--nx-bg-canvas)] text-[color:var(--nx-text-primary)] p-6 flex flex-col justify-between gap-4">
      <div className="space-y-4">
        {/* Cabeçalho */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-[var(--nx-radius-lg)] bg-[color:var(--nx-accent)] text-[color:var(--nx-accent-contrast)] font-bold text-base flex items-center justify-center">
              AN
            </div>
            <div>
              <h1 className="text-base font-semibold">AStrians Nexus — Assistente de Instalação</h1>
              <p className="text-xs text-[color:var(--nx-text-muted)]">
                Versão {info?.appVersion ?? '0.1.0-mvp'} • Instalação Gráfica Automática
              </p>
            </div>
          </div>
          <Badge tone={info?.compatible ? 'success' : 'neutral'}>
            Passo {step} de 4
          </Badge>
        </header>

        {/* Corpo */}
        <section className="nx-surface p-5 space-y-4">
          {step === 1 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Monitor className="w-4 h-4 text-[color:var(--nx-accent)]" aria-hidden="true" />
                <h2>1. Identificação Automática & Compatibilidade</h2>
              </div>

              {info ? (
                <>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="nx-subtle p-2.5">
                      <div className="text-[color:var(--nx-text-muted)]">Sistema Operativo</div>
                      <div className="font-medium mt-0.5">{info.osLabel}</div>
                    </div>
                    <div className="nx-subtle p-2.5">
                      <div className="text-[color:var(--nx-text-muted)]">Versão / Arquitetura</div>
                      <div className="font-medium mt-0.5">{info.osDetail} • {info.arch}</div>
                    </div>
                    <div className="nx-subtle p-2.5">
                      <div className="text-[color:var(--nx-text-muted)]">Memória RAM</div>
                      <div className="font-medium mt-0.5">{info.ramGb} GB</div>
                    </div>
                    <div className="nx-subtle p-2.5">
                      <div className="text-[color:var(--nx-text-muted)]">Disco Livre</div>
                      <div className="font-medium mt-0.5">
                        {info.freeDiskGb !== null ? `${info.freeDiskGb} GB` : 'Verificado'}
                      </div>
                    </div>
                  </div>

                  <ul className="space-y-1 text-xs text-[color:var(--nx-text-secondary)]">
                    {info.compatibilityNotes.map((note, idx) => (
                      <li key={idx} className="flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[color:var(--nx-success)] shrink-0" aria-hidden="true" />
                        <span>{note}</span>
                      </li>
                    ))}
                  </ul>

                  <Notice tone={info.compatible ? 'success' : 'error'}>
                    {info.compatible
                      ? `Sistema 100% compatível com ${info.osLabel}. Clique em Seguinte para instalar.`
                      : 'Incompatibilidade detetada. Verifique os requisitos acima.'}
                  </Notice>
                </>
              ) : (
                <p className="text-xs text-[color:var(--nx-text-muted)]">A analisar hardware e sistema operativo...</p>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <HardDrive className="w-4 h-4 text-[color:var(--nx-accent)]" aria-hidden="true" />
                <h2>2. Pasta de Destino & Atalhos</h2>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="nx-install-dir" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block">
                  Instalar aplicação na pasta
                </label>
                <div className="flex gap-2">
                  <input
                    id="nx-install-dir"
                    type="text"
                    value={targetDir}
                    onChange={(e) => setTargetDir(e.target.value)}
                    className="nx-input flex-1 text-xs font-mono"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const picked = await window.nexus.installerChooseDir(targetDir);
                      if (picked) setTargetDir(picked);
                    }}
                  >
                    <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Procurar...</span>
                  </Button>
                </div>
              </div>

              <div className="space-y-2 text-xs pt-1">
                <label htmlFor="nx-sc-menu" className="flex items-center gap-2 cursor-pointer">
                  <input
                    id="nx-sc-menu"
                    type="checkbox"
                    checked={startMenuShortcut}
                    onChange={(e) => setStartMenuShortcut(e.target.checked)}
                  />
                  <span>Criar atalho no Menu Iniciar / Aplicações</span>
                </label>
                <label htmlFor="nx-sc-desk" className="flex items-center gap-2 cursor-pointer">
                  <input
                    id="nx-sc-desk"
                    type="checkbox"
                    checked={desktopShortcut}
                    onChange={(e) => setDesktopShortcut(e.target.checked)}
                  />
                  <span>Criar atalho no Ambiente de Trabalho</span>
                </label>
                {info?.platform === 'win32' && (
                  <label htmlFor="nx-sc-reg" className="flex items-center gap-2 cursor-pointer">
                    <input
                      id="nx-sc-reg"
                      type="checkbox"
                      checked={registerApp}
                      onChange={(e) => setRegisterApp(e.target.checked)}
                    />
                    <span>Registar em Aplicações Instaladas (Windows 10/11)</span>
                  </label>
                )}
              </div>
              {errorMsg && <Notice tone="error">{errorMsg}</Notice>}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 py-4">
              <div className="text-sm font-semibold">A instalar o AStrians Nexus...</div>
              <div className="text-xs text-[color:var(--nx-text-secondary)]">{progress.message}</div>
              <div className="w-full h-3 rounded-full overflow-hidden nx-subtle">
                <div
                  className="h-full bg-[color:var(--nx-accent)] transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(4, progress.percent))}%` }}
                />
              </div>
              <div className="text-xs text-right font-mono text-[color:var(--nx-text-muted)]">{progress.percent}%</div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4 py-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[color:var(--nx-success)]">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                <h2>Instalação Concluída com Sucesso!</h2>
              </div>
              <p className="text-xs text-[color:var(--nx-text-secondary)]">
                {result?.message ?? 'O AStrians Nexus foi instalado neste computador.'}
              </p>
              <label htmlFor="nx-launch-now" className="flex items-center gap-2 text-xs cursor-pointer pt-1">
                <input
                  id="nx-launch-now"
                  type="checkbox"
                  checked={launchAfter}
                  onChange={(e) => setLaunchAfter(e.target.checked)}
                />
                <span>Abrir o AStrians Nexus ao concluir</span>
              </label>
            </div>
          )}
        </section>
      </div>

      {/* Rodapé */}
      <footer className="flex items-center justify-between gap-2">
        <Button
          variant="secondary"
          disabled={step === 3}
          onClick={() => {
            if (step === 2) {
              setStep(1);
            } else {
              void window.nexus.installerClose();
            }
          }}
        >
          {step === 2 ? 'Voltar' : 'Cancelar'}
        </Button>

        {step === 1 && (
          <Button
            variant="primary"
            disabled={!info?.compatible}
            onClick={() => setStep(2)}
          >
            Seguinte
          </Button>
        )}

        {step === 2 && (
          <Button
            variant="primary"
            disabled={!targetDir.trim()}
            onClick={async () => {
              setErrorMsg(null);
              setStep(3);
              try {
                const res = await window.nexus.installerRun({
                  targetDir,
                  desktopShortcut,
                  startMenuShortcut,
                  registerApp,
                });
                setResult(res);
                setStep(4);
              } catch (err) {
                setErrorMsg(err instanceof Error ? err.message : 'Falha durante a instalação.');
                setStep(2);
              }
            }}
          >
            Instalar Agora
          </Button>
        )}

        {step === 4 && (
          <Button
            variant="primary"
            onClick={() => {
              if (launchAfter && result?.executablePath) {
                void window.nexus.installerLaunch(result.executablePath);
              } else {
                void window.nexus.installerClose();
              }
            }}
          >
            Concluir
          </Button>
        )}
      </footer>
    </main>
  );
};
