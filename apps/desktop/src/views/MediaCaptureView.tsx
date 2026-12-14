import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  FileAudio,
  FileText,
  Film,
  FolderOpen,
  Globe,
  Image,
  Link2,
  Merge,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  MediaAudioFormat,
  MediaCaptureDownloadOptions,
  MediaCaptureRecord,
  TaskRecord,
} from '@nexus/contracts';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  MeterBar,
  PageHeader,
  Panel,
  useToast,
} from '../components/ui/index.js';

type FfmpegPostMode = 'none' | MediaAudioFormat | 'remux-mp4';

function isCanceledMessage(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  return (
    name === 'MediaCaptureCanceledError' ||
    name === 'AbortError' ||
    msg.toLowerCase().includes('cancelad')
  );
}

function parseTaskTimestamp(task: TaskRecord): number {
  const raw = task.updatedAt || task.createdAt || '';
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

function pickNewestMediaTask(tasks: TaskRecord[]): TaskRecord | null {
  let newest: TaskRecord | null = null;
  let newestTs = -1;
  for (const t of tasks) {
    if (t.moduleId !== 'media-capture') continue;
    const ts = parseTaskTimestamp(t);
    if (!newest || ts > newestTs) {
      newest = t;
      newestTs = ts;
    }
  }
  return newest;
}

export const MediaCaptureView: React.FC = () => {
  const { toast } = useToast();
  const [captures, setCaptures] = useState<MediaCaptureRecord[]>([]);
  const [ffmpegOk, setFfmpegOk] = useState<boolean>(false);
  const [directUrl, setDirectUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [activeTask, setActiveTask] = useState<TaskRecord | null>(null);
  const [ffmpegMode, setFfmpegMode] = useState<FfmpegPostMode>('none');
  const [ffmpegBusyId, setFfmpegBusyId] = useState<string | null>(null);
  const [mergeVideoPath, setMergeVideoPath] = useState('');
  const [mergeAudioPath, setMergeAudioPath] = useState('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const mountedRef = useRef(true);
  const taskEventSeqRef = useRef(0);

  const loadAll = useCallback(async (preserveNotice = false) => {
    const seqAtStart = taskEventSeqRef.current;
    const [listRes, ffRes, tasksRes] = await Promise.allSettled([
      window.nexus.mediaList(),
      window.nexus.mediaFfmpegStatus(),
      window.nexus.getTasks(),
    ]);
    if (!mountedRef.current) return;

    if (listRes.status === 'fulfilled') {
      setCaptures(listRes.value);
    } else if (!preserveNotice) {
      toast({
        tone: 'warning',
        text:
          listRes.reason instanceof Error
            ? listRes.reason.message
            : 'Não foi possível carregar o histórico de capturas.',
      });
    }

    if (ffRes.status === 'fulfilled') {
      setFfmpegOk(ffRes.value);
    }

    if (tasksRes.status === 'fulfilled' && taskEventSeqRef.current === seqAtStart) {
      const newestMediaTask = pickNewestMediaTask(tasksRes.value as TaskRecord[]);
      if (newestMediaTask?.status === 'running') {
        setActiveTask((prev) =>
          prev && prev.id === newestMediaTask.id && prev.status !== 'running' ? prev : newestMediaTask
        );
      } else if (newestMediaTask) {
        setActiveTask((prev) =>
          prev && prev.id === newestMediaTask.id && prev.status === 'running' ? newestMediaTask : prev
        );
      }
    }
  }, [toast]);

  useEffect(() => {
    mountedRef.current = true;
    void loadAll(false);
    const unsub = window.nexus.onTaskUpdated((task) => {
      if (task.moduleId !== 'media-capture' || !mountedRef.current) return;
      taskEventSeqRef.current += 1;
      setActiveTask(task);
      if (task.status !== 'running') {
        setBusy(false);
        setCanceling(false);
        if (task.status === 'completed') {
          void window.nexus
            .mediaList()
            .then((list) => {
              if (mountedRef.current) setCaptures(list);
            })
            .catch(() => {
              // ignore refresh error
            });
        }
      }
    });
    return () => {
      mountedRef.current = false;
      unsub();
    };
  }, [loadAll]);

  const isBusy = busy || activeTask?.status === 'running';

  const buildDownloadOptions = (): MediaCaptureDownloadOptions | undefined => {
    if (!ffmpegOk || ffmpegMode === 'none') return undefined;
    if (ffmpegMode === 'remux-mp4') return { remuxToMp4: true };
    return { extractAudio: ffmpegMode };
  };

  const handleOpenBrowser = async () => {
    try {
      await window.nexus.mediaOpenBrowser('https://www.facebook.com');
      toast({
        tone: 'info',
        text: 'Janela isolada aberta com partição de sessão própria e proteção reforçada.',
      });
    } catch (err) {
      toast({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Falha ao abrir janela isolada.',
      });
    }
  };

  const handleCancel = async () => {
    setCanceling(true);
    toast({ tone: 'warning', text: 'A cancelar captura/processamento em curso...' });
    try {
      const res = await window.nexus.mediaCancel();
      if (!res.canceled && mountedRef.current) {
        setCanceling(false);
        if (!busy && activeTask?.status === 'running') {
          setActiveTask((prev) =>
            prev && prev.status === 'running'
              ? { ...prev, status: 'canceled', message: 'Operação já não se encontrava ativa.' }
              : prev
          );
          toast({ tone: 'info', text: 'Nenhuma captura ativa em curso; estado atualizado.' });
        }
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setCanceling(false);
      toast({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível cancelar a operação.',
      });
    }
  };

  const handleCapture = async () => {
    setBusy(true);
    try {
      const res = await window.nexus.mediaCapturePage(buildDownloadOptions());
      if (!mountedRef.current) return;
      if (res.ok) {
        toast({
          tone: 'success',
          text: 'Publicação capturada em resolução máxima e registada no SQLite.',
        });
        await loadAll(true);
      } else if (res.canceled) {
        toast({
          tone: 'warning',
          text: res.error ?? 'Captura cancelada pelo utilizador.',
        });
      } else {
        toast({ tone: 'warning', text: res.error ?? 'Não foi possível capturar a página aberta.' });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      if (isCanceledMessage(err)) {
        toast({ tone: 'warning', text: 'Captura cancelada pelo utilizador.' });
      } else {
        toast({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Erro ao extrair conteúdo.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
        setCanceling(false);
      }
    }
  };

  const handleDirectDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directUrl.trim() || isBusy) return;
    setBusy(true);
    try {
      const rec = await window.nexus.mediaDownloadUrl(directUrl.trim(), buildDownloadOptions());
      if (!mountedRef.current) return;
      setDirectUrl('');
      toast({
        tone: 'success',
        text: `Extração direta concluída (${rec.imageCount} img, ${rec.videoCount} vid) em ${rec.destinationDir}.`,
      });
      await loadAll(true);
    } catch (err) {
      if (!mountedRef.current) return;
      if (isCanceledMessage(err)) {
        toast({ tone: 'warning', text: 'Captura cancelada pelo utilizador.' });
      } else {
        toast({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Não foi possível descarregar diretamente desta URL.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
        setCanceling(false);
      }
    }
  };

  const handleExtractAudio = async (capture: MediaCaptureRecord) => {
    if (!ffmpegOk || isBusy || ffmpegBusyId !== null) return;
    const format: MediaAudioFormat =
      ffmpegMode === 'mp3' || ffmpegMode === 'm4a' || ffmpegMode === 'wav' ? ffmpegMode : 'mp3';
    setBusy(true);
    setFfmpegBusyId(capture.id);
    try {
      const res = await window.nexus.mediaExtractAudio(capture.destinationDir, format);
      if (!mountedRef.current) return;
      toast({
        tone: 'success',
        text: `Áudio ${res.format.toUpperCase()} extraído em ${res.outputPath}.`,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (isCanceledMessage(err)) {
        toast({ tone: 'warning', text: 'Extração de áudio cancelada pelo utilizador.' });
      } else {
        toast({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Erro ao extrair áudio com FFmpeg.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setFfmpegBusyId(null);
        setBusy(false);
        setCanceling(false);
      }
    }
  };

  const handleMergeStreams = async () => {
    if (!ffmpegOk || isBusy || !mergeVideoPath || !mergeAudioPath) return;
    setBusy(true);
    try {
      const res = await window.nexus.mediaMergeStreams(mergeVideoPath, mergeAudioPath);
      if (!mountedRef.current) return;
      toast({
        tone: 'success',
        text: `Vídeo e áudio fundidos com sucesso em ${res.outputPath}.`,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (isCanceledMessage(err)) {
        toast({ tone: 'warning', text: 'Fusão de fluxos cancelada pelo utilizador.' });
      } else {
        toast({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Erro ao fundir vídeo e áudio com FFmpeg.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
        setCanceling(false);
      }
    }
  };

  const handleExportReport = async () => {
    try {
      const filePath = await window.nexus.mediaExportReport();
      toast({ tone: 'success', text: `Relatório forense HTML gerado em ${filePath}` });
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Erro ao gerar relatório.' });
    }
  };

  const taskTone =
    activeTask?.status === 'failed'
      ? 'danger'
      : activeTask?.status === 'canceled'
        ? 'warning'
        : activeTask?.status === 'completed'
          ? 'success'
          : 'accent';

  const taskStatusLabel =
    activeTask?.status === 'running'
      ? 'Em curso'
      : activeTask?.status === 'completed'
        ? 'Concluído'
        : activeTask?.status === 'canceled'
          ? 'Cancelado'
          : 'Falhou';

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Captura Forense & Processamento A/V"
        icon={<Camera className="w-4 h-4" />}
        title="Media Capture (CAPFACE Isolado)"
        description="Navegador isolado com partição própria, extração direta de URLs, organização em resolução original e muxing FFmpeg."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={ffmpegOk ? 'success' : 'neutral'}>
              FFmpeg no sistema: {ffmpegOk ? 'Disponível' : 'Não instalado'}
            </Badge>
            <Button variant="secondary" size="sm" onClick={() => void handleExportReport()}>
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Relatório HTML</span>
            </Button>
          </div>
        }
      />

      {/* Dual-Column Acquisition Pods */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="nx-raised p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <div className="nx-kicker">Sessão Sandboxed</div>
            <h2 className="text-sm font-semibold nx-display">Navegador Isolado CAPFACE</h2>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--nx-text-secondary)' }}>
              Partição efémera isolada da sua sessão principal para capturar imagens e fluxos de vídeo na resolução máxima.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="secondary" onClick={() => void handleOpenBrowser()}>
              <Globe className="w-4 h-4 text-[color:var(--nx-accent-fg)]" aria-hidden="true" />
              <span>Abrir Navegador Isolado</span>
            </Button>
            <Button variant="primary" loading={isBusy} onClick={() => void handleCapture()}>
              <Camera className="w-4 h-4" aria-hidden="true" />
              <span>{isBusy ? 'A extrair...' : 'Capturar Publicação Aberta'}</span>
            </Button>
            {isBusy && (
              <Button
                variant="danger"
                disabled={canceling}
                loading={canceling}
                aria-label="Cancelar captura de media em curso"
                onClick={() => void handleCancel()}
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{canceling ? 'A cancelar...' : 'Cancelar'}</span>
              </Button>
            )}
          </div>
        </div>

        <form onSubmit={handleDirectDownload} className="nx-raised p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <div className="nx-kicker">Aquisição Direta</div>
            <h2 className="text-sm font-semibold nx-display">Extração por URL Pública</h2>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--nx-text-secondary)' }}>
              Cole uma URL direta de imagem, vídeo ou publicação para descarregar e catalogar no SQLite local.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <label htmlFor="nx-media-direct-url" className="sr-only">
              URL pública direta de imagem, vídeo ou página web
            </label>
            <input
              id="nx-media-direct-url"
              value={directUrl}
              onChange={(e) => setDirectUrl(e.target.value)}
              placeholder="https://... (extração direta)"
              className="nx-input flex-1 min-w-0 font-mono text-xs"
            />
            <Button type="submit" variant="primary" loading={isBusy} disabled={!directUrl.trim()}>
              <Link2 className="w-4 h-4" aria-hidden="true" />
              <span>Descarregar URL</span>
            </Button>
          </div>
        </form>
      </div>

      {/* FFmpeg Post-Processing & Muxer Workbench */}
      <Panel
        title="Pós-Processamento FFmpeg & Fusão A/V"
        titleId="nx-media-ffmpeg-title"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="nx-media-ffmpeg-mode"
              className="text-xs font-medium text-[color:var(--nx-text-secondary)] shrink-0"
            >
              Modo pós-captura:
            </label>
            <select
              id="nx-media-ffmpeg-mode"
              aria-label="Modo de pós-processamento FFmpeg"
              value={ffmpegMode}
              disabled={!ffmpegOk || isBusy}
              onChange={(e) => setFfmpegMode(e.target.value as FfmpegPostMode)}
              className="nx-input py-1 w-auto text-xs"
            >
              <option value="none">Original (sem conversão)</option>
              <option value="mp3">Extrair áudio (MP3)</option>
              <option value="m4a">Extrair áudio (M4A/AAC)</option>
              <option value="wav">Extrair áudio (WAV)</option>
              <option value="remux-mp4">Remux / Unificar MP4</option>
            </select>
          </div>
        }
      >
        <div className="space-y-4">
          {!ffmpegOk && (
            <p className="text-xs text-[color:var(--nx-text-muted)]">
              Instale o ffmpeg no PATH do sistema para extrair áudio, remuxar ou fundir vídeo + áudio.
            </p>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr_auto] gap-2.5 items-center">
            <div className="flex items-center gap-2 min-w-0">
              <label htmlFor="nx-media-merge-video" className="sr-only">
                Ficheiro de vídeo para fusão FFmpeg
              </label>
              <input
                id="nx-media-merge-video"
                aria-label="Ficheiro de vídeo para fusão FFmpeg"
                readOnly
                value={mergeVideoPath}
                placeholder="Vídeo (.mp4 / .webm / .ts)"
                className="nx-input flex-1 min-w-0 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!ffmpegOk || isBusy}
                onClick={async () => {
                  try {
                    const p = await window.nexus.selectFile('Selecionar ficheiro de vídeo');
                    if (mountedRef.current && typeof p === 'string' && p) setMergeVideoPath(p);
                  } catch (err) {
                    if (!mountedRef.current) return;
                    toast({
                      tone: 'error',
                      text: err instanceof Error ? err.message : 'Erro ao selecionar ficheiro de vídeo.',
                    });
                  }
                }}
              >
                <Film className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Vídeo</span>
              </Button>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <label htmlFor="nx-media-merge-audio" className="sr-only">
                Ficheiro de áudio para fusão FFmpeg
              </label>
              <input
                id="nx-media-merge-audio"
                aria-label="Ficheiro de áudio para fusão FFmpeg"
                readOnly
                value={mergeAudioPath}
                placeholder="Áudio (.m4a / .mp3 / .wav)"
                className="nx-input flex-1 min-w-0 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!ffmpegOk || isBusy}
                onClick={async () => {
                  try {
                    const p = await window.nexus.selectFile('Selecionar ficheiro de áudio');
                    if (mountedRef.current && typeof p === 'string' && p) setMergeAudioPath(p);
                  } catch (err) {
                    if (!mountedRef.current) return;
                    toast({
                      tone: 'error',
                      text: err instanceof Error ? err.message : 'Erro ao selecionar ficheiro de áudio.',
                    });
                  }
                }}
              >
                <FileAudio className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Áudio</span>
              </Button>
            </div>

            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!ffmpegOk || isBusy || !mergeVideoPath || !mergeAudioPath}
              onClick={() => void handleMergeStreams()}
            >
              <Merge className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fundir Vídeo + Áudio</span>
            </Button>
          </div>

          {activeTask && (
            <div className="pt-3 border-t border-[color:var(--nx-border)] space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium truncate text-[color:var(--nx-text-primary)]">
                  {activeTask.title}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono tabular-nums text-[color:var(--nx-text-secondary)]">
                    {activeTask.progress}%
                  </span>
                  <Badge tone={taskTone}>{taskStatusLabel}</Badge>
                </div>
              </div>
              <MeterBar
                value={activeTask.progress}
                tone={taskTone}
                label={`Progresso de ${activeTask.title}`}
              />
              <div className="text-xs truncate text-[color:var(--nx-text-muted)]">
                {activeTask.message}
              </div>
            </div>
          )}
        </div>
      </Panel>

      <Panel
        title="Cofre de Capturas"
        titleId="nx-media-history-title"
        actions={
          <div className="flex items-center gap-2">
            <Badge tone="neutral">{captures.length} registo(s)</Badge>
            {captures.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setConfirmClearOpen(true)}>
                <Trash2 className="w-3.5 h-3.5" style={{ color: 'var(--nx-danger)' }} aria-hidden="true" />
                <span>Limpar Histórico</span>
              </Button>
            )}
          </div>
        }
        flush
      >
        {captures.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<Camera className="w-5 h-5" />}
              title="Nenhuma captura registada ainda"
              description="Cole uma URL pública acima ou abra o navegador isolado para capturar media em resolução máxima."
            />
          </div>
        ) : (
          <div className="divide-y divide-[color:var(--nx-border)]">
            {captures.map((c) => (
              <div key={c.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs nx-hover-row">
                <div className="min-w-0">
                  <div className="font-medium flex items-center gap-2 text-[color:var(--nx-text-primary)]">
                    <Image className="w-3.5 h-3.5 text-[color:var(--nx-accent-fg)] shrink-0" aria-hidden="true" />
                    <span className="truncate text-[13px]">{c.author}</span>
                  </div>
                  <div className="text-[color:var(--nx-text-muted)] font-mono truncate max-w-xl mt-0.5">
                    {c.destinationDir}
                  </div>
                </div>
                <div className="flex items-center gap-2 tabular-nums text-[color:var(--nx-text-secondary)] shrink-0">
                  <Badge tone="neutral" className="font-mono">
                    {c.imageCount} img • {c.videoCount} vid
                  </Badge>
                  {c.videoCount > 0 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!ffmpegOk || isBusy || ffmpegBusyId !== null}
                      loading={ffmpegBusyId === c.id}
                      onClick={() => void handleExtractAudio(c)}
                    >
                      <FileAudio className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Extrair Áudio</span>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      try {
                        await window.nexus.mediaOpenFolder(c.destinationDir);
                      } catch (err) {
                        if (!mountedRef.current) return;
                        toast({
                          tone: 'error',
                          text: err instanceof Error ? err.message : 'Erro ao abrir pasta da captura.',
                        });
                      }
                    }}
                  >
                    <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Pasta</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remover registo ${c.author}`}
                    onClick={async () => {
                      try {
                        await window.nexus.mediaDelete(c.id);
                        await loadAll(true);
                      } catch (err) {
                        if (!mountedRef.current) return;
                        toast({
                          tone: 'error',
                          text: err instanceof Error ? err.message : 'Erro ao remover registo de captura.',
                        });
                      }
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5" style={{ color: 'var(--nx-danger)' }} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <ConfirmDialog
        open={confirmClearOpen}
        danger
        title="Limpar histórico de capturas?"
        description="Remove os registos listados no SQLite. Os ficheiros já gravados nas pastas permanecem no disco."
        confirmLabel="Limpar registos"
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={async () => {
          setConfirmClearOpen(false);
          try {
            await window.nexus.mediaClear();
            await loadAll(true);
          } catch (err) {
            if (!mountedRef.current) return;
            toast({
              tone: 'error',
              text: err instanceof Error ? err.message : 'Erro ao limpar histórico de capturas.',
            });
          }
        }}
      />
    </div>
  );
};
