import fs from 'node:fs';
import path from 'node:path';

const LEGACY_MARKERS = ['reaproject', 'clonador_voz', 'AStriansBase', 'MeuCCleaner', 'INVEst'];

function hasLegacyMarkers(dir: string): boolean {
  return LEGACY_MARKERS.some((name) => fs.existsSync(path.join(dir, name)));
}

/**
 * Resolve a pasta raiz efetiva para fontes legadas e motores externos (REA, Voz, Migração),
 * detetando automaticamente o subdiretório `ARQUIVO` quando os projetos antigos estão arquivados.
 */
export function resolveEffectiveProjectsRoot(defaultRoot: string, customWorkspaceRoot?: string): string {
  const custom = customWorkspaceRoot?.trim();
  const base = custom && fs.existsSync(custom) ? path.resolve(custom) : path.resolve(defaultRoot);
  if (hasLegacyMarkers(base)) return base;
  const archived = path.join(base, 'ARQUIVO');
  if (fs.existsSync(archived) && hasLegacyMarkers(archived)) return archived;
  return base;
}
