import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const desktopSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

function parseThemeTokens(css: string, selector: ':root' | '.dark'): Record<string, string> {
  const escaped = selector === ':root' ? ':root' : '\\.dark';
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
  if (!match?.[1]) return {};
  const map: Record<string, string> = {};
  for (const m of match[1].matchAll(/(--nx-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    if (m[1] && m[2]) map[m[1]] = m[2].trim();
  }
  return map;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => Number.parseInt(clean.slice(i, i + 2), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}


function parseAlphaColor(value: string): { hex: string; alpha: number } | null {
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match?.[1]) return null;
  const parts = match[1].split(',').map((part) => part.trim());
  const [r, g, b, a] = parts;
  if (r === undefined || g === undefined || b === undefined) return null;
  const hex =
    '#' +
    [r, g, b].map((channel) => Number(channel).toString(16).padStart(2, '0')).join('');
  return { hex, alpha: a === undefined ? 1 : Number(a) };
}

function blendOver(foreground: string, alpha: number, background: string): string {
  const fg = foreground.replace('#', '');
  const bg = background.replace('#', '');
  const channel = (offset: number) =>
    Math.round(
      Number.parseInt(fg.slice(offset, offset + 2), 16) * alpha +
        Number.parseInt(bg.slice(offset, offset + 2), 16) * (1 - alpha)
    )
      .toString(16)
      .padStart(2, '0');
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}

function softSurface(tokens: Record<string, string>, softToken: string, baseToken: string): string {
  const parsed = parseAlphaColor(tokens[softToken] ?? '');
  const base = tokens[baseToken] ?? '#ffffff';
  if (!parsed) return tokens[softToken] ?? base;
  return blendOver(parsed.hex, parsed.alpha, base);
}

function collectTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectTsxFiles(full));
    else if (entry.name.endsWith('.tsx')) results.push(full);
  }
  return results;
}

describe('UI Design System & WCAG 2.2 AA Invariants', () => {
  it('enforces >= 4.5:1 WCAG AA contrast across light and dark semantic token pairs', () => {
    const tokensCss = fs.readFileSync(path.join(desktopSrc, 'styles/tokens.css'), 'utf-8');
    const light = parseThemeTokens(tokensCss, ':root');
    const dark = parseThemeTokens(tokensCss, '.dark');

    const lightPairs: Array<[string, string]> = [
      ['--nx-text-primary', '--nx-bg-surface'],
      ['--nx-text-secondary', '--nx-bg-surface'],
      ['--nx-text-muted', '--nx-bg-surface'],
      ['--nx-text-muted', '--nx-bg-canvas'],
      ['--nx-accent-fg', '--nx-bg-surface'],
      ['--nx-success', '--nx-bg-surface'],
      ['--nx-warning', '--nx-bg-surface'],
      ['--nx-danger', '--nx-bg-surface'],
      ['--nx-info', '--nx-bg-surface'],
      ['--nx-accent-contrast', '--nx-accent'],
      ['--nx-accent-contrast', '--nx-danger-fill'],
    ];
    for (const [fg, bg] of lightPairs) {
      expect(contrastRatio(light[fg]!, light[bg]!)).toBeGreaterThanOrEqual(4.5);
    }

    const darkPairs: Array<[string, string]> = [
      ['--nx-text-primary', '--nx-bg-surface'],
      ['--nx-text-secondary', '--nx-bg-surface'],
      ['--nx-text-muted', '--nx-bg-surface'],
      ['--nx-text-muted', '--nx-bg-canvas'],
      ['--nx-accent-fg', '--nx-bg-surface'],
      ['--nx-success', '--nx-bg-surface'],
      ['--nx-warning', '--nx-bg-surface'],
      ['--nx-danger', '--nx-bg-surface'],
      ['--nx-info', '--nx-bg-surface'],
      ['--nx-accent-contrast', '--nx-accent'],
      ['--nx-accent-contrast', '--nx-danger-fill'],
      ['--nx-terminal-text', '--nx-terminal-bg'],
      ['--nx-terminal-error', '--nx-terminal-bg'],
    ];
    for (const [fg, bg] of darkPairs) {
      expect(contrastRatio(dark[fg]!, dark[bg]!)).toBeGreaterThanOrEqual(4.5);
    }

    const softPairs: Array<[string, string]> = [
      ['--nx-success', '--nx-success-soft'],
      ['--nx-warning', '--nx-warning-soft'],
      ['--nx-danger', '--nx-danger-soft'],
      ['--nx-info', '--nx-info-soft'],
      ['--nx-accent-fg', '--nx-accent-soft'],
    ];
    for (const [fg, soft] of softPairs) {
      expect(contrastRatio(light[fg]!, softSurface(light, soft, '--nx-bg-surface'))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(dark[fg]!, softSurface(dark, soft, '--nx-bg-surface'))).toBeGreaterThanOrEqual(4.5);
    }

    expect(light['--nx-bg-raised']).toBeDefined();
    expect(dark['--nx-bg-raised']).toBeDefined();
    expect(tokensCss).toContain('--nx-kpi-size');
  });

  it('requires every form control in src/ to carry explicit id or aria-label', () => {
    const files = collectTsxFiles(desktopSrc);
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      for (const m of content.matchAll(/<(input|select|textarea)\b([\s\S]*?)(?<!=)>/g)) {
        const attrs = m[2] ?? '';
        const hasLabeling = attrs.includes('id=') || attrs.includes('aria-label') || attrs.includes('{...rest}');
        expect(hasLabeling, `Missing id/aria-label on <${m[1]}> in ${path.relative(desktopSrc, file)}`).toBe(true);
      }
    }
  });

  it('ships self-hosted typography and a CSP-safe theme boot', () => {
    const appRoot = path.resolve(desktopSrc, '..');
    const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf-8');
    expect(html).toContain("font-src 'self' data:");
    expect(html).toContain('vite-ignore src="./theme-boot.js"');

    const tokens = fs.readFileSync(path.join(desktopSrc, 'styles/tokens.css'), 'utf-8');
    expect(tokens).toContain("'Inter Variable'");
    expect(tokens).toContain("'JetBrains Mono'");

    const main = fs.readFileSync(path.join(desktopSrc, 'main.tsx'), 'utf-8');
    expect(main).toContain('@fontsource-variable/inter');
    expect(main).toContain('@fontsource/jetbrains-mono');

    const boot = fs.readFileSync(path.join(appRoot, 'public/theme-boot.js'), 'utf-8');
    const themeModule = fs.readFileSync(path.join(desktopSrc, 'theme/themeBoot.ts'), 'utf-8');
    expect(boot).toContain("localStorage.getItem('nx-theme')");
    expect(themeModule).toContain("THEME_STORAGE_KEY = 'nx-theme'");
  });

  it('preserves keyboard, focus, reduced-motion, and anti-generic constraints', () => {
    const css = fs.readFileSync(path.join(desktopSrc, 'index.css'), 'utf-8');
    expect(css).toContain('prefers-reduced-motion');
    expect(css).toContain('*:focus-visible');

    const files = collectTsxFiles(desktopSrc);
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      for (const forbidden of ['bg-blue-600', 'rounded-xl', 'bg-gradient-', 'backdrop-blur', 'text-emerald-', 'text-red-']) {
        expect(content).not.toContain(forbidden);
      }
    }
  });
});
