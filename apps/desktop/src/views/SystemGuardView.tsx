import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Copy,
  EyeOff,
  FileWarning,
  Flame,
  FolderSearch,
  Globe,
  HardDrive,
  Lock,
  Network,
  Power,
  Search,
  Shield,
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
  SkeletonRows,
  Tabs,
  useToast,
  type TabItem,
} from '../components/ui/index.js';
import { RadialGauge } from '../components/charts/RadialGauge.js';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.js';
import { TiltSurface } from '../components/motion/TiltSurface.js';
import { formatTime } from '../lib/format.js';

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

const CATEGORY_COLORS: Record<CleanTarget['category'], string> = {
  Sistema: 'var(--nx-accent-fg)',
  Navegadores: 'var(--nx-info)',
  Logs: 'var(--nx-warning)',
  Cache: 'var(--nx-iris)',
};

const SystemGuardViewInner: React.FC<Props> = ({ requestedTab }) => {
  const { toast } = useToast();
  const [tab, setTab] = useState<SystemSubTab>('cleaner');

  const [targets, setTargets] = useState<CleanTarget[]>([]);
  const [cleanCategory, setCleanCategory] = useState<CleanCategoryFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<CleanResult | null>(null);

  const [dupFolder, setDupFolder] = useState('');
  const [dupLoading, setDupLoading] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateGroup[]>([]);
  const [dupNotice, setDupNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [pendingDuplicateFile, setPendingDuplicateFile] = useState<{ groupId: string; file: string } | null>(null);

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
  const [confirmTrashOpen, setConfirmTrashOpen] = useState(false);
  const [pendingAutostartRemove, setPendingAutostartRemove] = useState<{ name: string; location: string } | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState<{ message: string; failed: string[] } | null>(null);
  const [targetsLoading, setTargetsLoading] = useState(false);
  const [updatesError, setUpdatesError] = useState<string | null>(null);

  const [shields, setShields] = useState<ShieldStatus | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [urlChecking, setUrlChecking] = useState(false);
  const [urlResult, setUrlResult] = useState<UrlCheckResult | null>(null);

  const [antiTrack, setAntiTrack] = useState<AntiTrackItem[]>([]);
  const [antiSelected, setAntiSelected] = useState<Set<string>>(new Set());
  const [orphans, setOrphans] = useState<OrphanEntry[]>([]);

  const [eventLogs, setEventLogs] = useState<SystemEventLogEntry[]>([]);
  const [eventFilter, setEventFilter] = useState<'all' | 'error' | 'warning'>('all');
  const [softwareUpdates, setSoftwareUpdates] = useState<SoftwareUpdateEntry[]>([]);
  const [updatesMeta, setUpdatesMeta] = useState<Pick<SoftwareUpdatesResult, 'checkedAt' | 'fromCache' | 'warnings'> | null>(null);
  const [updatesSourceFilter, setUpdatesSourceFilter] = useState<'all' | 'APT' | 'Flatpak' | 'winget'>('all');
  const [updatesQuery, setUpdatesQuery] = useState('');
  const [updatesLoading, setUpdatesLoading] = useState(false);

  useEffect(() => {
    if (requestedTab?.tab) setTab(requestedTab.tab);
  }, [requestedTab]);

  const runSafely = async (action: () => Promise<void>, fallbackMessage: string) => {
    try {
      await action();
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : fallbackMessage });
    }
  };

  const loadTargets = async () => {
    const list: CleanTarget[] = await window.nexus.analyzeCleanTargets();
    setTargets(list);
    setSelectedIds(new Set(list.filter((t) => t.exists && t.sizeBytes > 0).map((t) => t.id)));
  };

  const loadQuarantine = async () => {
    const items = await window.nexus.listQuarantine();
    setQuarantine(Array.isArray(items) ? items : []);
  };

  const loadAutostart = async () => {
    const items = await window.nexus.listAutostart();
    setAutostart(Array.isArray(items) ? items : []);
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
    setUpdatesError(null);
    try {
      const res = await window.nexus.checkSoftwareUpdates(forceRefresh ? { forceRefresh: true } : undefined);
      setSoftwareUpdates(res.items);
      setUpdatesMeta({
        checkedAt: res.checkedAt,
        fromCache: res.fromCache,
        warnings: res.warnings,
      });
    } catch (err) {
      setUpdatesError(err instanceof Error ? err.message : 'Falha ao verificar atualizações do sistema.');
    } finally {
      setUpdatesLoading(false);
    }
  };

  const loadInitialState = async () => {
    setBootLoading(true);
    setBootError(null);
    const checks: Array<[string, Promise<unknown>]> = [
      ['targets', loadTargets()],
      ['quarantine', loadQuarantine()],
      ['autostart', loadAutostart()],
      ['privacy', loadPrivacyAndShields()],
      ['updates', loadSoftwareUpdates()],
      ['externalAv', window.nexus.externalAvStatus().then(setExtAv).catch(() => setExtAv(null))],
    ];
    const outcomes = await Promise.allSettled(checks.map(([, promise]) => promise));
    const failed = outcomes.flatMap((item, index) =>
      item.status === 'rejected' ? [checks[index]?.[0] ?? 'unknown'] : []
    );
    if (failed.length > 0) {
      const detail = outcomes
        .flatMap((item) => (item.status === 'rejected' ? [item.reason] : []))
        .map((reason) => (reason instanceof Error ? reason.message : String(reason)))
        .filter(Boolean)
        .slice(0, 2)
        .join(' · ');
      setBootError({
        message: `${failed.length} de ${checks.length} leituras falharam${detail ? `: ${detail}` : '.'}`,
        failed,
      });
    }
    setBootLoading(false);
  };

  const isSectionFailed = (key: string) => bootError?.failed.includes(key) ?? false;

  const sectionUnavailable = (message: string) => (
    <div className="p-5">
      <p className="text-xs" style={{ color: 'var(--nx-text-secondary)' }}>
        {message}
      </p>
    </div>
  );

  useEffect(() => {
    void loadInitialState();
  }, []);

  const filteredTargets = useMemo(() => {
    if (cleanCategory === 'all') return targets;
    return targets.filter((t) => t.category === cleanCategory);
  }, [targets, cleanCategory]);

  const selectedBytes = useMemo(
    () => targets.filter((t) => selectedIds.has(t.id)).reduce((acc, t) => acc + t.sizeBytes, 0),
    [targets, selectedIds]
  );

  const totalRecoverableBytes = useMemo(
    () => targets.filter((t) => t.exists).reduce((acc, t) => acc + t.sizeBytes, 0),
    [targets]
  );

  const categoryBreakdown = useMemo(() => {
    const categories: CleanTarget['category'][] = ['Sistema', 'Navegadores', 'Logs', 'Cache'];
    return categories.map((cat) => {
      const bytes = targets
        .filter((t) => t.exists && t.category === cat)
        .reduce((acc, t) => acc + t.sizeBytes, 0);
      const pct = totalRecoverableBytes > 0 ? (bytes / totalRecoverableBytes) * 100 : 0;
      return { cat, bytes, pct, color: CATEGORY_COLORS[cat] };
    });
  }, [targets, totalRecoverableBytes]);

  const activeShieldsCount = shields
    ? Number(shields.fileShield) + Number(shields.webShield) + Number(shields.behaviorShield)
    : 0;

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
    try {
      const res = await window.nexus.cleanTargets(Array.from(selectedIds));
      setCleanResult(res);
      await loadTargets();
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao executar limpeza.' });
    } finally {
      setCleaning(false);
    }
  };

  const handleFindDuplicates = async () => {
    const folder = dupFolder || (await window.nexus.selectFolder('Selecionar pasta para procurar duplicados'));
    if (!folder) return;
    setDupFolder(folder);
    setDupLoading(true);
    try {
      const groups = await window.nexus.findDuplicates(folder, 50);
      setDuplicates(Array.isArray(groups) ? groups : []);
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao calcular duplicados.' });
    } finally {
      setDupLoading(false);
    }
  };

  const handleConfirmShred = async () => {
    setShredConfirmOpen(false);
    if (!shredPath || shredding) return;
    setShredding(true);
    try {
      const res = await window.nexus.shredFile(shredPath);
      setShredResult(res);
      if (res.success) setShredPath('');
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao destruir ficheiro.' });
    } finally {
      setShredding(false);
    }
  };

  const handleScan = async (customFolder?: string) => {
    setScanning(true);
    setClamNotice(null);
    try {
      setScanSummary(await window.nexus.runScan(customFolder));
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao executar scan.' });
    } finally {
      setScanning(false);
    }
  };

  const handleClamScan = async () => {
    const dir = await window.nexus.selectFolder('Escolher pasta para scan ClamAV');
    if (!dir) return;
    setScanning(true);
    setClamNotice(null);
    try {
      const res = await window.nexus.runClamScan(dir);
      if (!res.ok) {
        setClamNotice({ tone: 'error', text: res.output || 'Falha ao executar clamscan.' });
      } else {
        setClamNotice({
          tone: res.infected ? 'warning' : 'success',
          text: res.infected
            ? `ClamAV detetou ameaças:\n${res.output || dir}`
            : 'ClamAV concluído sem deteções na pasta selecionada.',
        });
      }
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao comunicar com ClamAV.' });
    } finally {
      setScanning(false);
    }
  };

  const handleInspectNetwork = async () => {
    setNetLoading(true);
    try {
      setNetResult(await window.nexus.inspectNetwork());
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao inspecionar rede local.' });
    } finally {
      setNetLoading(false);
    }
  };

  const handleConfirmQuarantineDuplicate = async () => {
    const target = pendingDuplicateFile;
    setPendingDuplicateFile(null);
    if (!target) return;
    setDupNotice(null);
    try {
      const res = await window.nexus.quarantineFile(target.file);
      if (!res.success) {
        throw new Error(res.error ?? 'Não foi possível mover o ficheiro para a quarentena.');
      }
      setDuplicates((prev) =>
        prev
          .map((item) =>
            item.id === target.groupId ? { ...item, files: item.files.filter((f) => f !== target.file) } : item
          )
          .filter((item) => item.files.length > 1)
      );
      setDupNotice({
        tone: 'success',
        text: `Cópia movida para a quarentena (AES-256-GCM): ${target.file}`,
      });
      await loadQuarantine();
    } catch (err) {
      setDupNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Falha ao mover a cópia para a quarentena.',
      });
    }
  };

  const handleReloadTargets = async () => {
    setTargetsLoading(true);
    await runSafely(loadTargets, 'Falha ao analisar as pastas de limpeza.');
    setTargetsLoading(false);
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
    <div className="space-y-6">
      <PageHeader
        eyebrow="Defesa, Higiene & Integridade"
        icon={<Shield className="w-4 h-4" />}
        title="Sistema & Proteção"
        description="Limpeza multiplataforma, duplicados SHA-256, destruição DoD 5220.22-M, escudos em tempo real e quarentena cifrada."
      />

      {/* Live Defense Posture Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <TiltSurface className="nx-raised overflow-hidden">
          <button
            type="button"
            onClick={() => setTab('shields')}
            className="w-full p-4 text-left space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="nx-kicker">Escudos Ativos</span>
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: activeShieldsCount === 3 ? 'var(--nx-success)' : 'var(--nx-warning)' }}
                aria-hidden="true"
              />
            </div>
            <div className="nx-kpi text-2xl font-semibold">
              <AnimatedNumber value={activeShieldsCount} /> <span className="text-sm font-normal" style={{ color: 'var(--nx-text-muted)' }}>/ 3</span>
            </div>
            <div className="text-[11px]" style={{ color: 'var(--nx-text-secondary)' }}>
              {shields ? `${shields.signaturesCount} assinaturas` : 'A carregar motor...'}
            </div>
          </button>
        </TiltSurface>

        <TiltSurface className="nx-raised overflow-hidden">
          <button
            type="button"
            onClick={() => setTab('cleaner')}
            className="w-full p-4 text-left space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="nx-kicker">Espaço Recuperável</span>
              <HardDrive className="w-3.5 h-3.5" style={{ color: 'var(--nx-accent-fg)' }} aria-hidden="true" />
            </div>
            <div className="nx-kpi text-2xl font-semibold">
              {formatBytes(totalRecoverableBytes)}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--nx-text-secondary)' }}>
              {targets.filter((t) => t.exists && t.sizeBytes > 0).length} alvos com dados
            </div>
          </button>
        </TiltSurface>

        <TiltSurface className="nx-raised overflow-hidden">
          <button
            type="button"
            onClick={() => setTab('scanner')}
            className="w-full p-4 text-left space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="nx-kicker">Cofre Quarentena</span>
              <Lock className="w-3.5 h-3.5" style={{ color: quarantine.length > 0 ? 'var(--nx-warning)' : 'var(--nx-text-muted)' }} aria-hidden="true" />
            </div>
            <div className="nx-kpi text-2xl font-semibold">
              <AnimatedNumber value={quarantine.length} />
            </div>
            <div className="text-[11px]" style={{ color: 'var(--nx-text-secondary)' }}>
              AES-256-GCM isolado
            </div>
          </button>
        </TiltSurface>

        <TiltSurface className="nx-raised overflow-hidden">
          <button
            type="button"
            onClick={() => setTab('updates')}
            className="w-full p-4 text-left space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="nx-kicker">Updates Pendentes</span>
              <ArrowDownToLine className="w-3.5 h-3.5" style={{ color: 'var(--nx-info)' }} aria-hidden="true" />
            </div>
            <div className="nx-kpi text-2xl font-semibold">
              <AnimatedNumber value={softwareUpdates.length} />
            </div>
            <div className="text-[11px]" style={{ color: 'var(--nx-text-secondary)' }}>
              APT / Flatpak / winget
            </div>
          </button>
        </TiltSurface>
      </div>

      <Tabs
        items={tabItems}
        activeId={tab}
        onChange={setTab}
        ariaLabel="Secções de Sistema e Proteção"
        idPrefix="nx-sys"
      />

      {bootError && (
        <Notice tone="error" title="Falha ao carregar o estado do sistema">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{bootError.message}</span>
            <Button size="sm" variant="secondary" loading={bootLoading} onClick={() => void loadInitialState()}>
              Tentar novamente
            </Button>
          </div>
        </Notice>
      )}

      {tab === 'cleaner' && (
        <div
          id="nx-sys-panel-cleaner"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-cleaner"
          className="space-y-4"
        >
          {/* Proportional Category Storage Spectrum Bar */}
          {totalRecoverableBytes > 0 && (
            <div className="nx-surface p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="nx-kicker">Distribuição por Categoria</span>
                <span className="font-mono tabular-nums" style={{ color: 'var(--nx-text-secondary)' }}>
                  Total analisado: <strong style={{ color: 'var(--nx-text-primary)' }}>{formatBytes(totalRecoverableBytes)}</strong>
                </span>
              </div>
              <div
                className="h-2.5 w-full rounded-full overflow-hidden flex gap-0.5"
                style={{ backgroundColor: 'var(--nx-bg-subtle)' }}
                aria-label="Distribuição proporcional de espaço recuperável por categoria"
              >
                {categoryBreakdown.map(
                  (item) =>
                    item.pct > 0 && (
                      <div
                        key={item.cat}
                        style={{ width: `${item.pct}%`, backgroundColor: item.color }}
                        title={`${item.cat}: ${formatBytes(item.bytes)}`}
                      />
                    )
                )}
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[11px] tabular-nums">
                {categoryBreakdown.map((item) => (
                  <span key={item.cat} className="inline-flex items-center gap-1.5" style={{ color: 'var(--nx-text-secondary)' }}>
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }} aria-hidden="true" />
                    <span>{item.cat}:</span>
                    <strong className="font-mono" style={{ color: 'var(--nx-text-primary)' }}>{formatBytes(item.bytes)}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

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
              <Button variant="secondary" size="sm" loading={targetsLoading} onClick={() => void handleReloadTargets()}>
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
            {bootLoading ? (
              <div className="p-5">
                <SkeletonRows rows={6} label="A analisar alvos de limpeza" />
              </div>
            ) : isSectionFailed('targets') ? (
              sectionUnavailable('Não foi possível analisar os alvos de limpeza. Use "Tentar novamente" no aviso acima.')
            ) : filteredTargets.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title="Sem alvos de limpeza para este filtro"
                  description="Nenhuma pasta de cache, log ou navegador corresponde aos critérios atuais."
                  action={
                    <Button size="sm" variant="secondary" onClick={() => void handleReloadTargets()}>
                      Reanalisar pastas
                    </Button>
                  }
                />
              </div>
            ) : (
              filteredTargets.map((t) => (
                <label
                  key={t.id}
                  className="flex items-center justify-between px-5 py-3.5 text-sm cursor-pointer nx-hover-row"
                  style={{ borderColor: 'var(--nx-border)' }}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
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
                      <div className="text-xs font-mono truncate max-w-xl mt-0.5" style={{ color: 'var(--nx-text-muted)' }}>
                        {t.path}
                      </div>
                    </div>
                  </div>
                  <div className="text-right tabular-nums text-xs shrink-0 pl-4">
                    <div className="font-semibold font-mono">{t.exists ? formatBytes(t.sizeBytes) : 'Inexistente'}</div>
                    <div style={{ color: 'var(--nx-text-muted)' }}>{t.fileCount} ficheiros</div>
                  </div>
                </label>
              ))
            )}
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
          <div className="nx-surface p-4 flex flex-wrap gap-2.5 items-center">
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void runSafely(async () => {
                  const dir = await window.nexus.selectFolder('Pasta para análise de duplicados');
                  if (dir) setDupFolder(dir);
                }, 'Falha ao abrir o seletor de pastas.')
              }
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

          {dupNotice && <Notice tone={dupNotice.tone}>{dupNotice.text}</Notice>}

          {duplicates.length === 0 ? (
            <EmptyState
              icon={<Copy className="w-5 h-5" />}
              title={dupLoading ? 'A comparar ficheiros...' : 'Nenhum grupo duplicado'}
              description="Selecione uma pasta para executar o algoritmo de 3 fases (tamanho, 4 KB e SHA-256 completo)."
            />
          ) : (
            <div className="space-y-3">
              {duplicates.map((g) => (
                <div key={g.id} className="p-4 nx-surface space-y-2.5">
                  <div className="flex justify-between text-xs" style={{ color: 'var(--nx-text-muted)' }}>
                    <span className="font-mono">SHA-256: {g.sha256.slice(0, 16)}...</span>
                    <span className="tabular-nums font-mono font-semibold">{formatBytes(g.sizeBytes)} cada</span>
                  </div>
                  <div className="divide-y" style={{ borderColor: 'var(--nx-border)' }}>
                    {g.files.map((file, idx) => (
                      <div key={file} className="flex items-center justify-between text-xs py-2 gap-3" style={{ borderColor: 'var(--nx-border)' }}>
                        <span className="font-mono truncate">{file}</span>
                        {idx === 0 ? (
                          <Badge tone="success">Original</Badge>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setPendingDuplicateFile({ groupId: g.id, file })}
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
          className="space-y-4"
        >
          {/* 3-Pass DoD 5220.22-M Protocol Stepper */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              { step: '01', title: 'Passagem 0x00', desc: 'Sobrescrita integral do setor com zeros binários.' },
              { step: '02', title: 'Passagem 0xFF', desc: 'Inversão total de bits para neutralizar remanescência.' },
              { step: '03', title: 'Entropia CSPRNG', desc: 'Ruído criptográfico, truncate(0) e renomeação aleatória.' },
            ].map((item) => (
              <div key={item.step} className="nx-raised p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="nx-kicker">Protocolo DoD</span>
                  <span className="font-mono text-xs font-semibold" style={{ color: 'var(--nx-accent-fg)' }}>
                    {item.step}
                  </span>
                </div>
                <div className="text-sm font-semibold nx-display">{item.title}</div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--nx-text-secondary)' }}>
                  {item.desc}
                </p>
              </div>
            ))}
          </div>

          <div className="p-5 nx-surface space-y-4">
            <Notice tone="warning" title="Operação irreversível">
              O Shredder sobrescreve o conteúdo físico 3 vezes (DoD 5220.22-M) antes de eliminar a entrada do sistema de ficheiros.
            </Notice>
            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  void runSafely(async () => {
                    const file = await window.nexus.selectFile('Selecionar ficheiro para destruir permanentemente');
                    if (file) {
                      setShredPath(file);
                      setShredResult(null);
                    }
                  }, 'Falha ao abrir o seletor de ficheiros.')
                }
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
        </div>
      )}

      {tab === 'scanner' && (
        <div
          id="nx-sys-panel-scanner"
          role="tabpanel"
          aria-labelledby="nx-sys-tab-scanner"
          className="space-y-4"
        >
          <div className="nx-surface p-4 flex flex-wrap items-center gap-2.5">
            <Button variant="primary" size="sm" loading={scanning} onClick={() => void handleScan()}>
              {scanning ? 'A analisar...' : 'Scan Rápido (Downloads / Desktop / Temp)'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void runSafely(async () => {
                  const dir = await window.nexus.selectFolder('Escolher pasta para scan');
                  if (dir) await handleScan(dir);
                }, 'Falha ao abrir o seletor de pastas.')
              }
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
              <Button
                variant="danger"
                size="sm"
                onClick={() =>
                  void runSafely(async () => {
                    await window.nexus.cancelScan();
                  }, 'Falha ao cancelar o scan.')
                }
              >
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
            <div className="p-4 nx-surface space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span>
                  Analisados: <strong className="tabular-nums font-mono">{scanSummary.scannedFiles}</strong> ficheiros
                </span>
                <span className="tabular-nums font-mono text-xs" style={{ color: 'var(--nx-text-muted)' }}>
                  {scanSummary.durationMs} ms
                </span>
              </div>
              {scanSummary.threats.length === 0 ? (
                <Notice tone="success">Nenhuma assinatura ou heurística suspeita detetada.</Notice>
              ) : (
                scanSummary.threats.map((th) => (
                  <div
                    key={th.filePath}
                    className="p-3 rounded-[var(--nx-radius-md)] border flex items-center justify-between gap-3"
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
                      onClick={() =>
                        void runSafely(async () => {
                          const res = await window.nexus.quarantineFile(th.filePath);
                          if (!res.success) {
                            throw new Error(res.error ?? 'Não foi possível isolar o ficheiro.');
                          }
                          await loadQuarantine();
                        }, 'Falha ao isolar o ficheiro.')
                      }
                    >
                      Isolar
                    </Button>
                  </div>
                ))
              )}
            </div>
          )}

          <div className="nx-surface overflow-hidden">
            <div className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2 text-sm font-semibold" style={{ borderColor: 'var(--nx-border)' }}>
              <span className="flex items-center gap-2 nx-display">
                <Lock className="w-4 h-4" style={{ color: 'var(--nx-warning)' }} aria-hidden="true" />
                <span>Cofre de Quarentena (AES-256-GCM)</span>
              </span>
              {quarantine.length > 0 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
                  <label htmlFor="nx-quarantine-search" className="sr-only">
                    Pesquisar ficheiros em quarentena
                  </label>
                  <input
                    id="nx-quarantine-search"
                    value={quarantineQuery}
                    onChange={(e) => setQuarantineQuery(e.target.value)}
                    placeholder="Filtrar cofre..."
                    className="nx-input pl-8 py-1 text-xs w-48 font-normal"
                  />
                </div>
              )}
            </div>
            {bootLoading ? (
              <div className="p-5">
                <SkeletonRows rows={3} label="A carregar o cofre de quarentena" />
              </div>
            ) : isSectionFailed('quarantine') ? (
              sectionUnavailable('Não foi possível ler o cofre de quarentena. Use "Tentar novamente" no aviso acima.')
            ) : filteredQuarantine.length === 0 ? (
              <div className="p-5">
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
                  <div key={item.id} className="px-5 py-3.5 flex items-center justify-between text-xs gap-3 nx-hover-row" style={{ borderColor: 'var(--nx-border)' }}>
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-medium text-[13px] flex items-center gap-2">
                        <span>{item.fileName}</span>
                        <Badge tone="danger">{item.threatName}</Badge>
                      </div>
                      <div className="font-mono truncate" style={{ color: 'var(--nx-text-muted)' }}>
                        {item.originalPath}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          void runSafely(async () => {
                            await window.nexus.restoreQuarantine(item.id);
                            await loadQuarantine();
                          }, 'Falha ao restaurar o ficheiro.')
                        }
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
          <div className="flex items-center justify-between gap-3">
            <Button variant="primary" size="sm" loading={netLoading} onClick={() => void handleInspectNetwork()}>
              <Network className="w-4 h-4" aria-hidden="true" />
              <span>{netLoading ? 'A inspecionar gateway...' : 'Inspecionar Rede Local'}</span>
            </Button>
          </div>

          {netResult ? (
            <div className="p-5 nx-surface grid grid-cols-1 md:grid-cols-[auto_minmax(0,1fr)] gap-6 items-center text-sm">
              <div className="flex flex-col items-center gap-2">
                <RadialGauge
                  value={netResult.score}
                  size={104}
                  strokeWidth={8}
                  tone={netResult.score >= 80 ? 'success' : netResult.score >= 50 ? 'warning' : 'danger'}
                  label="Pontuação de segurança de rede"
                  centerLabel={
                    <div className="leading-none">
                      <div className="nx-kpi text-2xl font-semibold">{netResult.score}</div>
                      <div className="text-[10px] font-mono" style={{ color: 'var(--nx-text-muted)' }}>/ 100</div>
                    </div>
                  }
                />
                <Badge tone={netResult.isSecure ? 'success' : 'warning'}>
                  {netResult.isSecure ? 'Perímetro Seguro' : 'Atenção'}
                </Badge>
              </div>

              <div className="space-y-4 min-w-0">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
                  <div className="nx-subtle p-3">
                    <span className="nx-kicker block">IP Local</span>
                    <strong className="font-mono text-sm mt-0.5 block">{netResult.localIp}</strong>
                  </div>
                  <div className="nx-subtle p-3">
                    <span className="nx-kicker block">Gateway</span>
                    <strong className="font-mono text-sm mt-0.5 block">{netResult.gateway}</strong>
                  </div>
                  <div className="nx-subtle p-3">
                    <span className="nx-kicker block">Adaptador</span>
                    <strong className="text-sm mt-0.5 block truncate">{netResult.adapterName}</strong>
                  </div>
                </div>
                <MeterBar
                  value={netResult.score}
                  tone={netResult.score >= 80 ? 'success' : netResult.score >= 50 ? 'warning' : 'danger'}
                  label="Pontuação de segurança de rede"
                />
                <div className="text-xs" style={{ color: 'var(--nx-text-secondary)' }}>
                  Portas abertas no gateway:{' '}
                  <strong className="font-mono" style={{ color: 'var(--nx-text-primary)' }}>
                    {netResult.openPorts.length === 0
                      ? 'Nenhuma porta crítica exposta'
                      : netResult.openPorts.map((p) => `${p.port} (${p.name})`).join(', ')}
                  </strong>
                </div>
              </div>
            </div>
          ) : (
            <EmptyState
              icon={<Wifi className="w-5 h-5" />}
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
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void runSafely(loadPrivacyAndShields, 'Falha ao atualizar a análise de privacidade.')}
                >
                  Reanalisar
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={antiSelected.size === 0}
                  onClick={() =>
                    void runSafely(async () => {
                      const res = await window.nexus.antiTrackClean(Array.from(antiSelected));
                      toast({
                        tone: 'success',
                        text: `Anti-Track concluído: ${res.cleaned} itens limpos (${formatBytes(res.freedBytes)}).`,
                      });
                      await loadPrivacyAndShields();
                    }, 'Falha ao limpar os itens de anti-track.')
                  }
                >
                  Limpar Selecionados ({antiSelected.size})
                </Button>
              </div>
            }
            flush
          >
            <div className="divide-y divide-[color:var(--nx-border)]">
              {bootLoading ? (
                <div className="p-5">
                  <SkeletonRows rows={4} label="A analisar dados de anti-track" />
                </div>
              ) : isSectionFailed('privacy') ? (
                sectionUnavailable('Não foi possível analisar os dados de privacidade. Use "Tentar novamente" no aviso acima.')
              ) : antiTrack.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    title="Sem dados de anti-track"
                    description="Nenhum perfil de navegador ou cache detetado para análise nesta máquina."
                  />
                </div>
              ) : (
                antiTrack.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-center justify-between px-5 py-3.5 text-sm cursor-pointer nx-hover-row"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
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
                    <span className="text-xs font-mono tabular-nums shrink-0 pl-3">
                      {item.exists ? formatBytes(item.sizeBytes) : 'Inexistente'}
                    </span>
                  </label>
                ))
              )}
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
                  onClick={() =>
                    void runSafely(async () => {
                      const res = await window.nexus.orphansClean(orphans.map((o) => o.path));
                      toast({ tone: 'success', text: `${res.cleaned} órfãos removidos com segurança.` });
                      await loadPrivacyAndShields();
                    }, 'Falha ao remover os órfãos do sistema.')
                  }
                >
                  Remover Todos ({orphans.length})
                </Button>
              ) : undefined
            }
          >
            {bootLoading ? (
              <div className="p-4">
                <SkeletonRows rows={3} label="A carregar órfãos do sistema" />
              </div>
            ) : isSectionFailed('privacy') ? (
              sectionUnavailable('Não foi possível analisar os órfãos do sistema. Use "Tentar novamente" no aviso acima.')
            ) : orphans.length === 0 ? (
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
          {bootLoading && !shields && (
            <div className="p-5 nx-surface">
              <SkeletonRows rows={3} label="A carregar estado dos escudos" />
            </div>
          )}

          {!bootLoading && !shields && isSectionFailed('privacy') && (
            <div className="nx-surface">
              {sectionUnavailable('Não foi possível carregar o estado dos escudos. Use "Tentar novamente" no aviso acima.')}
            </div>
          )}

          {shields && (
            <Panel
              title="Escudos em Tempo Real (Avast Engine)"
              titleId="nx-sys-sh-title"
              description={`Base de assinaturas ${shields.signaturesVersion} (${shields.signaturesCount} regras ativas) • ${shields.blockedCount} deteções bloqueadas`}
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void runSafely(async () => {
                      const next = await window.nexus.shieldsUpdateDefs();
                      setShields(next);
                      toast({
                        tone: 'info',
                        text: `Regras heurísticas locais revalidadas (${next.signaturesCount} regras • v${next.signaturesVersion}).`,
                      });
                    }, 'Falha ao atualizar as definições dos escudos.')
                  }
                >
                  Revalidar Regras Locais
                </Button>
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {(
                  [
                    ['fileShield', 'Escudo de Ficheiros', `Vigia em direto: ${shields.watchedPaths.join(', ') || 'Pasta de utilizador'}`],
                    ['webShield', 'Escudo Web & Phishing', 'Inspeção de URLs, IPs diretos e certificados HTTP/HTTPS'],
                    ['behaviorShield', 'Escudo de Comportamento', 'Bloqueio heurístico de duplas extensões e scripts camuflados'],
                  ] as const
                ).map(([key, label, desc]) => {
                  const active = shields[key];
                  return (
                    <div
                      key={key}
                      className="nx-raised p-4 flex flex-col justify-between gap-4"
                      style={{
                        borderColor: active ? 'rgba(52, 211, 153, 0.25)' : 'var(--nx-border)',
                      }}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <Badge tone={active ? 'success' : 'neutral'}>
                            {active ? 'Ativo' : 'Pausado'}
                          </Badge>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={active}
                            aria-label={`Alternar ${label}`}
                            onClick={() =>
                              void runSafely(async () => {
                                setShields(await window.nexus.shieldsToggle(key, !active));
                              }, 'Falha ao alternar o escudo.')
                            }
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
                        <div className="font-semibold text-sm nx-display">{label}</div>
                        <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--nx-text-secondary)' }}>
                          {desc}
                        </p>
                      </div>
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
                } catch (err) {
                  toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao verificar o URL.' });
                } finally {
                  setUrlChecking(false);
                }
              }}
              className="flex flex-col sm:flex-row gap-2.5"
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
                <Notice
                  tone={urlResult.safe ? 'success' : urlResult.risk === 'Alto' ? 'error' : 'warning'}
                  title={`Risco ${urlResult.risk}${urlResult.statusCode ? ` (HTTP ${urlResult.statusCode})` : ''}`}
                >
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
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void runSafely(loadPrivacyAndShields, 'Falha ao atualizar os logs de eventos.')}
            >
              Atualizar Logs
            </Button>
          </div>
          <div className="nx-surface divide-y divide-[color:var(--nx-border)] max-h-[28rem] overflow-y-auto text-xs">
            {bootLoading ? (
              <div className="p-5">
                <SkeletonRows rows={5} label="A carregar logs de eventos" />
              </div>
            ) : (
              (() => {
                if (isSectionFailed('privacy')) {
                  return sectionUnavailable('Não foi possível ler os logs de eventos. Use "Tentar novamente" no aviso acima.');
                }
                const visibleLogs = eventLogs.filter((ev) => {
                  if (eventFilter === 'error') return ev.level === 'error' || ev.level === 'critical';
                  if (eventFilter === 'warning') return ev.level === 'warning';
                  return true;
                });
                if (visibleLogs.length === 0) {
                  return (
                    <div className="p-5">
                      <EmptyState
                        title={eventLogs.length === 0 ? 'Sem eventos do sistema' : 'Sem eventos para este filtro'}
                        description={
                          eventLogs.length === 0
                            ? 'Erros, avisos e eventos críticos recolhidos do sistema aparecerão aqui.'
                            : 'Altere o filtro para ver os restantes eventos.'
                        }
                      />
                    </div>
                  );
                }
                return visibleLogs.map((ev, idx) => (
                  <div key={idx} className="px-5 py-3 flex items-start justify-between gap-3 nx-hover-row">
                    <div className="min-w-0 space-y-1">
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
                ));
              })()
            )}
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
                    {formatTime(updatesMeta.checkedAt)}
                  </Badge>
                )}
                <Button size="sm" variant="secondary" loading={updatesLoading} onClick={() => void loadSoftwareUpdates(true)}>
                  Atualizar Agora
                </Button>
              </div>
            }
            flush
          >
            <div className="px-5 py-3.5 border-b border-[color:var(--nx-border)] flex flex-wrap items-center justify-between gap-2">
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
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[color:var(--nx-text-muted)]" aria-hidden="true" />
                  <label htmlFor="nx-updates-search" className="sr-only">
                    Filtrar pacotes pendentes
                  </label>
                  <input
                    id="nx-updates-search"
                    value={updatesQuery}
                    onChange={(e) => setUpdatesQuery(e.target.value)}
                    placeholder="Filtrar pacote..."
                    className="nx-input pl-8 py-1 text-xs w-44"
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
                      toast({ tone: 'info', text: `Comando copiado para terminal: ${cmd}` });
                    }}
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copiar Comando</span>
                  </Button>
                )}
              </div>
            </div>

            {updatesMeta && updatesMeta.warnings.length > 0 && (
              <div className="p-4 border-b border-[color:var(--nx-border)]">
                <Notice tone="warning" title="Avisos da verificação">
                  {updatesMeta.warnings.join(' | ')}
                </Notice>
              </div>
            )}

            {updatesError && (
              <div className="p-4 border-b border-[color:var(--nx-border)]">
                <Notice tone="error" title="Falha ao verificar atualizações">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{updatesError}</span>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={updatesLoading}
                      onClick={() => void loadSoftwareUpdates(true)}
                    >
                      Tentar novamente
                    </Button>
                  </div>
                </Notice>
              </div>
            )}

            {(() => {
              const q = updatesQuery.trim().toLowerCase();
              const visibleUpdates = softwareUpdates.filter((u) => {
                if (updatesSourceFilter !== 'all' && u.source !== updatesSourceFilter) return false;
                if (q && !u.name.toLowerCase().includes(q)) return false;
                return true;
              });
              if (updatesLoading && softwareUpdates.length === 0) {
                return (
                  <div className="p-5">
                    <SkeletonRows rows={4} label="A verificar atualizações do sistema" />
                  </div>
                );
              }
              if (visibleUpdates.length === 0) {
                return (
                  <div className="p-5">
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
                    <div key={`${u.name}_${idx}`} className="px-5 py-3 flex items-center justify-between gap-3 nx-hover-row">
                      <div className="min-w-0">
                        <div className="font-semibold text-[13px] truncate">{u.name}</div>
                        <div className="font-mono text-[color:var(--nx-text-muted)] mt-0.5">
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
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void runSafely(loadAutostart, 'Falha ao atualizar a lista de arranque.')}
              >
                Atualizar Lista de Arranque
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setConfirmTrashOpen(true)}>
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Esvaziar Reciclagem / Trash</span>
              </Button>
            </div>
          </div>

          <div className="nx-surface overflow-hidden divide-y" style={{ borderColor: 'var(--nx-border)' }}>
            {bootLoading ? (
              <div className="p-5">
                <SkeletonRows rows={4} label="A carregar entradas de arranque" />
              </div>
            ) : isSectionFailed('autostart') ? (
              sectionUnavailable('Não foi possível ler as entradas de arranque. Use "Tentar novamente" no aviso acima.')
            ) : filteredAutostart.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title={autostart.length === 0 ? 'Sem entradas de arranque detetadas' : 'Sem correspondências no arranque'}
                  description="Programas configurados para iniciar com o utilizador (Run / XDG autostart) aparecerão aqui."
                />
              </div>
            ) : (
              filteredAutostart.map((entry) => (
                <div
                  key={`${entry.name}_${entry.location}`}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 text-xs nx-hover-row"
                  style={{ borderColor: 'var(--nx-border)' }}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm">{entry.name}</div>
                    <div className="font-mono truncate mt-0.5" style={{ color: 'var(--nx-text-muted)' }}>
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
        open={pendingDuplicateFile !== null}
        danger
        title="Mover a cópia para a quarentena?"
        description={`A cópia "${pendingDuplicateFile?.file ?? ''}" será movida para o cofre cifrado (AES-256-GCM) e pode ser restaurada a partir do Scanner & Quarentena.`}
        confirmLabel="Mover para quarentena"
        onConfirm={() => void handleConfirmQuarantineDuplicate()}
        onCancel={() => setPendingDuplicateFile(null)}
      />

      <ConfirmDialog
        open={deleteQuarantineId !== null}
        danger
        title="Eliminar permanentemente da quarentena"
        description="Esta ação apaga o ficheiro cifrado do cofre de forma definitiva."
        confirmLabel="Eliminar"
        onConfirm={async () => {
          if (deleteQuarantineId) {
            await runSafely(async () => {
              await window.nexus.deleteQuarantine(deleteQuarantineId);
              await loadQuarantine();
            }, 'Falha ao eliminar o item da quarentena.');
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
          await runSafely(async () => {
            const res = await window.nexus.emptyTrash();
            toast({
              tone: res.success ? 'success' : 'error',
              text: res.success ? 'Lixo do sistema esvaziado.' : `Erro: ${res.error ?? 'operação falhou'}`,
            });
          }, 'Falha ao esvaziar a reciclagem.');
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
          await runSafely(async () => {
            const res = await window.nexus.removeAutostart(target.name, target.location);
            toast({
              tone: res.success ? 'success' : 'error',
              text: res.success ? `Removido: ${target.name}` : `Erro: ${res.error ?? 'operação falhou'}`,
            });
            await loadAutostart();
          }, 'Falha ao remover a entrada de arranque.');
        }}
        onCancel={() => setPendingAutostartRemove(null)}
      />
    </div>
  );
};

export const SystemGuardView = React.memo(SystemGuardViewInner);
