import fs from 'node:fs';
import path from 'node:path';

export interface EnvPair {
  key: string;
  value: string;
}

export function readEnvPairs(projectPath: string): EnvPair[] {
  const envPath = path.join(path.resolve(projectPath), '.env');
  if (!fs.existsSync(envPath)) return [];
  const pairs: EnvPair[] = [];
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    pairs.push({
      key: line.slice(0, eqIndex).trim(),
      value: line.slice(eqIndex + 1).trim(),
    });
  }
  return pairs;
}

export function writeEnvPairs(projectPath: string, pairs: EnvPair[]): void {
  const envPath = path.join(path.resolve(projectPath), '.env');
  const sanitized = pairs
    .filter((p) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(p.key.trim()))
    .map((p) => `${p.key.trim()}=${p.value.replace(/\r?\n/g, '')}`);
  const tmp = `${envPath}.tmp`;
  fs.writeFileSync(tmp, sanitized.join('\n') + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, envPath);
}
