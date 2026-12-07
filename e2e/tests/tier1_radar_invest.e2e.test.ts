import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AIResponse, AuditLogEntry, RadarReport } from '@nexus/contracts';
import { NexusDatabase } from '@nexus/database';
import * as investCore from '@nexus/invest-core';
import { extractJsonFromAiText } from '@nexus/invest-core';
import { installSelectiveFetchStub, type FetchStubHandle } from '../helpers/fetchStub.js';
import {
  ContractMissingError,
  requireInvestComparator,
  requireRadarReportMetadata,
  type RadarInvestM3,
} from '../helpers/futureContracts.js';
import { createNexusHarness, type NexusHarness } from '../helpers/harness.js';
import { startMockHttpServers, type MockHttpServersHandle } from '../helpers/httpServers.js';

function makeSampleReport(overrides: Partial<RadarReport> = {}): RadarReport {
  return {
    timestamp: '2026-12-04 10:00',
    dangerousDays: 'Nenhum evento crítico.',
    todaySimple: 'Mercado equilibrado.',
    opportunities: [
      {
        rank: 1,
        name: 'NVIDIA Corp',
        ticker: 'NVDA',
        b3Ticker: 'NVDC34',
        exchange: 'NASDAQ',
        region: 'US',
        sector: 'Semicondutores',
        horizonCategory: 'MEDIUM',
        horizonLabel: '3-6 meses',
        decision: 'SIM',
        simpleWhy: 'Líder em aceleradores IA.',
        diaX: 'Imediato',
        diaY: 'Q2 2027',
        nativeCurrency: 'USD',
        currentPriceNative: 120,
        returnBearPct: -10,
        returnBasePct: 20,
        returnBullPct: 35,
        weightPct: 5,
        confidence: 'Alta',
      },
    ],
    avoidOpportunities: [],
    sources: ['https://example.com/report'],
    providerUsed: 'gemini:gemini-2.5-flash',
    ...overrides,
  };
}

async function getClosedLocalhostPort(): Promise<number> {
  const srv = http.createServer();
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const addr = srv.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  await new Promise<void>((resolve) => srv.close(() => resolve()));
  return port;
}

describe('Tier 1 — RadarInvest & AI Gateway (F6: Ollama fallback, F7: invest_runs & comparator)', () => {
  let servers: MockHttpServersHandle;
  let fetchStub: FetchStubHandle;
  let harness: NexusHarness;

  beforeEach(async () => {
    servers = undefined as unknown as MockHttpServersHandle;
    fetchStub = undefined as unknown as FetchStubHandle;
    harness = undefined as unknown as NexusHarness;

    servers = await startMockHttpServers();
    fetchStub = installSelectiveFetchStub({ servers });
    harness = await createNexusHarness({
      preconfigureSettings: {
        ollamaUrl: servers.ollamaBaseUrl,
        ollamaModel: 'llama3',
        geminiModel: 'gemini-2.5-flash',
        discordWebhook: 'https://discord.com/api/webhooks/e2e-radar/token',
      },
    });
  });

  afterEach(async () => {
    try {
      await harness?.dispose();
    } finally {
      try {
        fetchStub?.restore();
      } finally {
        await servers?.close();
      }
    }
  });

  it('01. [F6] ai:generate routes to Gemini when GEMINI_API_KEY is stored in SecretsVault', async () => {
    await harness.invoke('vault:set-secret', 'GEMINI_API_KEY', 'offline-mock-gemini-key');
    servers.setAiMode({ geminiRawText: 'Resposta Gemini Mockada' });

    const res = await harness.invoke<AIResponse>('ai:generate', {
      prompt: 'Analisa o setor tecnológico europeu.',
      provider: 'auto',
    });

    expect(res.ok).toBe(true);
    expect(res.providerUsed).toBe('gemini');
    expect(res.text).toBe('Resposta Gemini Mockada');

    const geminiReq = servers.requests.find((r) => r.server === 'ai' && r.path.includes(':generateContent'));
    expect(geminiReq).toBeDefined();
    expect(geminiReq?.query.key).toBe('offline-mock-gemini-key');
  });

  it('02. [F6] ai:generate falls back to local Ollama (/api/generate) when GEMINI_API_KEY is absent', async () => {
    servers.setAiMode({ ollamaRawText: 'Resposta Ollama Local Mockada' });

    const res = await harness.invoke<AIResponse>('ai:generate', {
      prompt: 'Resume tendências de energia.',
      provider: 'auto',
    });

    expect(res.ok).toBe(true);
    expect(res.providerUsed).toBe('ollama');
    expect(res.text).toBe('Resposta Ollama Local Mockada');

    const ollamaReq = servers.requests.find((r) => r.server === 'ai' && r.path === '/api/generate');
    expect(ollamaReq).toBeDefined();
    expect(ollamaReq?.bodyJson).toMatchObject({ model: 'llama3', stream: false });
  });

  it('03. [F6] invest:scan with GEMINI_API_KEY sends google_search tool, persists invest_runs, audits, and notifies Discord', async () => {
    await harness.invoke('vault:set-secret', 'GEMINI_API_KEY', 'offline-mock-gemini-key');

    const res = await harness.invoke<{ ok: boolean; report?: RadarReport; error?: string }>(
      'invest:scan',
      'AI Semiconductors'
    );

    expect(res.ok).toBe(true);
    expect(res.report).toBeDefined();
    expect(res.report!.opportunities.length).toBeGreaterThanOrEqual(1);
    expect(res.report!.providerUsed).toContain('gemini:');

    const geminiReq = servers.requests.find((r) => r.server === 'ai' && r.path.includes(':generateContent'));
    expect(geminiReq?.bodyJson).toMatchObject({
      tools: [{ google_search: {} }],
    });

    const stored = await harness.invoke<RadarReport[]>('invest:list');
    expect(stored).toHaveLength(1);
    expect(stored[0]?.opportunities[0]?.ticker).toBe('NVDA');

    const audits = await harness.invoke<AuditLogEntry[]>('core:audit-logs', 20);
    expect(audits.some((a) => a.moduleId === 'radar-invest' && a.action.includes('Novo Radar gerado'))).toBe(true);

    expect(servers.discordPayloads).toHaveLength(1);
    expect(servers.discordPayloads[0]?.content).toContain('RadarInvest');
  });

  it('04. [F6] extractJsonFromAiText parses plain JSON and markdown-fenced ```json blocks', () => {
    const plain = extractJsonFromAiText('{"opportunities":[{"ticker":"NVDA"}]}') as {
      opportunities: Array<{ ticker: string }>;
    };
    const fenced = extractJsonFromAiText('```json\n{"opportunities":[{"ticker":"NVDA"}]}\n```') as {
      opportunities: Array<{ ticker: string }>;
    };

    expect(plain).toEqual(fenced);
    expect(plain.opportunities[0]?.ticker).toBe('NVDA');
  });

  it('05. [F7] invest:list returns persisted reports ordered newest-first across NexusDatabase reopen', async () => {
    const older = makeSampleReport({
      timestamp: '2026-12-01 09:00',
      todaySimple: 'Relatório antigo',
      createdAt: '2026-12-01T09:00:00.000Z',
    });
    const newer = makeSampleReport({
      timestamp: '2026-12-02 09:00',
      todaySimple: 'Relatório recente',
      createdAt: '2026-12-02T09:00:00.000Z',
    });

    harness.db.insertInvestRun(older, 'radar_older');
    harness.db.insertInvestRun(newer, 'radar_newer');

    const listed = await harness.invoke<RadarReport[]>('invest:list');
    expect(listed.map((r) => r.id)).toEqual(['radar_newer', 'radar_older']);

    // Verify persistence in SQLite by opening a fresh NexusDatabase handle on the same userDataDir
    const reopened = new NexusDatabase(harness.userDataDir);
    try {
      const fromDisk = reopened.listInvestRuns(10);
      expect(fromDisk.map((r) => r.id)).toEqual(['radar_newer', 'radar_older']);
      expect(fromDisk[0]?.todaySimple).toBe('Relatório recente');
    } finally {
      reopened.close();
    }
  });

  it('06. [F6][M3] RadarInvestService.runScan falls back to local Ollama when GEMINI_API_KEY is absent', async () => {
    const res = await harness.invoke<{ ok: boolean; report?: RadarReport; error?: string }>('invest:scan', 'Energia');
    if (!res.ok) {
      throw new ContractMissingError(
        'M3',
        `invest:scan without GEMINI_API_KEY failed instead of falling back to Ollama: ${res.error ?? 'unknown error'}`
      );
    }
    expect(res.report?.providerUsed).toMatch(/^ollama:/);
    const ollamaReq = servers.requests.find((r) => r.server === 'ai' && r.path === '/api/generate');
    expect(ollamaReq).toBeDefined();
    expect(servers.requests.some((r) => r.path.includes(':generateContent'))).toBe(false);
  });

  it('07. [F6][M3] invest:scan accepts explicit { provider: "ollama" } even when GEMINI_API_KEY is configured', async () => {
    await harness.invoke('vault:set-secret', 'GEMINI_API_KEY', 'offline-mock-gemini-key');

    const service = harness.radarInvest as unknown as RadarInvestM3;
    const directRes = await service.runScan('Infraestrutura', { provider: 'ollama' });
    if (!directRes.ok || !directRes.report?.providerUsed?.startsWith('ollama:')) {
      throw new ContractMissingError(
        'M3',
        `RadarInvestService.runScan(topic, { provider: 'ollama' }) used '${directRes.report?.providerUsed ?? directRes.error}' instead of 'ollama:*'`
      );
    }

    servers.clearLogs();
    const ipcRes = await harness.invoke<{ ok: boolean; report?: RadarReport; error?: string }>(
      'invest:scan',
      'Infraestrutura',
      { provider: 'ollama' }
    );
    expect(ipcRes.ok).toBe(true);
    expect(ipcRes.report?.providerUsed).toMatch(/^ollama:/);
    expect(servers.requests.some((r) => r.path.includes(':generateContent'))).toBe(false);
  });

  it('08. [F6][M3] RadarReport populates offlineMode & webSearchUsed accurately for Gemini vs Ollama', async () => {
    await harness.invoke('vault:set-secret', 'GEMINI_API_KEY', 'offline-mock-gemini-key');
    const gemRes = await harness.invoke<{ ok: boolean; report?: RadarReport }>('invest:scan', 'Tech');
    expect(gemRes.ok).toBe(true);
    const gemMeta = requireRadarReportMetadata(gemRes.report);
    expect(gemMeta.offlineMode).toBe(false);
    expect(gemMeta.webSearchUsed).toBe(true);

    await harness.invoke('vault:set-secret', 'GEMINI_API_KEY', '');
    const ollamaRes = await harness.invoke<{ ok: boolean; report?: RadarReport }>('invest:scan', 'Tech');
    expect(ollamaRes.ok).toBe(true);
    const ollamaMeta = requireRadarReportMetadata(ollamaRes.report);
    expect(ollamaMeta.offlineMode).toBe(true);
    expect(ollamaMeta.webSearchUsed).toBe(false);
  });

  it('09. [F6][M3] extractJsonFromAiText unwraps valid {...} JSON embedded inside conversational Ollama prose', async () => {
    const proseWrapped = [
      'Claro! Aqui está a análise solicitada para hoje:',
      JSON.stringify(makeSampleReport({ todaySimple: 'Extraído de prosa Ollama' })),
      'Nota: verifica sempre a tua gestão de risco.',
    ].join('\n\n');

    let parsed: { todaySimple?: string };
    try {
      parsed = extractJsonFromAiText(proseWrapped) as { todaySimple?: string };
    } catch (err) {
      throw new ContractMissingError(
        'M3',
        `extractJsonFromAiText failed to extract JSON embedded in prose: ${(err as Error).message}`
      );
    }
    expect(parsed.todaySimple).toBe('Extraído de prosa Ollama');

    servers.setAiMode({ ollamaRawText: proseWrapped });
    const scanRes = await harness.invoke<{ ok: boolean; report?: RadarReport }>('invest:scan');
    expect(scanRes.ok).toBe(true);
    expect(scanRes.report?.todaySimple).toBe('Extraído de prosa Ollama');
  });

  it('10. [F6][M3] RadarInvestService.runScan does NOT fall back to heuristic text when Ollama is unreachable', async () => {
    const closedPort = await getClosedLocalhostPort();
    await harness.invoke('core:save-settings', { ollamaUrl: `http://127.0.0.1:${closedPort}` });

    const res = await harness.invoke<{ ok: boolean; report?: RadarReport; error?: string }>('invest:scan');
    expect(res.ok).toBe(false);
    expect(res.report).toBeUndefined();
    if (!res.error || /Chave Gemini não configurada/i.test(res.error)) {
      throw new ContractMissingError(
        'M3',
        `Expected Ollama connection error when GEMINI_API_KEY is absent, got: '${res.error ?? 'empty'}'`
      );
    }
    expect(res.error).toMatch(/ollama|indisponível|fetch|ECONNREFUSED/i);
    expect(await harness.invoke<RadarReport[]>('invest:list')).toHaveLength(0);
  });

  it('11. [F7][M3] Pure comparator utility compares two invest_runs reports for added, removed, retained & deltas', () => {
    const compareRadarReports = requireInvestComparator(investCore as Record<string, unknown>);

    const baseline = makeSampleReport({
      id: 'run_base',
      opportunities: [
        { ...makeSampleReport().opportunities[0]!, ticker: 'NVDA', currentPriceNative: 120, returnBasePct: 15, weightPct: 4, decision: 'SIM' },
        { ...makeSampleReport().opportunities[0]!, rank: 2, name: 'Old Co', ticker: 'OLD', currentPriceNative: 50, returnBasePct: 8, weightPct: 2, decision: 'SIM' },
      ],
    });
    const target = makeSampleReport({
      id: 'run_target',
      opportunities: [
        { ...makeSampleReport().opportunities[0]!, ticker: 'NVDA', currentPriceNative: 135, returnBasePct: 20, weightPct: 6, decision: 'SIM' },
        { ...makeSampleReport().opportunities[0]!, rank: 2, name: 'Microsoft', ticker: 'MSFT', currentPriceNative: 410, returnBasePct: 18, weightPct: 5, decision: 'SIM' },
      ],
    });

    const diff = compareRadarReports(baseline, target);
    expect(diff.addedTickers).toContain('MSFT');
    expect(diff.removedTickers).toContain('OLD');
    expect(diff.retainedTickers).toContain('NVDA');
    const nvdaDelta = diff.deltas.find((d) => d.ticker === 'NVDA');
    expect(nvdaDelta).toBeDefined();
    expect(nvdaDelta?.priceDelta).toBeCloseTo(15, 5);
  });

  it('12. [F7][M3] Pure comparator utility handles B3/multi-currency and identical reports without NaN', () => {
    const compareRadarReports = requireInvestComparator(investCore as Record<string, unknown>);

    const brReport = makeSampleReport({
      id: 'run_br',
      opportunities: [
        {
          ...makeSampleReport().opportunities[0]!,
          name: 'Petrobras',
          ticker: 'PETR4',
          b3Ticker: 'PETR4',
          exchange: 'B3',
          region: 'BR',
          nativeCurrency: 'BRL',
          currentPriceNative: 38.5,
          returnBasePct: 14,
          weightPct: 4,
        },
        {
          ...makeSampleReport().opportunities[0]!,
          rank: 2,
          name: 'ASML',
          ticker: 'ASML',
          exchange: 'EURONEXT',
          region: 'EU',
          nativeCurrency: 'EUR',
          currentPriceNative: 680,
          returnBasePct: 16,
          weightPct: 5,
        },
      ],
    });

    const identicalDiff = compareRadarReports(brReport, brReport);
    expect(identicalDiff.addedTickers).toEqual([]);
    expect(identicalDiff.removedTickers).toEqual([]);
    for (const d of identicalDiff.deltas) {
      if (d.priceDelta !== undefined) expect(Number.isNaN(d.priceDelta)).toBe(false);
      if (d.priceDeltaPct !== undefined) expect(Number.isNaN(d.priceDeltaPct)).toBe(false);
    }

    const emptyBaseline = makeSampleReport({ id: 'run_empty', opportunities: [] });
    const fromEmptyDiff = compareRadarReports(emptyBaseline, brReport);
    expect(fromEmptyDiff.addedTickers).toEqual(expect.arrayContaining(['PETR4', 'ASML']));
  });

  it('13. [F7] invest:list returns empty array on fresh DB, enforces 15-run limit newest-first, while db:query-table exposes full invest_runs', async () => {
    const initial = await harness.invoke<RadarReport[]>('invest:list');
    expect(initial).toEqual([]);

    for (let i = 1; i <= 17; i++) {
      const day = String(i).padStart(2, '0');
      harness.db.insertInvestRun(
        makeSampleReport({
          timestamp: `2026-12-${day} 10:00`,
          todaySimple: `Run ${i}`,
          providerUsed: i % 2 === 0 ? 'ollama:llama3' : 'gemini:gemini-2.5-flash',
          createdAt: `2026-12-${day}T10:00:00.000Z`,
        }),
        `radar_${day}`
      );
    }

    const listed = await harness.invoke<RadarReport[]>('invest:list');
    expect(listed).toHaveLength(15);
    expect(listed[0]?.id).toBe('radar_17');
    expect(listed[14]?.id).toBe('radar_03');
    expect(listed.map((r) => r.id)).toEqual(
      Array.from({ length: 15 }, (_, idx) => `radar_${String(17 - idx).padStart(2, '0')}`)
    );

    const tableRes = await harness.invoke<{ table: string; rows: Array<Record<string, unknown>> }>(
      'db:query-table',
      'invest_runs',
      50
    );
    expect(tableRes.table).toBe('invest_runs');
    expect(tableRes.rows).toHaveLength(17);
  });

  it('14. [F7] invest_runs preserves historical reports across legacy migration (radar_today.json) and AES-256-GCM sync export/import', async () => {
    const legacyDir = path.join(harness.projectsDir, 'INVEst');
    fs.mkdirSync(legacyDir, { recursive: true });
    const legacyReport = makeSampleReport({
      timestamp: '2026-11-30 08:00',
      todaySimple: 'Relatório legado migrado',
      avoidOpportunities: [{ name: 'BadCo', ticker: 'BAD', reason: 'Alavancagem alta' }],
      sources: ['https://example.com/legacy'],
      createdAt: '2026-11-30T08:00:00.000Z',
    });
    fs.writeFileSync(path.join(legacyDir, 'radar_today.json'), JSON.stringify(legacyReport, null, 2), 'utf8');

    await harness.invoke('migration:run');

    harness.db.insertInvestRun(
      makeSampleReport({
        todaySimple: 'Relatório extra sync',
        createdAt: '2026-12-03T12:00:00.000Z',
      }),
      'radar_sync_extra'
    );

    const srcList = await harness.invoke<RadarReport[]>('invest:list');
    const legacy = srcList.find((r) => r.id === 'legacy_radar_today');
    expect(legacy).toBeDefined();
    expect(legacy?.providerUsed).toBe('legacy-import');
    expect(legacy?.opportunities[0]?.ticker).toBe('NVDA');

    const bundlePath = path.join(harness.tempRoot, 'radar-sync.nxbackup');
    const exportRes = await harness.invoke<{ ok: boolean; filePath: string }>(
      'sync:export-encrypted',
      bundlePath,
      'nexus-e2e-pass-2026'
    );
    expect(exportRes.ok).toBe(true);
    expect(fs.existsSync(bundlePath)).toBe(true);

    const targetHarness = await createNexusHarness();
    try {
      const importRes = await targetHarness.invoke<{ ok: boolean; importedReports: number }>(
        'sync:import-encrypted',
        bundlePath,
        'nexus-e2e-pass-2026'
      );
      expect(importRes.ok).toBe(true);
      expect(importRes.importedReports).toBe(2);

      const dstList = await targetHarness.invoke<RadarReport[]>('invest:list');
      expect(dstList.map((r) => r.id)).toEqual(
        expect.arrayContaining(['legacy_radar_today', 'radar_sync_extra'])
      );
      const importedLegacy = dstList.find((r) => r.id === 'legacy_radar_today');
      expect(importedLegacy?.avoidOpportunities[0]?.ticker).toBe('BAD');
      expect(importedLegacy?.sources).toEqual(['https://example.com/legacy']);
    } finally {
      await targetHarness.dispose();
    }
  });

  it('15. [F7][M3] Pure comparator utility tracks decision flips (SIM/NÃO), return/weight deltas, and zero-price boundary from invest_runs', async () => {
    const compareRadarReports = requireInvestComparator(investCore as Record<string, unknown>);

    const baseTemplate = makeSampleReport().opportunities[0]!;
    harness.db.insertInvestRun(
      makeSampleReport({
        timestamp: '2026-12-01 10:00',
        createdAt: '2026-12-01T10:00:00.000Z',
        opportunities: [
          {
            ...baseTemplate,
            ticker: 'NVDA',
            decision: 'SIM',
            currentPriceNative: 120,
            returnBasePct: 22,
            weightPct: 6,
          },
          {
            ...baseTemplate,
            rank: 2,
            name: 'Zero Base Asset',
            ticker: 'ZERO',
            decision: 'NÃO',
            currentPriceNative: 0,
            returnBasePct: 5,
            weightPct: 1,
          },
        ],
      }),
      'run_cmp_old'
    );

    harness.db.insertInvestRun(
      makeSampleReport({
        timestamp: '2026-12-04 10:00',
        createdAt: '2026-12-04T10:00:00.000Z',
        opportunities: [
          {
            ...baseTemplate,
            ticker: 'NVDA',
            decision: 'NÃO',
            currentPriceNative: 108,
            returnBasePct: -5,
            weightPct: 2,
          },
          {
            ...baseTemplate,
            rank: 2,
            name: 'Zero Base Asset',
            ticker: 'ZERO',
            decision: 'SIM',
            currentPriceNative: 10,
            returnBasePct: 15,
            weightPct: 3,
          },
        ],
      }),
      'run_cmp_new'
    );

    const runs = await harness.invoke<RadarReport[]>('invest:list');
    expect(runs).toHaveLength(2);
    const diff = compareRadarReports(runs[1]!, runs[0]!);

    const nvda = diff.deltas.find((d) => d.ticker === 'NVDA');
    expect(nvda).toBeDefined();
    expect(['retained', 'changed']).toContain(nvda!.status);
    expect(nvda!.baselineDecision).toBe('SIM');
    expect(nvda!.targetDecision).toBe('NÃO');
    expect(nvda!.priceDelta).toBeCloseTo(-12, 5);
    if (nvda!.priceDeltaPct !== undefined) {
      expect(nvda!.priceDeltaPct).toBeCloseTo(-10, 5);
    }
    expect(nvda!.returnBaseDeltaPct).toBeCloseTo(-27, 5);
    expect(nvda!.weightDeltaPct).toBeCloseTo(-4, 5);

    const zero = diff.deltas.find((d) => d.ticker === 'ZERO');
    expect(zero).toBeDefined();
    expect(zero!.baselineDecision).toBe('NÃO');
    expect(zero!.targetDecision).toBe('SIM');
    expect(zero!.priceDelta).toBeCloseTo(10, 5);
    if (zero!.priceDeltaPct !== undefined) {
      expect(Number.isFinite(zero!.priceDeltaPct)).toBe(true);
    }
  });
});
