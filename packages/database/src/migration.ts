import fs from 'node:fs';
import path from 'node:path';
import type { LegacyMigrationPreview, LegacyMigrationResult, RadarReport, VoiceEngine } from '@nexus/contracts';
import type { NexusDatabase } from './index.js';

function readJsonArraySafe(filePath: string): unknown[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Inspeciona não-destrutivamente ficheiros JSON legados dos projetos existentes para pré-visualizar migração.
 */
export function inspectLegacySources(projectsRootDir: string): LegacyMigrationPreview {
  const candidates = [
    {
      id: 'astrians-projects',
      label: 'AStriansBase — Projetos Alojados',
      filePath: path.join(projectsRootDir, 'AStriansBase', 'astrians-projects.json'),
    },
    {
      id: 'meuccleaner-history',
      label: 'MeuCCleaner — Histórico de Segurança',
      filePath: path.join(projectsRootDir, 'MeuCCleaner', 'security-history.json'),
    },
    {
      id: 'clonador-metadata',
      label: 'Clonador de Voz — Metadados de Áudio',
      filePath: path.join(projectsRootDir, 'clonador_voz', 'audios_gerados', 'metadata.json'),
    },
    {
      id: 'invest-radar',
      label: 'INVEst — Radar Financeiro Atual',
      filePath: path.join(projectsRootDir, 'INVEst', 'radar_today.json'),
    },
  ];

  return {
    rootDir: projectsRootDir,
    sources: candidates.map((c) => {
      const exists = fs.existsSync(c.filePath);
      let itemCount = 0;
      if (exists) {
        try {
          const raw = JSON.parse(fs.readFileSync(c.filePath, 'utf8')) as unknown;
          if (Array.isArray(raw)) {
            itemCount = raw.length;
          } else if (raw && typeof raw === 'object' && 'opportunities' in raw && Array.isArray((raw as { opportunities: unknown[] }).opportunities)) {
            itemCount = (raw as { opportunities: unknown[] }).opportunities.length;
          } else if (raw && typeof raw === 'object') {
            itemCount = 1;
          }
        } catch {
          itemCount = 0;
        }
      }
      return { ...c, exists, itemCount };
    }),
  };
}

/**
 * Importa dados legados para o SQLite unificado sem apagar ou alterar os ficheiros originais.
 */
export function runLegacyMigration(
  db: NexusDatabase,
  projectsRootDir: string,
  extraJsonPaths: { astriansProjects?: string; securityHistory?: string; quarantineIndex?: string } = {}
): LegacyMigrationResult {
  const errors: string[] = [];
  let importedProjects = 0;
  let importedAuditLogs = 0;
  let importedQuarantine = 0;

  const astriansPath =
    extraJsonPaths.astriansProjects ?? path.join(projectsRootDir, 'AStriansBase', 'astrians-projects.json');
  for (const item of readJsonArraySafe(astriansPath)) {
    try {
      const p = item as Record<string, unknown>;
      if (typeof p.path !== 'string' || typeof p.name !== 'string') continue;
      db.upsertHostedProject({
        id: typeof p.id === 'string' ? p.id : `proj_${Date.now()}_${importedProjects}`,
        name: p.name,
        projectPath: p.path,
        type: (p.type as 'static' | 'vite-react' | 'node-api' | 'fullstack') ?? 'static',
        typeName: typeof p.typeName === 'string' ? p.typeName : 'Projeto Importado',
        port: Number(p.port) || 4000 + importedProjects,
        backendPort: Number(p.backendPort) || 5000 + importedProjects,
        buildRequired: Boolean(p.buildRequired),
        buildCommand: typeof p.buildCommand === 'string' ? p.buildCommand : null,
        hasBackend: Boolean(p.hasBackend),
        backendEntry: typeof p.backendEntry === 'string' ? p.backendEntry : null,
        packageScripts: {},
        createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
      });
      importedProjects++;
    } catch (err) {
      errors.push(`Erro ao importar projeto: ${(err as Error).message}`);
    }
  }

  if (extraJsonPaths.securityHistory) {
    for (const item of readJsonArraySafe(extraJsonPaths.securityHistory)) {
      try {
        const log = item as Record<string, unknown>;
        db.addAuditLog({
          moduleId: 'legacy-ccleaner',
          action: String(log.action ?? 'Evento importado'),
          severity: 'info',
          details: String(log.details ?? ''),
        });
        importedAuditLogs++;
      } catch (err) {
        errors.push(`Erro ao importar log: ${(err as Error).message}`);
      }
    }
  }

  if (extraJsonPaths.quarantineIndex) {
    for (const item of readJsonArraySafe(extraJsonPaths.quarantineIndex)) {
      try {
        const q = item as Record<string, unknown>;
        if (typeof q.id !== 'string' || typeof q.fileName !== 'string') continue;
        db.insertQuarantineItem({
          id: q.id,
          fileName: q.fileName,
          originalPath: String(q.originalPath ?? ''),
          vaultFileName: String(q.vaultFileName ?? ''),
          threatName: String(q.threatName ?? 'Item Legado'),
          severity: String(q.severity ?? 'Média'),
          description: String(q.description ?? ''),
          sha256: String(q.sha256 ?? ''),
          fileSize: Number(q.fileSize ?? 0),
          quarantinedAt: String(q.quarantinedAt ?? new Date().toISOString()),
        });
        importedQuarantine++;
      } catch (err) {
        errors.push(`Erro ao importar quarentena: ${(err as Error).message}`);
      }
    }
  }

  const radarPath = path.join(projectsRootDir, 'INVEst', 'radar_today.json');
  if (fs.existsSync(radarPath)) {
    try {
      const report = JSON.parse(fs.readFileSync(radarPath, 'utf8')) as RadarReport;
      if (report && Array.isArray(report.opportunities)) {
        db.insertInvestRun({ ...report, providerUsed: 'legacy-import' }, 'legacy_radar_today');
      }
    } catch (err) {
      errors.push(`Erro ao importar radar_today.json: ${(err as Error).message}`);
    }
  }

  const voiceMetaPath = path.join(projectsRootDir, 'clonador_voz', 'audios_gerados', 'metadata.json');
  for (const item of readJsonArraySafe(voiceMetaPath)) {
    try {
      const v = item as Record<string, unknown>;
      const filename = String(v.filename ?? '');
      if (!filename) continue;
      const audioFile = path.join(projectsRootDir, 'clonador_voz', 'audios_gerados', filename);
      const sizeBytes = fs.existsSync(audioFile) ? fs.statSync(audioFile).size : 0;
      const engineRaw = String(v.engine ?? '').toLowerCase();
      const engine: VoiceEngine = engineRaw.includes('eleven')
        ? 'elevenlabs'
        : engineRaw.includes('xtts')
          ? 'xtts'
          : 'f5';
      db.insertVoiceGeneration({
        id: `legacy_voice_${filename}`,
        engine,
        voiceName: String(v.engine ?? 'Voz Legada'),
        textPreview: String(v.preview_text ?? ''),
        fileName: filename,
        filePath: audioFile,
        sizeBytes,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      errors.push(`Erro ao importar áudio legado: ${(err as Error).message}`);
    }
  }

  db.addAuditLog({
    moduleId: 'migration',
    action: 'Migração não-destrutiva executada',
    severity: errors.length > 0 ? 'warning' : 'info',
    details: `Projetos: ${importedProjects}, Logs: ${importedAuditLogs}, Quarentena: ${importedQuarantine}`,
  });

  return {
    success: errors.length === 0,
    importedProjects,
    importedAuditLogs,
    importedQuarantine,
    errors,
  };
}
