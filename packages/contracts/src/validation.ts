import path from 'node:path';

/**
 * Garante que uma string não vazia e segura foi fornecida, lançando erro explícito caso contrário.
 */
export function assertNonEmptyString(value: unknown, fieldName: string, maxLength = 4096): string {
  if (typeof value !== 'string') {
    throw new TypeError(`Campo '${fieldName}' deve ser uma string.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new RangeError(`Campo '${fieldName}' não pode estar vazio.`);
  }
  if (trimmed.length > maxLength) {
    throw new RangeError(`Campo '${fieldName}' excede o tamanho máximo (${maxLength}).`);
  }
  return trimmed;
}

/**
 * Valida caminhos locais evitando bytes nulos ou caminhos relativos ambíguos em operações críticas.
 */
export function assertSafeFilePath(value: unknown, fieldName = 'path'): string {
  const raw = assertNonEmptyString(value, fieldName, 2048);
  if (raw.includes('\0')) {
    throw new RangeError(`Caminho inválido em '${fieldName}'.`);
  }
  return path.resolve(raw);
}

/**
 * Impede operações destrutivas (eliminação / shredding) sobre diretórios críticos do SO.
 */
export function assertNotCriticalOsPath(resolvedPath: string): string {
  const norm = path.resolve(resolvedPath);
  const root = path.parse(norm).root;
  if (norm === root) {
    throw new Error('Operação bloqueada na raiz do sistema de ficheiros.');
  }
  const blocked =
    process.platform === 'win32'
      ? ['c:\\windows', 'c:\\program files', 'c:\\program files (x86)', 'c:\\users']
      : ['/bin', '/boot', '/dev', '/etc', '/lib', '/lib64', '/proc', '/root', '/sbin', '/sys', '/usr', '/var'];
  const lower = norm.toLowerCase();
  if (
    blocked.some(
      (b) => lower === b || (process.platform === 'linux' && lower.startsWith(`${b}/`) && b !== '/var' ? false : lower === b)
    )
  ) {
    throw new Error(`Operação bloqueada em caminho protegido do sistema: ${norm}`);
  }
  if (process.platform === 'linux' && ['/bin/', '/boot/', '/dev/', '/etc/', '/lib/', '/proc/', '/sbin/', '/sys/', '/usr/'].some((p) => lower.startsWith(p))) {
    throw new Error(`Operação destrutiva bloqueada em diretório de sistema: ${norm}`);
  }
  if (process.platform === 'win32' && lower.startsWith('c:\\windows\\')) {
    throw new Error(`Operação destrutiva bloqueada em diretório do Windows: ${norm}`);
  }
  return norm;
}

export function assertStringArray(value: unknown, fieldName: string, maxItems = 500): string[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`Campo '${fieldName}' deve ser uma lista.`);
  }
  if (value.length > maxItems) {
    throw new RangeError(`Campo '${fieldName}' excede o limite de ${maxItems} itens.`);
  }
  return value.map((item, idx) => assertNonEmptyString(item, `${fieldName}[${idx}]`));
}

export function assertOptionalBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === undefined || value === null) return fallback;
  throw new TypeError('Valor booleano inválido.');
}
