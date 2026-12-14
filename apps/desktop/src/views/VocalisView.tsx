import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, GraduationCap, MessageSquare, Mic, Sparkles, Square, Volume2 } from 'lucide-react';
import type { AIResponse, VoiceGenerationRecord } from '@nexus/contracts';
import { Badge, Button, MeterBar, PageHeader, useToast } from '../components/ui/index.js';
import { RadialGauge } from '../components/charts/RadialGauge.js';
import { formatDate } from '../lib/format.js';

const VOCALIS_EXERCISES = [
  { id: 1, title: 'Simulador de Conflitos e Membros Passivos', category: 'Comunicação Interpessoal' },
  { id: 2, title: 'Laboratório de Comunicação Não-Violenta (CNV)', category: 'Comunicação Interpessoal' },
  { id: 3, title: 'Feedback Difícil 1-on-1 (Modelo SBI)', category: 'Liderança' },
  { id: 4, title: 'Simulador de Perguntas Difíceis e Banca Hostil', category: 'Oratória & Defesa' },
  { id: 5, title: 'Elevator Pitch de Projetos (45s)', category: 'Oratória & Defesa' },
  { id: 6, title: 'Storytelling Executivo (Problema -> Solução -> Impacto)', category: 'Oratória & Defesa' },
  { id: 7, title: 'Pirâmide de Minto (Estruturação Lógica)', category: 'Liderança & Debate' },
  { id: 8, title: 'Negociação Baseada em Interesses (Harvard)', category: 'Negociação' },
  { id: 10, title: 'Gestão de Crises e Comunicação Pública', category: 'Liderança & Debate' },
  { id: 13, title: 'Entrevista Comportamental (STAR)', category: 'Carreira' },
];

const FILLER_REGEX = /\b(éé+|eh+|ah+|hum+|tipo|assim|né|então|basicamente|digamos|pronto)\b/gi;
const EQ_BARS = [0.4, 0.7, 0.55, 0.9, 1, 0.85, 0.65, 0.95, 0.8, 0.6, 0.9, 0.7, 0.5, 0.75, 0.6, 0.45];

interface VocalisProps {
  persistedCompletedIds?: number[];
  onCompletedChange?: (ids: number[]) => void;
}

export const VocalisView: React.FC<VocalisProps> = ({ persistedCompletedIds, onCompletedChange }) => {
  const { toast } = useToast();
  const [selectedId, setSelectedId] = useState(1);
  const [responseText, setResponseText] = useState('');
  const [evaluating, setEvaluating] = useState(false);
  const [feedback, setFeedback] = useState<AIResponse | null>(null);
  const [voices, setVoices] = useState<VoiceGenerationRecord[]>([]);
  const [completedIds, setCompletedIds] = useState<number[]>(persistedCompletedIds ?? []);

  useEffect(() => {
    if (persistedCompletedIds) setCompletedIds(persistedCompletedIds);
  }, [persistedCompletedIds]);

  const [recording, setRecording] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedBlobUrl, setRecordedBlobUrl] = useState<string | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [synthBusy, setSynthBusy] = useState(false);
  const [synthAudioUrl, setSynthAudioUrl] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    void window.nexus.voiceList().then(setVoices).catch(() => setVoices([]));
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  const fluencyMetrics = useMemo(() => {
    const words = responseText.trim().split(/\s+/).filter(Boolean);
    const fillers = responseText.match(FILLER_REGEX) ?? [];
    const secs = Math.max(recordSeconds, Math.round((words.length / 130) * 60) || 1);
    const wpm = words.length > 0 ? Math.round((words.length / secs) * 60) : 0;
    const fillerRatio = words.length > 0 ? fillers.length / words.length : 0;
    const hasStructure = /\b(porque|portanto|primeiro|segundo|resultado|exemplo|solução|impacto|situação|ação)\b/i.test(
      responseText
    );
    let score = 0;
    if (words.length > 0) {
      const lengthPts = Math.min(35, words.length >= 30 ? 35 : Math.round((words.length / 30) * 35));
      const pacePts = wpm >= 95 && wpm <= 165 ? 25 : wpm > 0 ? 15 : 0;
      const fillerPts = fillerRatio <= 0.03 ? 25 : fillerRatio <= 0.08 ? 15 : 5;
      const structPts = hasStructure ? 15 : 5;
      score = Math.min(100, lengthPts + pacePts + fillerPts + structPts);
    }
    return {
      wordCount: words.length,
      fillerCount: fillers.length,
      uniqueFillers: Array.from(new Set(fillers.map((f) => f.toLowerCase()))),
      wpm,
      hasStructure,
      score,
    };
  }, [responseText, recordSeconds]);

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      setRecording(false);
      setAudioLevel(0);
      return;
    }

    setRecordSeconds(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setAudioLevel(Math.min(100, Math.round((avg / 128) * 100)));
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);

      const chunks: Blob[] = [];
      const mr = new MediaRecorder(stream);
      recorderRef.current = mr;
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunks, { type: 'audio/webm' });
        setRecordedBlob(blob);
        setRecordedBlobUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
        void ctx.close();
      };
      mr.start();
      setRecording(true);
    } catch (err) {
      toast({
        tone: 'error',
        text:
          err instanceof Error
            ? `Microfone indisponível (${err.message}). Pode continuar a escrever a sua resposta abaixo.`
            : 'Microfone indisponível neste dispositivo.',
      });
    }
  };

  const speakFeedback = (text: string) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'pt-PT';
      window.speechSynthesis.speak(utter);
    }
  };

  const handleTranscribeRecording = async () => {
    if (!recordedBlob || transcribing) return;
    setTranscribing(true);
    try {
      const buf = await recordedBlob.arrayBuffer();
      let bin = '';
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]!);
      }
      const audioBase64 = btoa(bin);
      const res = await window.nexus.vocalisTranscribe({
        audioBase64,
        mimeType: recordedBlob.type || 'audio/webm',
        language: 'pt',
      });
      if (res.ok && res.text) {
        setResponseText((prev) => (prev.trim() ? `${prev.trim()}\n${res.text}` : res.text!));
      } else {
        toast({ tone: 'error', text: res.error ?? 'Transcrição automática indisponível no Python local.' });
      }
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao transcrever gravação.' });
    } finally {
      setTranscribing(false);
    }
  };

  const toggleLiveDictation = () => {
    if (dictating) {
      recognitionRef.current?.stop();
      setDictating(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      toast({ tone: 'error', text: 'Ditado em direto (Web Speech API) indisponível neste runtime; grave o áudio ou escreva abaixo.' });
      return;
    }
    const rec = new SR();
    rec.lang = 'pt-PT';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const parts: string[] = [];
      for (let i = 0; i < ev.results.length; i++) {
        const t = ev.results[i]?.[0]?.transcript?.trim();
        if (t) parts.push(t);
      }
      if (parts.length > 0) {
        setResponseText(parts.join(' '));
      }
    };
    rec.onerror = () => setDictating(false);
    rec.onend = () => setDictating(false);
    recognitionRef.current = rec;
    rec.start();
    setDictating(true);
  };

  const handleSynthesizeFeedbackVoice = async (text: string) => {
    if (synthBusy || voices.length === 0) return;
    setSynthBusy(true);
    try {
      const refVoice = voices[0]!;
      const res = await window.nexus.voiceSynthesize({
        engine: refVoice.engine,
        voiceName: refVoice.voiceName,
        text: text.slice(0, 600),
        samplePath: refVoice.filePath,
      });
      if (res.ok && res.record) {
        const audio = await window.nexus.voiceReadAudio(res.record.id);
        if (audio.ok && audio.dataUrl) {
          setSynthAudioUrl(audio.dataUrl);
        }
      } else {
        toast({ tone: 'error', text: res.error ?? 'Falha ao gerar áudio pelo Estúdio de Voz.' });
      }
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Erro ao gerar voz do feedback.' });
    } finally {
      setSynthBusy(false);
    }
  };

  const selected = VOCALIS_EXERCISES.find((e) => e.id === selectedId) ?? VOCALIS_EXERCISES[0]!;

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!responseText.trim() || evaluating) return;
    setEvaluating(true);
    try {
      const res = await window.nexus.askAI({
        prompt: `Exercício: ${selected.title}\nVícios de linguagem detetados: ${fluencyMetrics.fillerCount}\nPalavras: ${fluencyMetrics.wordCount}\nResposta do utilizador:\n${responseText}`,
        systemInstruction:
          'És o tutor Vocalis AI. Avalia clareza, assertividade e estrutura em Português Europeu. Dá 2 pontos fortes e 2 melhorias práticas.',
      });
      setFeedback(res);
      setCompletedIds((prev) => {
        if (prev.includes(selected.id)) return prev;
        const next = [...prev, selected.id];
        onCompletedChange?.(next);
        return next;
      });
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Erro ao avaliar resposta com o AI Gateway.' });
    } finally {
      setEvaluating(false);
    }
  };

  const downloadCertificate = () => {
    const html = `<!doctype html><html lang="pt"><meta charset="utf-8"><title>Certificado Vocalis AI</title><body style="font-family:Georgia,serif;text-align:center;padding:4rem;background:#f3f2ee;color:#111216"><div style="border:4px double #c43c0b;padding:3rem;background:#fff;max-width:720px;margin:auto"><h1>Certificado de Prática — Vocalis AI</h1><p>AStrians Nexus • Workspace de Oratória & Liderança</p><p>Exercícios avaliados nesta sessão: <strong>${completedIds.length} / ${VOCALIS_EXERCISES.length}</strong></p><p>Emitido em ${formatDate(new Date())}</p></div></body></html>`;
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'certificado-vocalis-ai.html';
    a.click();
    URL.revokeObjectURL(url);
  };

  const scoreTone = fluencyMetrics.score >= 70 ? 'success' : fluencyMetrics.score >= 40 ? 'warning' : 'danger';

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Oratória Executiva & Análise Acústica"
        icon={<GraduationCap className="w-4 h-4" />}
        title="Vocalis AI — Treino de Oratória & Fluência"
        description="Simulador interativo com gravação de voz, detetor de vícios de linguagem, avaliação pelo AI Gateway e certificado."
        actions={
          <div className="flex items-center gap-2">
            <Badge tone="neutral">
              Progresso: {completedIds.length}/{VOCALIS_EXERCISES.length}
            </Badge>
            {completedIds.length > 0 && (
              <Button size="sm" variant="secondary" onClick={downloadCertificate}>
                <Award className="w-3.5 h-3.5 text-[color:var(--nx-accent-fg)]" aria-hidden="true" />
                <span>Certificado</span>
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-[20rem_minmax(0,1fr)] gap-4 items-start">
        <nav className="nx-surface p-3 space-y-1.5 max-h-[38rem] overflow-y-auto" aria-label="Cenários de treino">
          <div className="px-2.5 py-1.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="nx-kicker">Cenários de Treino</span>
              <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--nx-text-muted)' }}>
                {completedIds.length}/{VOCALIS_EXERCISES.length}
              </span>
            </div>
            <MeterBar
              value={(completedIds.length / VOCALIS_EXERCISES.length) * 100}
              tone="accent"
              label="Progresso dos cenários Vocalis"
            />
          </div>
          {VOCALIS_EXERCISES.map((ex) => {
            const active = selectedId === ex.id;
            const done = completedIds.includes(ex.id);
            return (
              <button
                key={ex.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedId(ex.id);
                  setFeedback(null);
                }}
                style={{
                  backgroundColor: active ? 'var(--nx-accent-soft)' : 'transparent',
                  borderColor: active ? 'rgba(196, 60, 11, 0.24)' : 'transparent',
                }}
                className={`w-full text-left px-3 py-2.5 rounded-[var(--nx-radius-md)] border text-xs transition-colors ${
                  active ? 'font-medium text-[color:var(--nx-text)]' : 'text-[color:var(--nx-text-secondary)] nx-hover-row'
                }`}
              >
                <div className="font-medium flex items-center justify-between gap-2">
                  <span className="truncate">{ex.title}</span>
                  {done && <Badge tone="success">OK</Badge>}
                </div>
                <div className="text-[11px] text-[color:var(--nx-text-muted)] mt-0.5">{ex.category}</div>
              </button>
            );
          })}
        </nav>

        <form onSubmit={handleEvaluate} className="nx-raised p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--nx-border)' }}>
            <div className="text-base font-semibold nx-display flex items-center gap-2.5 text-[color:var(--nx-text)]">
              <MessageSquare className="w-4 h-4 text-[color:var(--nx-accent-fg)] shrink-0" aria-hidden="true" />
              <span>{selected.title}</span>
            </div>
            <Button
              type="button"
              size="sm"
              variant={recording ? 'danger' : 'secondary'}
              onClick={() => void toggleRecording()}
            >
              {recording ? <Square className="w-3.5 h-3.5" aria-hidden="true" /> : <Mic className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{recording ? `Parar (${recordSeconds}s)` : 'Gravar Áudio'}</span>
            </Button>
          </div>

          {recording && (
            <div className="nx-subtle p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="nx-kicker">Captação Acústica em Direto</span>
                <span className="font-mono text-xs tabular-nums" style={{ color: 'var(--nx-accent-fg)' }}>
                  {recordSeconds}s • {audioLevel}%
                </span>
              </div>
              <div className="flex items-end gap-1.5 h-10" aria-hidden="true">
                {EQ_BARS.map((weight, idx) => {
                  const h = Math.max(4, Math.round((audioLevel / 100) * 36 * weight));
                  return (
                    <span
                      key={idx}
                      className="flex-1 rounded-full transition-[height] duration-75"
                      style={{
                        height: `${h}px`,
                        backgroundColor: audioLevel > 75 ? 'var(--nx-warning)' : 'var(--nx-accent-fg)',
                      }}
                    />
                  );
                })}
              </div>
              <MeterBar value={audioLevel} tone="accent" label="Volume de entrada do microfone" />
            </div>
          )}

          {recordedBlobUrl && !recording && (
            <div className="nx-subtle p-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium text-[color:var(--nx-text-secondary)]">Ensaio gravado ({recordSeconds}s):</span>
              <div className="flex flex-wrap items-center gap-2">
                <audio controls src={recordedBlobUrl} className="h-8 max-w-full" />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={transcribing}
                  onClick={() => void handleTranscribeRecording()}
                >
                  Transcrever Áudio
                </Button>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="nx-vocalis-response" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1.5">
              Resposta / transcrição do discurso para avaliação
            </label>
            <textarea
              id="nx-vocalis-response"
              rows={5}
              value={responseText}
              onChange={(e) => setResponseText(e.target.value)}
              placeholder="Escreva ou cole aqui o seu argumento para deteção automática de vícios de linguagem e avaliação por IA..."
              className="nx-input"
            />
          </div>

          {/* Fluency Telemetry Bento */}
          <div className="nx-subtle p-4 grid grid-cols-1 sm:grid-cols-[auto_minmax(0,1fr)] gap-4 items-center text-xs tabular-nums">
            <RadialGauge
              value={fluencyMetrics.score}
              size={72}
              strokeWidth={6}
              tone={scoreTone}
              label="Pontuação prática local do discurso"
              centerLabel={
                <div className="leading-none">
                  <div className="nx-kpi text-lg font-semibold">{fluencyMetrics.score}</div>
                  <div className="text-[9px] font-mono" style={{ color: 'var(--nx-text-muted)' }}>/100</div>
                </div>
              }
            />
            <div className="space-y-2.5 min-w-0">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <span className="nx-kicker block">Palavras</span>
                  <strong className="font-mono text-sm">{fluencyMetrics.wordCount}</strong>
                </div>
                <div>
                  <span className="nx-kicker block">Ritmo</span>
                  <strong className="font-mono text-sm">{fluencyMetrics.wpm} ppm</strong>
                </div>
                <div>
                  <span className="nx-kicker block">Vícios</span>
                  <strong
                    className="font-mono text-sm"
                    style={{ color: fluencyMetrics.fillerCount > 2 ? 'var(--nx-warning)' : 'var(--nx-success)' }}
                  >
                    {fluencyMetrics.fillerCount}
                  </strong>
                </div>
              </div>
              <MeterBar
                value={fluencyMetrics.score}
                tone={scoreTone}
                label="Pontuação prática local do discurso"
              />
              <div className="text-[11px]" style={{ color: 'var(--nx-text-muted)' }}>
                {fluencyMetrics.hasStructure ? 'Estrutura lógica detetada' : 'Dica: adicione conectores (porque, resultado, impacto)'}
                {fluencyMetrics.uniqueFillers.length > 0 && ` • Detetados: ${fluencyMetrics.uniqueFillers.join(', ')}`}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[color:var(--nx-text-muted)]">
              {voices.length > 0 ? `${voices.length} perfil(is) de voz ligados` : 'Avaliação em Português Europeu'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={toggleLiveDictation}>
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{dictating ? 'Parar Ditado' : 'Ditado em Direto'}</span>
              </Button>
              <Button type="submit" variant="primary" loading={evaluating} disabled={!responseText.trim()}>
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>{evaluating ? 'A avaliar...' : 'Avaliar Resposta'}</span>
              </Button>
            </div>
          </div>

          {feedback && (
            <div className="nx-ai-workbench p-4 text-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone="accent">Motor: {feedback.providerUsed}</Badge>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => speakFeedback(feedback.text)}>
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Ouvir Feedback (TTS)</span>
                  </Button>
                  {voices.length > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={synthBusy}
                      onClick={() => void handleSynthesizeFeedbackVoice(feedback.text)}
                    >
                      <span>Gerar c/ Voz Estúdio</span>
                    </Button>
                  )}
                </div>
              </div>
              {synthAudioUrl && <audio controls src={synthAudioUrl} className="w-full h-8" />}
              <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[color:var(--nx-text)]">
                {feedback.text}
              </pre>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
