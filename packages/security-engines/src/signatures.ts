export interface HeuristicRule {
  id: string;
  name: string;
  severity: 'Baixa' | 'Média' | 'Alta' | 'Crítica';
  description: string;
  pattern: RegExp;
}

// Nota: Removido o hash de ficheiro vazio (e3b0c442...) presente no código legado que causava falsos positivos.
export const KNOWN_MALWARE_HASHES = new Set<string>([
  '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f', // EICAR SHA-256
  '44d88612fea8a8f36de82e1278abb02f', // EICAR MD5
]);

export const HEURISTIC_PATTERNS: HeuristicRule[] = [
  {
    id: 'HEUR_EICAR',
    name: 'Test:EICAR-Test-File [Test]',
    severity: 'Alta',
    description: 'Assinatura padrão internacional de teste EICAR detetada.',
    pattern: /X5O!P%@AP\[4\\PZX54\(P\^\)7CC\)7\}\$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!\$H\+H\*/i,
  },
  {
    id: 'HEUR_PS_OBFUSCATED',
    name: 'Script:ObfuscatedPowerShell [Susp]',
    severity: 'Crítica',
    description: 'Script PowerShell com execução oculta ou comando codificado.',
    pattern: /(powershell.*(-enc|-encodedcommand|invoke-expression|iex\s*\(|windowstyle\s*hidden))/i,
  },
  {
    id: 'HEUR_RANSOM_SHADOWS',
    name: 'Behavior:ShadowCopyDeletion [Ransom]',
    severity: 'Crítica',
    description: 'Comando típico de ransomware para apagar cópias de sombra do sistema.',
    pattern: /(vssadmin(\.exe)?\s+delete\s+shadows|wbadmin\s+delete\s+catalog|bcdedit.*recoveryenabled\s+no)/i,
  },
  {
    id: 'HEUR_REV_SHELL',
    name: 'Net:ReverseShell-Pattern [Susp]',
    severity: 'Crítica',
    description: 'Padrão de shell reversa TCP encontrado em script ou payload.',
    pattern: /(socket\.socket.*connect.*subprocess|nc\s+-e\s+(cmd\.exe|\/bin\/sh)|bash\s+-i\s*>&.*\/tcp\/)/i,
  },
];

export const SUSPICIOUS_PROCESS_NAMES = new Set<string>([
  'mimikatz',
  'mimikatz.exe',
  'xmrig',
  'xmrig.exe',
  'minerd',
  'minerd.exe',
  'ncat',
  'ncat.exe',
]);
