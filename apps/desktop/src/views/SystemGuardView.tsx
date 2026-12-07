import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Copy,
  EyeOff,
  FileWarning,
  Flame,
  FolderSearch,
  Globe,
  Lock,
  Network,
  Power,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wifi,
} from 'lucide-react';
import type {
  AntiTrackItem,
  CleanResult,
  CleanTarget,
  DuplicateGroup,
  ExternalAvStatus,
  NetworkInspectionResult,
  OrphanEntry,
  QuarantineItem,
  ScanSummary,
  ShieldStatus,
  ShredResult,
  SoftwareUpdateEntry,
  SoftwareUpdatesResult,
  SystemEventLogEntry,
  UrlCheckResult,
} from '@nexus/contracts';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  FilterPills,
  MeterBar,
  Notice,
  PageHeader,
  Panel,
  Tabs,
  type TabItem,
} from '../components/ui/index.js';

export type SystemSubTab =
  | 'cleaner'
  | 'antitrack'
  | 'duplicates'
  | 'shredder'
  | 'scanner'
  | 'shields'
  | 'network'
  | 'eventlogs'
  | 'updates'
  | 'startup';
type CleanCategoryFilter = 'all' | CleanTarget['category'];

interface Props {
  requestedTab?: { tab: SystemSubTab; nonce: number } | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SystemGuardView: React.FC<Props> = ({ requestedTab }) => {
  const [tab, setTab] = useState<SystemSubTab>('cleaner');

  const [targets, setTargets] = useState<CleanTarget[]>([]);
  const [cleanCategory, setCleanCategory] = useState<CleanCategoryFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<CleanResult | null>(null);

  const [dupFolder, setDupFolder] = useState('');
  const [dupLoading, setDupLoading] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateGroup[]>([]);

  const [shredPath, setShredPath] = useState('');
  const [shredding, setShredding] = useState(false);
  const [shredConfirmOpen, setShredConfirmOpen] = useState(false);
  const [shredResult, setShredResult] = useState<ShredResult | null>(null);

  const [scanning, setScanning] = useState(false);
  const [scanSummary, setScanSummary] = useState<ScanSummary | null>(null);
  const [quarantine, setQuarantine] = useState<QuarantineItem[]>([]);
  const [quarantineQuery, setQuarantineQuery] = useState('');
  const [deleteQuarantineId, setDeleteQuarantineId] = useState<string | null>(null);
  const [extAv, setExtAv] = useState<ExternalAvStatus | null>(null);
  const [clamNotice, setClamNotice] = useState<{ tone: 'info' | 'success' | 'warning' | 'error'; text: string } | null>(null);

  const [netLoading, setNetLoading] = useState(false);
  const [netResult, setNetResult] = useState<NetworkInspectionResult | null>(null);

  const [autostart, setAutostart] = useState<Array<{ name: string; command: string; location: string; removable: boolean }>>([]);
  const [autostartQuery, setAutostartQuery] = useState('');
  const [startupMsg, setStartupMsg] = useState<string | null>(null);
  const [confirmTrashOpen, setConfirmTrashOpen] = useState(false);
  const [pendingAutostartRemove, setPendingAutostartRemove] = useState<{ name: string; location: string } | null>(null);
  const [guardError, setGuardError] = useState<string | null>(null);

  // MeuCCleaner & AvastClone extras
  const [shields, setShields] = useState<ShieldStatus | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [urlChecking, setUrlChecking] = useState(false);
  const [urlResult, setUrlResult] = useState<UrlCheckResult | null>(null);

  const [antiTrack, setAntiTrack] = useState<AntiTrackItem[]>([]);
  const [antiSelected, setAntiSelected] = useState<Set<string>>(new Set());
  const [antiMsg, setAntiMsg] = useState<string | null>(null);
  const [orphans, setOrphans] = useState<OrphanEntry[]>([]);

  const [eventLogs, setEventLogs] = useState<SystemEventLogEntry[]>([]);
  const [eventFilter, setEventFilter] = useState<'all' | 'error' | 'warning'>('all');
  const [softwareUpdates, setSoftwareUpdates] = useState<SoftwareUpdateEntry[]>([]);
  const [updatesMeta, setUpdatesMeta] = useState<Pick<SoftwareUpdatesResult, 'checkedAt' | 'fromCache' | 'warnings'> | null>(null);
  const [updatesSourceFilter, setUpdatesSourceFilter] = useState<'all' | 'APT' | 'Flatpak' | 'winget'>('all');
  const [updatesQuery, setUpdatesQuery] = useState('');
  const [updatesNotice, setUpdatesNotice] = useState<string | null>(null);
  const [updatesLoading, setUpdatesLoading] = useState(false);

  useEffect(() => {
    if (requestedTab?.tab) setTab(requestedTab.tab);
  }, [requestedTab]);

  const loadTargets = async () => {
    const list: CleanTarget[] = await window.nexus.analyzeCleanTargets();
    setTargets(list);
    setSelectedIds(new Set(list.filter((t) => t.exists && t.sizeBytes > 0).map((t) => t.id)));
  };

  const loadQuarantine = async () => {
    setQuarantine(await window.nexus.listQuarantine());
  };

  const loadAutostart = async () => {
    setAutostart(await window.nexus.listAutostart());
  };

  const loadPrivacyAndShields = async () => {
    const [sh, at, orp, ev]: [ShieldStatus, AntiTrackItem[], OrphanEntry[], SystemEventLogEntry[]] =
      await Promise.all([
        window.nexus.shieldsStatus(),
        window.nexus.antiTrackScan(),
        window.nexus.orphansScan(),
        window.nexus.eventLogsList(),
      ]);
    setShields(sh);
    setAntiTrack(at);
    setAntiSelected(new Set(at.filter((a) => a.exists && a.sizeBytes > 0).map((a) => a.id)));
    setOrphans(orp);
    setEventLogs(ev);
  };

  const loadSoftwareUpdates = async (forceRefresh = false) => {
    setUpdatesLoading(true);
    setUpdatesNotice(null);
    try {
      const res = await window.nexus.checkSoftwareUpdates(forceRefresh ? { forceRefresh: true } : undefined);
      setSoftwareUpdates(res.items);
      setUpdatesMeta({
        checkedAt: res.checkedAt,
        fromCache: res.fromCache,
        warnings: res.warnings,
      });
    } finally {
      setUpdatesLoading(false);
    }
  };

  useEffect(() => {
    void loadTargets();
    void loadQuarantine();
    void loadAutostart();
    void loadPrivacyAndShields();
    void loadSoftwareUpdates();
    void window.nexus.externalAvStatus().then(setExtAv).catch(() => {});
  }, []);

  const filteredTargets = useMemo(() => {
    if (cleanCategory === 'all') return targets;
    return targets.filter((t) => t.category === cleanCategory);
  }, [targets, cleanCategory]);

  const selectedBytes = useMemo(
    () => targets.filter((t) => selectedIds.has(t.id)).reduce((acc, t) => acc + t.sizeBytes, 0),
    [targets, selectedIds]
  );

  const filteredQuarantine = useMemo(() => {
    const q = quarantineQuery.trim().toLowerCase();
    if (!q) return quarantine;
    return quarantine.filter(
      (item) =>
        item.fileName.toLowerCase().includes(q) ||
        item.threatName.toLowerCase().includes(q) ||
        item.originalPath.toLowerCase().includes(q)
    );
  }, [quarantine, quarantineQuery]);

  const filteredAutostart = useMemo(() => {
    const q = autostartQuery.trim().toLowerCase();
    if (!q) return autostart;
    return autostart.filter(
      (entry) => entry.name.toLowerCase().includes(q) || entry.command.toLowerCase().includes(q)
    );
  }, [autostart, autostartQuery]);

  const handleRunClean = async () => {
    if (selectedIds.size === 0 || cleaning) return;
    setCleaning(true);
    setGuardError(null);
    try {
      const res = await window.nexus.cleanTargets(Array.from(selectedIds));
      setCleanResult(res);
      await loadTargets();
    } catch (err) {
      setGuardError(err instanceof Error ? err.message : 'Falha ao executar limpeza.');
    } finally {
      setCleaning(false);
    }
  };

  const handleFindDuplicates = async () => {
    const folder = dupFolder || (await window.nexus.selectFolder('Selecionar pasta para procurar duplicados'));
    if (!folder) return;
    setDupFolder(folder);
    setDupLoading(true);
    setGuardError(null);
    try {
      setDuplicates(await window.nexus.findDuplicates(folder, 50));
    } catch (err) {
      setGuardError(err instanceof Error ? err.message : 'Falha ao calcular duplicados.');
    } finally {
      setDupLoading(false);
    }
  };

  const handleConfirmShred = async () => {
    setShredConfirmOpen(false);
    if (!shredPath || shredding) return;
    setShredding(true);
    setGuardError(null);
    try {
      const res = await window.nexus.shredFile(shredPath);
      setShredResult(res);
      if (res.success) setShredPath('');
    } catch (err) {
      setGuardError(err instanceof Error ? err.message : 'Falha ao destruir ficheiro.');
    } finally {
      setShredding(false);
    }
  };

  const handleScan = async (customFolder?: string) => {
    setScanning(true);
    setClamNotice(null);
    setGuardError(null);
    try {
      setScanSummary(await window.nexus.runScan(customFolder));
    } catch (err) {
      setGuardError(err instanceof Error ? err.message : 'Falha ao executar scan.');
    } finally {
      setScanning(false);
    }
  };

  const handleClamScan = async () => {
    const dir = await window.nexus.selectFolder('Escolher pasta para scan ClamAV');
    if (!dir) return;
    setScanning(true);
    setClamNotice(null);
    setGuardError(null);
    try {
      const res = await window.nexus.runClamScan(dir);
      if (!res.ok) {
        setClamNotice({ tone: 'error', text: res.error ?? 'Falha ao executar clamscan.' });
      } else {
        setClamNotice({
          tone: res.infectedFiles.length > 0 ? 'warning' : 'success',
          text:
            res.infectedFiles.length > 0
              ? `ClamAV detetou ${res.infectedFiles.length} ficheiro(s) suspeito(s): ${res.infectedFiles.join(', ')}`
              : 'ClamAV concluído sem deteções na pasta selecionada.',
        });
      }
    } catch (err) {
      setGuardError(err instanceof Error ? err.message : 'Falha ao comunicar com ClamAV.');
    } finally {
      setScanning(false);
    }
  };

  const handleInspectNetwork = async () => {
    setNetLoading(true);
    setGuardError(null);
    try {
      setNetResult(await window.nexus.inspectNetwork());
    } catch (err) {
      setGuardError(err instanceof Error ? err.message : 'Falha ao inspecionar rede local.');
    } finally {
      setNetLoading(false);
    }
  };

  const tabItems: TabItem<SystemSubTab>[] = [
    { id: 'cleaner', label: 'Limpeza & Caches', icon: Trash2, count: targets.filter((t) => t.exists && t.sizeBytes > 0).length },
    { id: 'antitrack', label: 'Anti-Track & Órfãos', icon: EyeOff, count: antiTrack.filter((a) => a.exists).length + orphans.length || undefined },
    { id: 'shields', label: 'Escudos & URL', icon: ShieldCheck },
    { id: 'scanner', label: 'Scanner & Quarentena', icon: ShieldAlert, count: quarantine.length || undefined },
    { id: 'duplicates', label: 'Duplicados SHA-256', icon: Copy, count: duplicates.length || undefined },
    { id: 'shredder', label: 'Shredder DoD', icon: Flame },
    { id: 'network', label: 'Rede & Portas', icon: Wifi },
    { id: 'eventlogs', label: 'Logs de Eventos', icon: FileWarning, count: eventLogs.length || undefined },
    { id: 'updates', label: 'Updates Software', icon: ArrowDownToLine, count: softwareUpdates.length || undefined },
    { id: 'startup', label: 'Arranque & Lixo', icon: Power, count: autostart.length || undefined },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sistema & Proteção"
        description="Limpeza multiplataforma, duplicados por SHA-256 completo, destruição DoD 5220.22-M, quarentena AES-256-GCM e arranque."
      />

      <Tabs
        items={tabItems}
        activeId={tab}
        onChange={(next) => {
          setGuardError(null);
          setTab(next);
        }}
        ariaLabel="Secções de Sistema e Proteção"
        idPrefix="nx-sys"
      />

      {guardError && <Notice tone="error">{guardError}</Notice>}

      {tab === 'cleaner' && (
        <div
          id="nx-sys-panel-cleaner"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-cleaner"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterPills<CleanCategoryFilter>
              ariaLabel="Filtrar alvos de limpeza por categoria"
              activeId={cleanCategory}
              onChange={setCleanCategory}
              items={[
                { id: 'all', label: 'Todas', count: targets.length },
                { id: 'Sistema', label: 'Sistema', count: targets.filter((t) => t.category === 'Sistema').length },
                { id: 'Navegadores', label: 'Navegadores', count: targets.filter((t) => t.category === 'Navegadores').length },
                { id: 'Logs', label: 'Logs', count: targets.filter((t) => t.category === 'Logs').length },
                { id: 'Cache', label: 'Cache', count: targets.filter((t) => t.category === 'Cache').length },
              ]}
            />

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void loadTargets()}>
                Reanalisar Pastas
              </Button>
              <Button variant="primary" size="sm" loading={cleaning} onClick={() => void handleRunClean()} disabled={selectedIds.size === 0}>
                {cleaning ? 'A limpar...' : `Limpar (${selectedIds.size} • ${formatBytes(selectedBytes)})`}
              </Button>
            </div>
          </div>

          {cleanResult && (
            <Notice tone="success" title="Limpeza concluída">
              {cleanResult.cleanedFiles} ficheiros removidos ({formatBytes(cleanResult.cleanedBytes)}).
            </Notice>
          )}

          <div className="nx-surface overflow-hidden divide-y" style={{ borderColor: 'var(--nx-border)' }}>
            {filteredTargets.map((t) => (
              <label
                key={t.id}
                className="flex items-center justify-between px-4 py-3 text-sm cursor-pointer hover:bg-[color:var(--nx-bg-hover)] transition-colors"
                style={{ borderColor: 'var(--nx-border)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    aria-label={`Selecionar ${t.name}`}
                    disabled={!t.exists}
                    checked={selectedIds.has(t.id)}
                    onChange={(e) => {
                      const next = new Set(selectedIds);
                      if (e.target.checked) next.add(t.id);
                      else next.delete(t.id);
                      setSelectedIds(next);
                    }}
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-sm flex items-center gap-2">
                      <span>{t.name}</span>
                      <Badge tone="neutral">{t.category}</Badge>
                    </div>
                    <div className="text-xs font-mono truncate max-w-xl" style={{ color: 'var(--nx-text-muted)' }}>
                      {t.path}
                    </div>
                  </div>
                </div>
                <div className="text-right tabular-nums text-xs shrink-0 pl-4">
                  <div className="font-semibold">{t.exists ? formatBytes(t.sizeBytes) : 'Inexistente'}</div>
                  <div style={{ color: 'var(--nx-text-muted)' }}>{t.fileCount} ficheiros</div>
                </div>
              </label>
            ))}
          </div>
        </div>
      )}

      {tab === 'duplicates' && (
        <div
          id="nx-sys-panel-duplicates"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-duplicates"
          className="space-y-4"
        >
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const dir = await window.nexus.selectFolder('Pasta para análise de duplicados');
                if (dir) setDupFolder(dir);
              }}
            >
              <FolderSearch className="w-4 h-4" aria-hidden="true" />
              <span>Escolher Pasta</span>
            </Button>
            <input
              aria-label="Pasta selecionada para duplicados"
              readOnly
              value={dupFolder}
              placeholder="Nenhuma pasta selecionada..."
              className="nx-input flex-1 min-w-[200px] font-mono text-xs"
            />
            <Button variant="primary" size="sm" loading={dupLoading} onClick={() => void handleFindDuplicates()}>
              {dupLoading ? 'A calcular SHA-256...' : 'Procurar Duplicados'}
            </Button>
          </div>

          {duplicates.length === 0 ? (
            <EmptyState
              icon={<Copy className="w-7 h-7" />}
              title={dupLoading ? 'A comparar ficheiros...' : 'Nenhum grupo duplicado'}
              description="Selecione uma pasta para executar o algoritmo de 3 fases (tamanho, 4 KB e SHA-256 completo)."
            />
          ) : (
            <div className="space-y-3">
              {duplicates.map((g) => (
                <div key={g.id} className="p-4 nx-surface space-y-2">
                  <div className="flex justify-between text-xs" style={{ color: 'var(--nx-text-muted)' }}>
                    <span className="font-mono">SHA-256: {g.sha256.slice(0, 16)}...</span>
                    <span className="tabular-nums font-semibold">{formatBytes(g.sizeBytes)} cada</span>
                  </div>
                  <div className="divide-y" style={{ borderColor: 'var(--nx-border)' }}>
                    {g.files.map((file, idx) => (
                      <div key={file} className="flex items-center justify-between text-xs py-1.5 gap-3" style={{ borderColor: 'var(--nx-border)' }}>
                        <span className="font-mono truncate">{file}</span>
                        {idx === 0 ? (
                          <Badge tone="success">Original</Badge>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              await window.nexus.deleteFile(file);
                              setDuplicates((prev) =>
                                prev
                                  .map((item) => (item.id === g.id ? { ...item, files: item.files.filter((f) => f !== file) } : item))
                                  .filter((item) => item.files.length > 1)
                              );
                            }}
                            style={{ color: 'var(--nx-danger)' }}
                          >
                            Remover cópia
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'shredder' && (
        <div
          id="nx-sys-panel-shredder"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-shredder"
          className="p-5 nx-surface space-y-4"
        >
          <Notice tone="warning" title="Operação irreversível">
            O Shredder sobrescreve o conteúdo físico 3 vezes (0x00, 0xFF, aleatório criptográfico), trunca e renomeia antes de remover (DoD 5220.22-M).
          </Notice>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const file = await window.nexus.selectFile('Selecionar ficheiro para destruir permanentemente');
                if (file) {
                  setShredPath(file);
                  setShredResult(null);
                }
              }}
            >
              Selecionar Ficheiro
            </Button>
            <input
              aria-label="Caminho do ficheiro para destruir"
              readOnly
              value={shredPath}
              placeholder="Nenhum ficheiro selecionado"
              className="nx-input flex-1 min-w-[200px] font-mono text-xs"
            />
            <Button variant="danger" size="sm" loading={shredding} onClick={() => setShredConfirmOpen(true)} disabled={!shredPath}>
              {shredding ? 'A destruir...' : 'Destruir Ficheiro'}
            </Button>
          </div>
          {shredResult && (
            <Notice tone={shredResult.success ? 'success' : 'error'}>
              {shredResult.success ? `Ficheiro ${shredResult.fileName} obliterado com sucesso.` : shredResult.error}
            </Notice>
          )}
        </div>
      )}

      {tab === 'scanner' && (
        <div
          id="nx-sys-panel-scanner"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-scanner"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" loading={scanning} onClick={() => void handleScan()}>
              {scanning ? 'A analisar...' : 'Scan Rápido (Downloads / Desktop / Temp)'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const dir = await window.nexus.selectFolder('Escolher pasta para scan');
                if (dir) await handleScan(dir);
              }}
              disabled={scanning}
            >
              Scan Direcionado
            </Button>
            {extAv?.clamscanAvailable && (
              <Button variant="secondary" size="sm" onClick={() => void handleClamScan()} disabled={scanning}>
                ClamAV Direcionado
              </Button>
            )}
            {scanning && (
              <Button variant="danger" size="sm" onClick={() => void window.nexus.cancelScan()}>
                Cancelar
              </Button>
            )}
            {extAv && (
              <div className="ml-auto flex items-center gap-2">
                <Badge tone={extAv.clamscanAvailable ? 'success' : 'neutral'}>
                  ClamAV: {extAv.clamscanAvailable ? 'Disponível' : 'Ausente'}
                </Badge>
                <Badge tone={extAv.yaraAvailable ? 'success' : 'neutral'}>
                  YARA: {extAv.yaraAvailable ? 'Disponível' : 'Ausente'}
                </Badge>
              </div>
            )}
          </div>

          {clamNotice && <Notice tone={clamNotice.tone}>{clamNotice.text}</Notice>}

          {scanSummary && (
            <div className="p-4 nx-surface space-y-2 text-sm">
              <div className="flex justify-between">
                <span>
                  Analisados: <strong className="tabular-nums">{scanSummary.scannedFiles}</strong> ficheiros
                </span>
                <span className="tabular-nums text-xs" style={{ color: 'var(--nx-text-muted)' }}>
                  {scanSummary.durationMs} ms
                </span>
              </div>
              {scanSummary.threats.length === 0 ? (
                <Notice tone="success">Nenhuma assinatura ou heurística suspeita detetada.</Notice>
              ) : (
                scanSummary.threats.map((th) => (
                  <div
                    key={th.filePath}
                    className="p-3 rounded-md border flex items-center justify-between gap-3"
                    style={{ backgroundColor: 'var(--nx-danger-soft)', borderColor: 'var(--nx-danger)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-xs" style={{ color: 'var(--nx-danger)' }}>
                        {th.threatName}
                      </div>
                      <div className="text-xs font-mono truncate">{th.filePath}</div>
                    </div>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={async () => {
                        await window.nexus.quarantineFile(th.filePath);
                        await loadQuarantine();
                      }}
                    >
                      Isolar
                    </Button>
                  </div>
                ))
              )}
            </div>
          )}

          <div className="nx-surface overflow-hidden">
            <div className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-sm font-semibold" style={{ borderColor: 'var(--nx-border)' }}>
              <span className="flex items-center gap-2">
                <Lock className="w-4 h-4" style={{ color: 'var(--nx-warning)' }} aria-hidden="true" />
                <span>Cofre de Quarentena (AES-256-GCM)</span>
              </span>
              {quarantine.length > 0 && (
                <div className="relative">
                  <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
                  <label htmlFor="nx-quarantine-search" className="sr-only">
                    Pesquisar ficheiros em quarentena
                  </label>
                  <input
                    id="nx-quarantine-search"
                    value={quarantineQuery}
                    onChange={(e) => setQuarantineQuery(e.target.value)}
                    placeholder="Filtrar cofre..."
                    className="nx-input pl-7 py-1 text-xs w-44 font-normal"
                  />
                </div>
              )}
            </div>
            {filteredQuarantine.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title={quarantine.length === 0 ? 'Cofre vazio' : 'Sem correspondências na quarentena'}
                  description={
                    quarantine.length === 0
                      ? 'Ficheiros isolados serão cifrados em AES-256-GCM e listados aqui.'
                      : 'Limpe o filtro para ver todos os itens em quarentena.'
                  }
                />
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--nx-border)' }}>
                {filteredQuarantine.map((item) => (
                  <div key={item.id} className="px-4 py-3 flex items-center justify-between text-xs gap-3" style={{ borderColor: 'var(--nx-border)' }}>
                    <div className="min-w-0">
                      <div className="font-medium">
                        {item.fileName} — {item.threatName}
                      </div>
                      <div className="font-mono truncate" style={{ color: 'var(--nx-text-muted)' }}>
                        {item.originalPath}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await window.nexus.restoreQuarantine(item.id);
                          await loadQuarantine();
                        }}
                        style={{ color: 'var(--nx-accent-fg)' }}
                      >
                        Restaurar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteQuarantineId(item.id)}
                        style={{ color: 'var(--nx-danger)' }}
                      >
                        Excluir
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'network' && (
        <div
          id="nx-sys-panel-network"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-network"
          className="space-y-4"
        >
          <Button variant="primary" size="sm" loading={netLoading} onClick={() => void handleInspectNetwork()}>
            <Network className="w-4 h-4" aria-hidden="true" />
            <span>{netLoading ? 'A inspecionar gateway...' : 'Inspecionar Rede Local'}</span>
          </Button>

          {netResult ? (
            <div className="p-4 nx-surface space-y-3 text-sm">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
                <div>
                  <span className="text-xs block" style={{ color: 'var(--nx-text-muted)' }}>IP Local</span>
                  <strong>{netResult.localIp}</strong>
                </div>
                <div>
                  <span className="text-xs block" style={{ color: 'var(--nx-text-muted)' }}>Gateway</span>
                  <strong>{netResult.gateway}</strong>
                </div>
                <div>
                  <span className="text-xs block" style={{ color: 'var(--nx-text-muted)' }}>Adaptador</span>
                  <strong>{netResult.adapterName}</strong>
                </div>
                <div>
                  <span className="text-xs block" style={{ color: 'var(--nx-text-muted)' }}>Score</span>
                  <strong>{netResult.score}/100</strong>
                </div>
              </div>
              <MeterBar
                value={netResult.score}
                tone={netResult.score >= 80 ? 'success' : netResult.score >= 50 ? 'warning' : 'danger'}
                label="Pontuação de segurança de rede"
              />
              <div className="text-xs" style={{ color: 'var(--nx-text-secondary)' }}>
                Portas abertas no gateway:{' '}
                {netResult.openPorts.length === 0
                  ? 'Nenhuma porta crítica exposta'
                  : netResult.openPorts.map((p) => `${p.port} (${p.name})`).join(', ')}
              </div>
            </div>
          ) : (
            <EmptyState
              icon={<Wifi className="w-7 h-7" />}
              title="Inspeção ainda não executada"
              description="Analise o gateway local e verifique se portas sensíveis (Telnet, SMB, FTP, RDP) estão expostas."
            />
          )}
        </div>
      )}

      {tab === 'antitrack' && (
        <div
          id="nx-sys-panel-antitrack"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-antitrack"
          className="space-y-4"
        >
          <Panel
            title="Privacidade & Anti-Track de Navegadores"
            titleId="nx-sys-at-title"
            actions={
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => void loadPrivacyAndShields()}>
                  Reanalisar
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={antiSelected.size === 0}
                  onClick={async () => {
                    const res = await window.nexus.antiTrackClean(Array.from(antiSelected));
                    setAntiMsg(`Anti-Track concluído: ${res.cleaned} itens limpos (${formatBytes(res.freedBytes)}).`);
                    await loadPrivacyAndShields();
                  }}
                >
                  Limpar Selecionados ({antiSelected.size})
                </Button>
              </div>
            }
            flush
          >
            {antiMsg && (
              <div className="p-4 border-b border-[color:var(--nx-border)]">
                <Notice tone="success">{antiMsg}</Notice>
              </div>
            )}
            <div className="divide-y divide-[color:var(--nx-border)]">
              {antiTrack.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center justify-between px-4 py-3 text-sm cursor-pointer hover:bg-[color:var(--nx-bg-hover)]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${item.browser} ${item.kind}`}
                      disabled={!item.exists}
                      checked={antiSelected.has(item.id)}
                      onChange={(e) => {
                        const next = new Set(antiSelected);
                        if (e.target.checked) next.add(item.id);
                        else next.delete(item.id);
                        setAntiSelected(next);
                      }}
                    />
                    <div className="min-w-0">
                      <div className="font-medium text-sm">
                        {item.browser} — {item.kind}
                      </div>
                      <div className="text-xs font-mono truncate max-w-xl" style={{ color: 'var(--nx-text-muted)' }}>
                        {item.path}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs tabular-nums shrink-0 pl-3">
                    {item.exists ? formatBytes(item.sizeBytes) : 'Inexistente'}
                  </span>
                </label>
              ))}
            </div>
          </Panel>

          <Panel
            title="Atalhos Quebrados & Órfãos do Sistema"
            titleId="nx-sys-orp-title"
            actions={
              orphans.length > 0 ? (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    const res = await window.nexus.orphansClean(orphans.map((o) => o.path));
                    setAntiMsg(`${res.cleaned} órfãos removidos com segurança.`);
                    await loadPrivacyAndShields();
                  }}
                >
                  Remover Todos ({orphans.length})
                </Button>
              ) : undefined
            }
          >
            {orphans.length === 0 ? (
              <EmptyState title="Sem ficheiros ou atalhos órfãos" description="Nenhum symlink quebrado ou crash dump detetado." />
            ) : (
              <div className="divide-y divide-[color:var(--nx-border)] text-xs">
                {orphans.map((o) => (
                  <div key={o.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium">{o.kind}</div>
                      <div className="font-mono truncate text-[color:var(--nx-text-muted)]">{o.path}</div>
                    </div>
                    <Badge tone="warning">{o.reason}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === 'shields' && (
        <div
          id="nx-sys-panel-shields"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-shields"
          className="space-y-4"
        >
          {shields && (
            <Panel
              title="Escudos em Tempo Real (Avast Engine)"
              titleId="nx-sys-sh-title"
              description={`Base de assinaturas ${shields.signaturesVersion} (${shields.signaturesCount} regras ativas) • ${shields.blockedCount} deteções bloqueadas`}
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => setShields(await window.nexus.shieldsUpdateDefs())}
                >
                  Atualizar Definições
                </Button>
              }
            >
              <div className="divide-y divide-[color:var(--nx-border)] text-sm">
                {(
                  [
                    ['fileShield', 'Escudo de Ficheiros', `Vigia em direto: ${shields.watchedPaths.join(', ') || 'Pasta de utilizador'}`],
                    ['webShield', 'Escudo Web & Phishing', 'Inspeção de URLs, IPs diretos e certificados HTTP/HTTPS'],
                    ['behaviorShield', 'Escudo de Comportamento', 'Bloqueio heurístico de duplas extensões e scripts camuflados'],
                  ] as const
                ).map(([key, label, desc]) => {
                  const active = shields[key];
                  return (
                    <div key={key} className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <div className="font-medium">{label}</div>
                        <div className="text-xs text-[color:var(--nx-text-muted)]">{desc}</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={active}
                        aria-label={`Alternar ${label}`}
                        onClick={async () => setShields(await window.nexus.shieldsToggle(key, !active))}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                          active
                            ? 'bg-[color:var(--nx-accent)] border-[color:var(--nx-accent)]'
                            : 'bg-[color:var(--nx-bg-subtle)] border-[color:var(--nx-border-strong)]'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                            active ? 'translate-x-4' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </Panel>
          )}

          <Panel title="Verificador de Segurança de URL" titleId="nx-sys-url-title">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!urlInput.trim() || urlChecking) return;
                setUrlChecking(true);
                try {
                  setUrlResult(await window.nexus.checkUrlSafety(urlInput.trim()));
                } finally {
                  setUrlChecking(false);
                }
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <label htmlFor="nx-url-check" className="sr-only">
                Endereço URL para verificar
              </label>
              <input
                id="nx-url-check"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://exemplo.com..."
                className="nx-input flex-1 min-w-0 font-mono text-xs"
              />
              <Button type="submit" variant="primary" size="sm" loading={urlChecking} disabled={!urlInput.trim()}>
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Verificar URL</span>
              </Button>
            </form>
            {urlResult && (
              <div className="mt-3">
                <Notice tone={urlResult.safe ? 'success' : urlResult.risk === 'Alto' ? 'error' : 'warning'} title={`Risco ${urlResult.risk}${urlResult.statusCode ? ` (HTTP ${urlResult.statusCode})` : ''}`}>
                  {urlResult.reasons.join(' ')}
                </Notice>
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === 'eventlogs' && (
        <div
          id="nx-sys-panel-eventlogs"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-eventlogs"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterPills<'all' | 'error' | 'warning'>
              ariaLabel="Filtrar logs de eventos"
              activeId={eventFilter}
              onChange={setEventFilter}
              items={[
                { id: 'all', label: 'Todos', count: eventLogs.length },
                { id: 'error', label: 'Erros & Críticos', count: eventLogs.filter((e) => e.level === 'error' || e.level === 'critical').length },
                { id: 'warning', label: 'Avisos', count: eventLogs.filter((e) => e.level === 'warning').length },
              ]}
            />
            <Button size="sm" variant="secondary" onClick={() => void loadPrivacyAndShields()}>
              Atualizar Logs
            </Button>
          </div>
          <div className="nx-surface divide-y divide-[color:var(--nx-border)] max-h-[28rem] overflow-y-auto text-xs">
            {eventLogs
              .filter((ev) => {
                if (eventFilter === 'error') return ev.level === 'error' || ev.level === 'critical';
                if (eventFilter === 'warning') return ev.level === 'warning';
                return true;
              })
              .map((ev, idx) => (
                <div key={idx} className="px-4 py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Badge tone={ev.level === 'critical' || ev.level === 'error' ? 'danger' : ev.level === 'warning' ? 'warning' : 'neutral'}>
                        {ev.level}
                      </Badge>
                      <span className="font-mono font-medium">{ev.source}</span>
                    </div>
                    <div className="text-[color:var(--nx-text-secondary)] break-words">{ev.message}</div>
                  </div>
                  <span className="font-mono tabular-nums text-[color:var(--nx-text-muted)] shrink-0">
                    {ev.timestamp.slice(0, 19)}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      {tab === 'updates' && (
        <div
          id="nx-sys-panel-updates"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-updates"
          className="space-y-4"
        >
          <Panel
            title="Atualizações Disponíveis no Sistema"
            titleId="nx-sys-upd-title"
            description="Consulta real via APT/Flatpak (Linux) ou winget (Windows) com cache local de sessão (10 min)."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {updatesMeta && (
                  <Badge tone={updatesMeta.fromCache ? 'neutral' : 'success'}>
                    {updatesMeta.fromCache ? 'Cache de sessão' : 'Consulta recente'} •{' '}
                    {new Date(updatesMeta.checkedAt).toLocaleTimeString()}
                  </Badge>
                )}
                <Button size="sm" variant="secondary" loading={updatesLoading} onClick={() => void loadSoftwareUpdates(true)}>
                  Atualizar Agora
                </Button>
              </div>
            }
            flush
          >
            <div className="px-4 py-3 border-b border-[color:var(--nx-border)] flex flex-wrap items-center justify-between gap-2">
              <FilterPills<'all' | 'APT' | 'Flatpak' | 'winget'>
                ariaLabel="Filtrar atualizações por origem"
                activeId={updatesSourceFilter}
                onChange={setUpdatesSourceFilter}
                items={[
                  { id: 'all', label: 'Todos', count: softwareUpdates.length },
                  { id: 'APT', label: 'APT', count: softwareUpdates.filter((u) => u.source === 'APT').length },
                  { id: 'Flatpak', label: 'Flatpak', count: softwareUpdates.filter((u) => u.source === 'Flatpak').length },
                  { id: 'winget', label: 'winget', count: softwareUpdates.filter((u) => u.source === 'winget').length },
                ]}
              />
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[color:var(--nx-text-muted)]" aria-hidden="true" />
                  <label htmlFor="nx-updates-search" className="sr-only">
                    Filtrar pacotes pendentes
                  </label>
                  <input
                    id="nx-updates-search"
                    value={updatesQuery}
                    onChange={(e) => setUpdatesQuery(e.target.value)}
                    placeholder="Filtrar pacote..."
                    className="nx-input pl-7 py-1 text-xs w-44"
                  />
                </div>
                {softwareUpdates.length > 0 && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      const hasApt = softwareUpdates.some((u) => u.source === 'APT');
                      const hasFlat = softwareUpdates.some((u) => u.source === 'Flatpak');
                      const cmd = hasApt
                        ? `sudo apt update && sudo apt upgrade -y${hasFlat ? ' && flatpak update -y' : ''}`
                        : hasFlat
                          ? 'flatpak update -y'
                          : 'winget upgrade --all';
                      await navigator.clipboard?.writeText(cmd).catch(() => {});
                      setUpdatesNotice(`Comando copiado para terminal: ${cmd}`);
                    }}
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copiar Comando</span>
                  </Button>
                )}
              </div>
            </div>

            {updatesMeta && updatesMeta.warnings.length > 0 && (
              <div className="p-3 border-b border-[color:var(--nx-border)]">
                <Notice tone="warning" title="Avisos da verificação">
                  {updatesMeta.warnings.join(' | ')}
                </Notice>
              </div>
            )}
            {updatesNotice && (
              <div className="p-3 border-b border-[color:var(--nx-border)]">
                <Notice tone="info">{updatesNotice}</Notice>
              </div>
            )}

            {(() => {
              const q = updatesQuery.trim().toLowerCase();
              const visibleUpdates = softwareUpdates.filter((u) => {
                if (updatesSourceFilter !== 'all' && u.source !== updatesSourceFilter) return false;
                if (q && !u.name.toLowerCase().includes(q)) return false;
                return true;
              });
              if (visibleUpdates.length === 0) {
                return (
                  <div className="p-4">
                    <EmptyState
                      title={softwareUpdates.length === 0 ? 'Tudo atualizado ou sem lista pendente' : 'Sem pacotes para este filtro'}
                      description="Nenhuma atualização pendente correspondente ao filtro atual."
                    />
                  </div>
                );
              }
              return (
                <div className="divide-y divide-[color:var(--nx-border)] text-xs">
                  {visibleUpdates.map((u, idx) => (
                    <div key={`${u.name}_${idx}`} className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{u.name}</div>
                        <div className="font-mono text-[color:var(--nx-text-muted)]">
                          {u.currentVersion} → {u.availableVersion}
                        </div>
                      </div>
                      <Badge tone="accent">{u.source}</Badge>
                    </div>
                  ))}
                </div>
              );
            })()}
          </Panel>
        </div>
      )}

      {tab === 'startup' && (
        <div
          id="nx-sys-panel-startup"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-startup"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
              <label htmlFor="nx-startup-search" className="sr-only">
                Pesquisar entradas de arranque
              </label>
              <input
                id="nx-startup-search"
                value={autostartQuery}
                onChange={(e) => setAutostartQuery(e.target.value)}
                placeholder="Filtrar arranque..."
                className="nx-input pl-8 py-1.5 text-xs w-56"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void loadAutostart()}>
                Atualizar Lista de Arranque
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setConfirmTrashOpen(true)}>
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Esvaziar Reciclagem / Trash</span>
              </Button>
            </div>
          </div>

          {startupMsg && <Notice tone="info">{startupMsg}</Notice>}

          <div className="nx-surface overflow-hidden divide-y" style={{ borderColor: 'var(--nx-border)' }}>
            {filteredAutostart.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title={autostart.length === 0 ? 'Sem entradas de arranque detetadas' : 'Sem correspondências no arranque'}
                  description="Programas configurados para iniciar com o utilizador (Run / XDG autostart) aparecerão aqui."
                />
              </div>
            ) : (
              filteredAutostart.map((entry) => (
                <div
                  key={`${entry.name}_${entry.location}`}
                  className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                  style={{ borderColor: 'var(--nx-border)' }}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm">{entry.name}</div>
                    <div className="font-mono truncate" style={{ color: 'var(--nx-text-muted)' }}>
                      {entry.command}
                    </div>
                  </div>
                  {entry.removable ? (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => setPendingAutostartRemove({ name: entry.name, location: entry.location })}
                    >
                      Remover
                    </Button>
                  ) : (
                    <Badge tone="neutral">Sistema</Badge>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={shredConfirmOpen}
        danger
        title="Confirmar destruição irreversível"
        description={`O ficheiro "${shredPath}" será sobrescrito 3 vezes (DoD 5220.22-M) e não poderá ser recuperado.`}
        confirmLabel="Destruir permanentemente"
        onConfirm={() => void handleConfirmShred()}
        onCancel={() => setShredConfirmOpen(false)}
      />

      <ConfirmDialog
        open={deleteQuarantineId !== null}
        danger
        title="Eliminar permanentemente da quarentena"
        description="Esta ação apaga o ficheiro cifrado do cofre de forma definitiva."
        confirmLabel="Eliminar"
        onConfirm={async () => {
          if (deleteQuarantineId) {
            await window.nexus.deleteQuarantine(deleteQuarantineId);
            await loadQuarantine();
          }
          setDeleteQuarantineId(null);
        }}
        onCancel={() => setDeleteQuarantineId(null)}
      />

      <ConfirmDialog
        open={confirmTrashOpen}
        danger
        title="Esvaziar Reciclagem / Trash do sistema?"
        description="Todos os ficheiros atualmente na Reciclagem do utilizador serão removidos definitivamente."
        confirmLabel="Esvaziar agora"
        onConfirm={async () => {
          setConfirmTrashOpen(false);
          const res = await window.nexus.emptyTrash();
          setStartupMsg(res.success ? 'Lixo do sistema esvaziado.' : `Erro: ${res.error}`);
        }}
        onCancel={() => setConfirmTrashOpen(false)}
      />

      <ConfirmDialog
        open={pendingAutostartRemove !== null}
        danger
        title="Remover programa do arranque automático?"
        description={`A entrada "${pendingAutostartRemove?.name ?? ''}" deixará de iniciar automaticamente com a sessão.`}
        confirmLabel="Remover entrada"
        onConfirm={async () => {
          const target = pendingAutostartRemove;
          setPendingAutostartRemove(null);
          if (!target) return;
          const res = await window.nexus.removeAutostart(target.name, target.location);
          setStartupMsg(res.success ? `Removido: ${target.name}` : `Erro: ${res.error}`);
          await loadAutostart();
        }}
        onCancel={() => setPendingAutostartRemove(null)}
      />
    </div>
  );
};
