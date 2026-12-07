import React, { useEffect, useState } from 'react';
import { Mic, Play, Trash2, Volume2 } from 'lucide-react';
import type { VoiceEngine, VoiceEnvironmentStatus, VoiceGenerationRecord } from '@nexus/contracts';
import { Badge, Button, EmptyState, Notice, PageHeader, Panel } from '../components/ui/index.js';

export const VoiceStudioView: React.FC = () => {
  const [status, setStatus] = useState<{
    running: boolean;
    dependencies?: Record<string, boolean>;
    secrets?: Record<string, boolean>;
    error?: string;
  } | null>(null);
  const [envStatus, setEnvStatus] = useState<VoiceEnvironmentStatus | null>(null);
  const [venvBusy, setVenvBusy] = useState(false);
  const [history, setHistory] = useState<VoiceGenerationRecord[]>([]);
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [engine, setEngine] = useState<VoiceEngine>('f5');
  const [voiceName, setVoiceName] = useState('Minha Voz');
  const [samplePath, setSamplePath] = useState('');
  const [refText, setRefText] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const loadAll = async () => {
    const [st, list, env] = await Promise.all([
      window.nexus.voiceStatus(),
      window.nexus.voiceList(),
      window.nexus.voiceEnvStatus().catch(() => null),
    ]);
    setStatus(st);
    setHistory(list);
    setEnvStatus(env);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSynthesize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!samplePath || !text.trim() || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await window.nexus.voiceSynthesize({
        engine,
        voiceName,
        text,
        samplePath,
        refText,
      });
      if (res.ok && res.record) {
        setFeedback({ tone: 'success', text: `Áudio gerado: ${res.record.fileName}` });
        await loadAll();
      } else {
        setFeedback({ tone: 'error', text: res.error ?? 'Falha na síntese de voz.' });
      }
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Erro ao comunicar com o sidecar.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Estúdio de Voz IA (Sidecar Python)"
        description="Clonagem de voz isolada em loopback com token efémero e chaves do Cofre (F5-TTS, Coqui XTTS v2, ElevenLabs)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {envStatus && (
              <Badge tone={envStatus.venvReady ? 'success' : envStatus.pythonAvailable ? 'neutral' : 'danger'}>
                {envStatus.venvReady
                  ? 'venv Python isolada'
                  : envStatus.pythonAvailable
                    ? 'Python Sistema'
                    : 'Python ausente'}
              </Badge>
            )}
            {envStatus && !envStatus.venvReady && envStatus.pythonAvailable && (
              <Button
                size="sm"
                variant="secondary"
                loading={venvBusy}
                onClick={async () => {
                  setVenvBusy(true);
                  setFeedback(null);
                  try {
                    const res = await window.nexus.voiceSetupVenv();
                    setFeedback({
                      tone: res.ok ? 'success' : 'error',
                      text: res.ok
                        ? `Ambiente venv configurado em ${res.pythonPath}`
                        : (res.error ?? 'Falha ao configurar venv Python.'),
                    });
                    await loadAll();
                  } finally {
                    setVenvBusy(false);
                  }
                }}
              >
                Configurar Ambiente Python
              </Button>
            )}
            {status && (
              <Badge tone={status.running ? 'success' : 'danger'}>
                {status.running ? 'Sidecar ativo (127.0.0.1)' : `Indisponível: ${status.error ?? 'Offline'}`}
              </Badge>
            )}
          </div>
        }
      />

      {status?.dependencies && (
        <div className="flex flex-wrap gap-2">
          <Badge tone={status.dependencies.gradio_client ? 'success' : 'warning'}>
            gradio_client: {status.dependencies.gradio_client ? 'OK' : 'Em falta'}
          </Badge>
          <Badge tone={status.dependencies.elevenlabs ? 'success' : 'warning'}>
            elevenlabs: {status.dependencies.elevenlabs ? 'OK' : 'Em falta'}
          </Badge>
          <Badge tone={status.secrets?.elevenlabsConfigured ? 'success' : 'neutral'}>
            ELEVENLABS_API_KEY: {status.secrets?.elevenlabsConfigured ? 'Configurada' : 'Não configurada'}
          </Badge>
        </div>
      )}

      <form onSubmit={handleSynthesize} className="nx-surface p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="nx-voice-engine" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
              Motor de Síntese
            </label>
            <select
              id="nx-voice-engine"
              value={engine}
              onChange={(e) => setEngine(e.target.value as VoiceEngine)}
              className="nx-input"
            >
              <option value="f5">F5-TTS (Hugging Face Cloud)</option>
              <option value="xtts">Coqui XTTS v2 (Cloud)</option>
              <option value="elevenlabs">ElevenLabs Studio (API Key)</option>
            </select>
          </div>
          <div>
            <label htmlFor="nx-voice-name" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
              Nome do Perfil
            </label>
            <input
              id="nx-voice-name"
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
              className="nx-input"
            />
          </div>
          <div>
            <label htmlFor="nx-voice-sample" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
              Amostra de Voz (.wav / .mp3)
            </label>
            <div className="flex gap-2">
              <input
                id="nx-voice-sample"
                readOnly
                value={samplePath}
                placeholder="Selecionar ficheiro..."
                className="nx-input flex-1 font-mono text-xs"
              />
              <Button
                type="button"
                variant="secondary"
                onClick={async () => {
                  const file = await window.nexus.selectFile('Selecionar amostra de voz');
                  if (file) setSamplePath(file);
                }}
              >
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Escolher</span>
              </Button>
            </div>
          </div>
        </div>

        {engine === 'f5' && (
          <div>
            <label htmlFor="nx-voice-ref-text" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
              Texto falado na amostra (opcional, melhora F5-TTS)
            </label>
            <input
              id="nx-voice-ref-text"
              value={refText}
              onChange={(e) => setRefText(e.target.value)}
              className="nx-input"
            />
          </div>
        )}

        <div>
          <label htmlFor="nx-voice-text" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
            Texto para sintetizar
          </label>
          <textarea
            id="nx-voice-text"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Escreva o texto que pretende gerar com a voz..."
            className="nx-input"
          />
        </div>

        {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={!samplePath || !text.trim()}
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>{busy ? 'A sintetizar...' : 'Gerar Áudio'}</span>
          </Button>
        </div>
      </form>

      <Panel
        title="Histórico de Gerações"
        titleId="nx-voice-history-title"
        description="SQLite local + registos importados"
        actions={<Badge tone="neutral">{history.length} áudio(s)</Badge>}
      >
        {history.length === 0 ? (
          <EmptyState
            icon={<Volume2 className="w-5 h-5" />}
            title="Sem áudios registados ainda"
            description="Selecione uma amostra de voz e gere o primeiro áudio acima."
          />
        ) : (
          <div className="divide-y divide-[color:var(--nx-border)]">
            {history.map((item) => (
              <div key={item.id} className="py-3 space-y-2 text-xs first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium flex items-center gap-2 text-[color:var(--nx-text)]">
                      <span className="truncate">{item.fileName}</span>
                      <Badge tone="neutral">{item.engine}</Badge>
                    </div>
                    <div className="text-[color:var(--nx-text-muted)] truncate max-w-xl mt-0.5">
                      {item.textPreview}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="tabular-nums text-[color:var(--nx-text-secondary)]">
                      {(item.sizeBytes / 1024).toFixed(1)} KB
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        const res = await window.nexus.voiceReadAudio(item.id);
                        if (res.ok && res.dataUrl) {
                          setAudioUrls((prev) => ({ ...prev, [item.id]: res.dataUrl! }));
                        } else {
                          setFeedback({ tone: 'error', text: res.error ?? 'Não foi possível ler o áudio.' });
                        }
                      }}
                    >
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Ouvir</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Remover áudio ${item.fileName}`}
                      onClick={async () => {
                        await window.nexus.voiceDelete(item.id);
                        setAudioUrls((prev) => {
                          const next = { ...prev };
                          delete next[item.id];
                          return next;
                        });
                        await loadAll();
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[color:var(--nx-danger)]" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {audioUrls[item.id] && (
                  <audio controls src={audioUrls[item.id]} className="w-full h-8" />
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
};
