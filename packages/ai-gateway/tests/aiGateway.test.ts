import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIGatewayService } from '@nexus/ai-gateway';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe('@nexus/ai-gateway', () => {
  it('rejects empty prompts immediately', async () => {
    const gateway = new AIGatewayService({
      getGeminiKey: () => null,
      getOllamaUrl: () => 'http://127.0.0.1:11434',
      getDefaultGeminiModel: () => 'gemini-2.5-flash',
      getDefaultOllamaModel: () => 'llama3',
    });

    const res = await gateway.generate({ prompt: '   ' });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('vazio');
  });

  it('uses Gemini when key is present in vault', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Resposta Gemini Mock' }] } }],
      }),
    }) as unknown as typeof fetch;

    const gateway = new AIGatewayService({
      getGeminiKey: () => 'fake-test-key-from-vault',
      getOllamaUrl: () => 'http://127.0.0.1:11434',
      getDefaultGeminiModel: () => 'gemini-2.5-flash',
      getDefaultOllamaModel: () => 'llama3',
    });

    const res = await gateway.generate({ prompt: 'Diagnosticar sistema' });
    expect(res.ok).toBe(true);
    expect(res.providerUsed).toBe('gemini');
    expect(res.text).toBe('Resposta Gemini Mock');
  });

  it('falls back to Ollama and then local heuristic when both remote/local fail', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ response: 'Resposta Ollama Local' }),
    }) as unknown as typeof fetch;

    const gateway = new AIGatewayService({
      getGeminiKey: () => null,
      getOllamaUrl: () => 'http://127.0.0.1:11434',
      getDefaultGeminiModel: () => 'gemini-2.5-flash',
      getDefaultOllamaModel: () => 'llama3',
    });

    const ollamaRes = await gateway.generate({ prompt: 'Pergunta offline' });
    expect(ollamaRes.ok).toBe(true);
    expect(ollamaRes.providerUsed).toBe('ollama');
    expect(ollamaRes.text).toBe('Resposta Ollama Local');

    globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) as unknown as typeof fetch;
    const heuristicRes = await gateway.generate({ prompt: 'Sem rede' });
    expect(heuristicRes.ok).toBe(true);
    expect(heuristicRes.providerUsed).toBe('heuristic');
    expect(heuristicRes.text).toContain('Modo Offline');
  });
});
