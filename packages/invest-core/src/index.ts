import crypto from 'node:crypto';
import type { AIGatewayService } from '@nexus/ai-gateway';
import type { AIResponse, RadarReport, RadarScanOptions } from '@nexus/contracts';
import type { NexusDatabase } from '@nexus/database';
export { compareRadarReports } from './comparator.js';

const RADAR_SYSTEM_INSTRUCTION = `És o RadarInvest — Analista Global para investidores em Portugal/Europa (EUR €) e Brasil (B3 / BDRs / BRL R$).
Responde EXCLUSIVAMENTE em Português Europeu (pt-PT) e devolve APENAS JSON válido (sem markdown) com esta estrutura:
{
  "timestamp": "Data e hora",
  "dangerousDays": "Alerta macro de juros/inflação para os próximos 7 dias.",
  "todaySimple": "Resumo em 2 frases simples.",
  "opportunities": [
    {
      "rank": 1,
      "name": "Empresa",
      "ticker": "Ticker",
      "b3Ticker": "BDR opcional",
      "exchange": "Bolsa",
      "region": "US | EU | BR",
      "sector": "Setor",
      "horizonCategory": "SHORT | MEDIUM | LONG",
      "horizonLabel": "Prazo legível",
      "decision": "SIM",
      "simpleWhy": "Razão simples",
      "diaX": "Janela de entrada",
      "diaY": "Alvo temporal",
      "nativeCurrency": "USD | EUR | BRL",
      "currentPriceNative": 100.0,
      "returnBearPct": -10,
      "returnBasePct": 15,
      "returnBullPct": 25,
      "weightPct": 3,
      "confidence": "Alta | Média"
    }
  ],
  "avoidOpportunities": [{ "name": "Ativo", "ticker": "Ticker", "reason": "Motivo curto" }],
  "sources": ["Fontes"]
}`;

export function extractJsonFromAiText(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Extrair objeto JSON válido embebido em prosa conversacional
    const firstBrace = cleaned.indexOf('{');
    if (firstBrace >= 0) {
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let i = firstBrace; i < cleaned.length; i++) {
        const ch = cleaned[i]!;
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === '\\') {
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inString = !inString;
          continue;
        }
        if (!inString) {
          if (ch === '{') depth++;
          else if (ch === '}') {
            depth--;
            if (depth === 0) {
              return JSON.parse(cleaned.slice(firstBrace, i + 1));
            }
          }
        }
      }
      const lastBrace = cleaned.lastIndexOf('}');
      if (lastBrace > firstBrace) {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      }
    }
    throw new SyntaxError('Nenhum objeto JSON válido encontrado na resposta.');
  }
}

/**
 * Motor RadarInvest integrado ao AIGatewayService e SQLite.
 */
export class RadarInvestService {
  constructor(
    private readonly db: NexusDatabase,
    private readonly ai: AIGatewayService
  ) {}

  public listReports(limit = 15): RadarReport[] {
    return this.db.listInvestRuns(limit);
  }

  public async runScan(
    focusTopic?: string,
    options?: RadarScanOptions
  ): Promise<{ ok: boolean; report?: RadarReport; error?: string }> {
    const nowLabel = new Date().toLocaleString('pt-PT');
    const prompt = [
      `Data atual: ${nowLabel}.`,
      focusTopic ? `Foco adicional solicitado pelo utilizador: ${focusTopic}.` : 'Faz um scan global (EUA, Europa, Brasil B3).',
      'Identifica oportunidades assimétricas reais (SIM) e ativos a evitar (NÃO). Nunca inventes cotações: indica claramente se não houver dados em tempo real.',
    ].join('\n');

    const requestedProvider = options?.provider ?? 'auto';
    let aiRes: AIResponse;
    let webSearchUsed = false;

    if (requestedProvider === 'ollama') {
      aiRes = await this.ai.generate({
        prompt,
        systemInstruction: RADAR_SYSTEM_INSTRUCTION,
        provider: 'ollama',
        temperature: 0.2,
        useGoogleSearch: false,
      });
    } else if (requestedProvider === 'gemini') {
      aiRes = await this.ai.generate({
        prompt,
        systemInstruction: RADAR_SYSTEM_INSTRUCTION,
        provider: 'gemini',
        temperature: 0.2,
        useGoogleSearch: true,
      });
      webSearchUsed = aiRes.ok && aiRes.providerUsed === 'gemini';
    } else {
      const gemRes = await this.ai.generate({
        prompt,
        systemInstruction: RADAR_SYSTEM_INSTRUCTION,
        provider: 'gemini',
        temperature: 0.2,
        useGoogleSearch: true,
      });
      if (gemRes.ok) {
        aiRes = gemRes;
        webSearchUsed = gemRes.providerUsed === 'gemini';
      } else {
        aiRes = await this.ai.generate({
          prompt,
          systemInstruction: RADAR_SYSTEM_INSTRUCTION,
          provider: 'ollama',
          temperature: 0.2,
          useGoogleSearch: false,
        });
      }
    }

    if (!aiRes.ok || aiRes.providerUsed === 'heuristic') {
      return { ok: false, error: aiRes.error ?? 'Falha ao consultar o AI Gateway.' };
    }

    const offlineMode = aiRes.providerUsed === 'ollama';

    try {
      const parsed = extractJsonFromAiText(aiRes.text) as Partial<RadarReport>;
      if (!parsed || !Array.isArray(parsed.opportunities)) {
        return { ok: false, error: 'A resposta da IA não continha o campo opportunities válido.' };
      }

      const normalized: RadarReport = {
        timestamp: parsed.timestamp || nowLabel,
        dangerousDays: parsed.dangerousDays || 'Sem alertas macro específicos reportados.',
        todaySimple: parsed.todaySimple || 'Análise concluída.',
        opportunities: parsed.opportunities,
        avoidOpportunities: Array.isArray(parsed.avoidOpportunities) ? parsed.avoidOpportunities : [],
        sources: Array.isArray(parsed.sources) ? parsed.sources : [],
        providerUsed: `${aiRes.providerUsed}:${aiRes.model}`,
        offlineMode,
        webSearchUsed,
      };

      const saved = this.db.insertInvestRun(normalized, `radar_${crypto.randomUUID().slice(0, 8)}`);
      return { ok: true, report: saved };
    } catch (err) {
      return { ok: false, error: `Erro ao interpretar JSON do Radar: ${(err as Error).message}` };
    }
  }
}
