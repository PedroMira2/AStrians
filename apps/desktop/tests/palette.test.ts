import { describe, expect, it } from 'vitest';
import { buildPaletteSections, normalize } from '../src/lib/palette.js';

const items = [
  { id: 'a', label: 'Ir para Sistema & Proteção', group: 'Core' },
  { id: 'b', label: 'Limpeza & Caches do Sistema', group: 'Fluxos Sistema' },
  { id: 'c', label: 'Abrir Definições, Cofre e Módulos', group: 'Sistema' },
  { id: 'd', label: 'Alternar Tema Claro / Escuro', group: 'Aparência', shortcut: 'Ctrl+T' },
];

describe('command palette ranking', () => {
  it('normalizes accents and case', () => {
    expect(normalize('Definições')).toBe('definicoes');
    expect(normalize('  PROTECAO  ')).toBe('protecao');
  });

  it('ranks a direct label match first and matches accents-insensitively', () => {
    const { flat } = buildPaletteSections(items, 'definicoes', []);
    expect(flat[0]?.id).toBe('c');
    expect(flat).toHaveLength(1);
  });

  it('supports subsequence matching across labels', () => {
    const { flat } = buildPaletteSections(items, 'limp caches', []);
    expect(flat.map((item) => item.id)).toContain('b');
  });

  it('puts recent commands first without duplicating them', () => {
    const { flat, sections } = buildPaletteSections(items, '', ['c', 'a']);
    expect(flat[0]?.id).toBe('c');
    expect(flat[1]?.id).toBe('a');
    expect(flat.filter((item) => item.id === 'a')).toHaveLength(1);
    expect(sections[0]?.group).toBe('Recentes');
    expect(sections[0]?.items).toHaveLength(2);
  });

  it('returns grouped sections with stable indexes', () => {
    const { sections } = buildPaletteSections(items, '', []);
    const indexes = sections.flatMap((section) => section.items.map((entry) => entry.index));
    expect(indexes).toEqual([0, 1, 2, 3]);
    expect(sections.map((section) => section.group)).toContain('Core');
  });
});
