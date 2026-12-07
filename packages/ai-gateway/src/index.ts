import type { AIRequest, AIResponse } from '@nexus/contracts';

export interface AIGatewayConfig {
  getGeminiKey: () => string | null;
  getOllamaUrl: () => string;
  getDefaultGeminiModel: () => string;
  getDefaultOllamaModel: () => string;
}

/**
 * Gateway de IA centralizado.
 * Nunca armazena chaves hardcoded: consulta o SecretsVault em runtime e aplica fallback transparente.
 */
export class AIGatewayService {
  constructor(private readonly config: AIGatewayConfig) {}

  public async generate(request: AIRequest): Promise<AIResponse> {
    const provider = request.provider ?? 'auto';
    const prompt = request.prompt.trim();
    if (!prompt) {
      return {
        ok: false,
        providerUsed: 'heuristic',
        model: 'none',
        text: '',
        error: 'O prompt não pode estar vazio.',
      };
    }

    if (provider === 'gemini' || provider === 'auto') {
      const geminiKey = this.config.getGeminiKey();
      if (geminiKey) {
        const model = request.model ?? this.config.getDefaultGeminiModel();
        try {
          const text = await this.callGemini(
            geminiKey,
            model,
            prompt,
            request.systemInstruction,
            request.temperature,
            request.useGoogleSearch
          );
          return { ok: true, providerUsed: 'gemini', model, text };
        } catch (err) {
          if (provider === 'gemini') {
            return {
              ok: false,
              providerUsed: 'gemini',
              model,
              text: '',
              error: (err as Error).message,
            };
          }
        }
      } else if (provider === 'gemini') {
        return {
          ok: false,
          providerUsed: 'gemini',
          model: request.model ?? this.config.getDefaultGeminiModel(),
          text: '',
          error: 'Chave Gemini não configurada no Cofre de Segredos.',
        };
      }
    }

    if (provider === 'ollama' || provider === 'auto') {
      const model = request.model ?? this.config.getDefaultOllamaModel();
      try {
        const text = await this.callOllama(this.config.getOllamaUrl(), model, prompt, request.systemInstruction);
        return { ok: true, providerUsed: 'ollama', model, text };
      } catch (err) {
        if (provider === 'ollama') {
          return {
            ok: false,
            providerUsed: 'ollama',
            model,
            text: '',
            error: `Ollama indisponível: ${(err as Error).message}`,
          };
        }
      }
    }

    return {
      ok: true,
      providerUsed: 'heuristic',
      model: 'local-offline-fallback',
      text: this.localFallback(prompt),
    };
  }

  private async callGemini(
    apiKey: string,
    model: string,
    prompt: string,
    systemInstruction?: string,
    temperature = 0.4,
    useGoogleSearch = false
  ): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body: Record<string, unknown> = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature },
    };
    if (systemInstruction) {
      body.systemInstruction = { parts: [{ text: systemInstruction }] };
    }
    if (useGoogleSearch) {
      body.tools = [{ google_search: {} }];
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`HTTP ${response.status}: ${detail.slice(0, 240)}`);
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new Error('Resposta vazia da API Gemini.');
    }
    return text;
  }

  private async callOllama(
    baseUrl: string,
    model: string,
    prompt: string,
    systemInstruction?: string
  ): Promise<string> {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const fullPrompt = systemInstruction ? `${systemInstruction}\n\n${prompt}` : prompt;
    const response = await fetch(`${cleanBase}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: fullPrompt, stream: false }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = (await response.json()) as { response?: string };
    if (!data.response) {
      throw new Error('Resposta vazia do Ollama.');
    }
    return data.response;
  }

  private localFallback(prompt: string): string {
    return [
      'Modo Offline / Heurístico ativo (nenhuma chave Gemini configurada no Cofre e Ollama local indisponível).',
      `Resumo do pedido (${prompt.length} caracteres): configure uma chave Gemini em Definições > Cofre de Segredos ou inicie o Ollama localmente para respostas generativas completas.`,
    ].join('\n');
  }
}
