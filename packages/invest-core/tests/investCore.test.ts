import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AIGatewayService } from '@nexus/ai-gateway';
import { NexusDatabase } from '@nexus/database';
import { RadarInvestService, extractJsonFromAiText } from '@nexus/invest-core';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-invest-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('@nexus/invest-core', () => {
  it('parses fenced markdown JSON cleanly', () => {
    const parsed = extractJsonFromAiText('```json\n{"ok":true,"opportunities":[]}\n```') as { ok: boolean };
    expect(parsed.ok).toBe(true);
  });

  it('runs scan via AI Gateway and persists report in SQLite', async () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(dir);
    const mockAi = {
      generate: vi.fn().mockResolvedValue({
        ok: true,
        providerUsed: 'gemini',
        model: 'gemini-2.5-flash',
        text: JSON.stringify({
          timestamp: '30/11/2026 12:30 WET',
          dangerousDays: 'Sem eventos críticos hoje.',
          todaySimple: 'Mercado estável.',
          opportunities: [
            {
              rank: 1,
              name: 'Demo Corp',
              ticker: 'DEMO',
              exchange: 'NASDAQ',
              region: 'US',
              sector: 'Tech',
              horizonCategory: 'SHORT',
              horizonLabel: '1 mês',
              decision: 'SIM',
              simpleWhy: 'Crescimento forte.',
              diaX: 'Hoje',
              diaY: 'Dezembro',
              nativeCurrency: 'USD',
              currentPriceNative: 100,
              returnBearPct: -8,
              returnBasePct: 12,
              returnBullPct: 20,
              weightPct: 3,
              confidence: 'Alta',
            },
          ],
          avoidOpportunities: [],
          sources: ['https://example.com'],
        }),
      }),
    } as unknown as AIGatewayService;

    try {
      const service = new RadarInvestService(db, mockAi);
      const res = await service.runScan('Tech');
      expect(res.ok).toBe(true);
      expect(res.report?.opportunities).toHaveLength(1);
      expect(service.listReports()).toHaveLength(1);
    } finally {
      db.close();
    }
  });
});
