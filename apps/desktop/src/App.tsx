import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Binary,
  Camera,
  GraduationCap,
  LayoutDashboard,
  Menu,
  Mic,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Server,
  Settings,
  Shield,
  Sun,
  TrendingUp,
  Wrench,
  X,
} from 'lucide-react';
import type { AppSettings, AuditLogEntry, HostedProject, ModuleManifest, SystemStats, TaskRecord } from '@nexus/contracts';
import type { UpdateCheckResult } from '../electron/updater.js';
import { CommandPalette, type PaletteItem } from './components/CommandPalette.js';
import { ModuleErrorBoundary } from './components/ModuleErrorBoundary.js';
import { Notice } from './components/ui/Notice.js';
import { CloudHostView } from './views/CloudHostView.js';
import { DashboardView } from './views/DashboardView.js';
import { SettingsView, type SettingsSubTab } from './views/SettingsView.js';
import { SystemGuardView, type SystemSubTab } from './views/SystemGuardView.js';
import { ToolkitView } from './views/ToolkitView.js';

const REStudioView = lazy(() => import('./views/REStudioView.js').then((m) => ({ default: m.REStudioView })));
const VoiceStudioView = lazy(() => import('./views/VoiceStudioView.js').then((m) => ({ default: m.VoiceStudioView })));
const RadarInvestView = lazy(() => import('./views/RadarInvestView.js').then((m) => ({ default: m.RadarInvestView })));
const VocalisView = lazy(() => import('./views/VocalisView.js').then((m) => ({ default: m.VocalisView })));
const MediaCaptureView = lazy(() => import('./views/MediaCaptureView.js').then((m) => ({ default: m.MediaCaptureView })));

type TabId =
  | 'dashboard'
  | 'system'
  | 'toolkit'
  | 'cloud'
  | 're-studio'
  | 'voice-studio'
  | 'radar-invest'
  | 'media-capture'
  | 'vocalis'
  | 'settings';

const ViewSkeleton: React.FC<{ label: string }> = ({ label }) => (
  <div role="status" aria-label={label} className="space-y-4">
    <div className="nx-surface p-5 space-y-2">
      <div className="h-5 w-52 rounded nx-subtle animate-pulse" />
      <div className="h-3.5 w-80 max-w-full rounded nx-subtle animate-pulse" />
    </div>
    <div className="nx-surface p-5 space-y-3">
      <div className="h-4 w-40 rounded nx-subtle animate-pulse" />
      <div className="h-24 w-full rounded nx-subtle animate-pulse" />
    </div>
  </div>
);

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabId>('dashboard');
  const [systemSubTabReq, setSystemSubTabReq] = useState<{ tab: SystemSubTab; nonce: number } | null>(null);
  const [settingsSubTabReq, setSettingsSubTabReq] = useState<{ tab: SettingsSubTab; nonce: number } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileCloseRef = useRef<HTMLButtonElement | null>(null);

  const [stats, setStats] = useState<SystemStats | null>(null);
  const [projects, setProjects] = useState<HostedProject[]>([]);
  const [modules, setModules] = useState<Array<ModuleManifest & { enabled: boolean }>>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [hostLogs, setHostLogs] = useState<Array<{ time: string; category: string; message: string }>>([]);
  const [threatAlert, setThreatAlert] = useState<{ text: string; filePath: string } | null>(null);
  const [updateAlert, setUpdateAlert] = useState<UpdateCheckResult | null>(null);
  const [updateProgress, setUpdateProgress] = useState<{ percent: number; message: string } | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    theme: 'system',
    enabledModules: {
      'system-guard': true,
      'toolkit-canivete': true,
      'cloud-host': true,
      're-studio': true,
      'voice-studio': true,
      'radar-invest': true,
      'media-capture': true,
      'vocalis': true,
    },
    ollamaUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'llama3',
    geminiModel: 'gemini-2.5-flash',
    discordWebhook: '',
    notificationsEnabled: true,
    antiSleep: false,
    minimizeToTray: true,
  });

  const refreshProjects = async () => {
    setProjects(await window.nexus.listHostedProjects());
  };

  const refreshModules = async () => {
    setModules(await window.nexus.getModules());
  };

  const handleClearAuditLogs = async () => {
    await window.nexus.clearAuditLogs();
    setLogs([]);
  };

  useEffect(() => {
    const loadInitial = async () => {
      const [st, projs, mods, tsk, aud, cfg] = await Promise.all([
        window.nexus.getSystemStats(),
        window.nexus.listHostedProjects(),
        window.nexus.getModules(),
        window.nexus.getTasks(),
        window.nexus.getAuditLogs(100),
        window.nexus.getSettings(),
      ]);
      setStats(st);
      setProjects(projs);
      setModules(mods);
      setTasks(tsk);
      setLogs(aud);
      setSettings(cfg);
    };
    void loadInitial();

    const timer = setInterval(() => {
      void window.nexus.getSystemStats().then(setStats);
    }, 3000);

    const unsubTask = window.nexus.onTaskUpdated((task) => {
      setTasks((prev) => [task, ...prev.filter((p) => p.id !== task.id)].slice(0, 50));
    });
    const unsubHost = window.nexus.onHostLog((entry) => {
      setHostLogs((prev) => [...prev.slice(-100), entry]);
    });
    const unsubAudit = window.nexus.onAuditLogged((entry) => {
      setLogs((prev) => [entry, ...prev].slice(0, 100));
    });
    const unsubThreat = window.nexus.onSecurityThreat((ev) => {
      setThreatAlert({
        text: `${ev.shield}: ${ev.threat.threatName ?? 'Ameaça'} em ${ev.threat.fileName}`,
        filePath: ev.threat.filePath,
      });
    });
    const unsubUpdate = window.nexus.onUpdateStatus((res) => {
      if (res.updateAvailable) setUpdateAlert(res);
    });
    const unsubUpdateProg = window.nexus.onUpdateProgress((ev) => {
      setUpdateProgress(ev);
    });

    return () => {
      clearInterval(timer);
      unsubTask();
      unsubHost();
      unsubAudit();
      unsubThreat();
      unsubUpdate();
      unsubUpdateProg();
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      const isDark = settings.theme === 'dark' || (settings.theme === 'system' && mq.matches);
      root.classList.toggle('dark', isDark);
    };
    applyTheme();
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [settings.theme]);

  const handleSaveSettings = async (next: Partial<AppSettings>) => {
    const updated = await window.nexus.saveSettings(next);
    setSettings(updated);
  };

  const enabledOptionalIds = useMemo(
    () => new Set(modules.filter((m) => m.optional && m.enabled).map((m) => m.id)),
    [modules]
  );

  const optionalNavItems = useMemo(() => {
    const list: Array<{ id: TabId; label: string; icon: React.FC<{ className?: string; style?: React.CSSProperties }> }> = [];
    if (enabledOptionalIds.has('re-studio')) list.push({ id: 're-studio', label: 'Laboratório RE', icon: Binary });
    if (enabledOptionalIds.has('voice-studio')) list.push({ id: 'voice-studio', label: 'Estúdio de Voz IA', icon: Mic });
    if (enabledOptionalIds.has('radar-invest')) list.push({ id: 'radar-invest', label: 'RadarInvest', icon: TrendingUp });
    if (enabledOptionalIds.has('media-capture')) list.push({ id: 'media-capture', label: 'Media Capture', icon: Camera });
    if (enabledOptionalIds.has('vocalis')) list.push({ id: 'vocalis', label: 'Vocalis Oratória', icon: GraduationCap });
    return list;
  }, [enabledOptionalIds]);

  const coreNavItems: Array<{ id: TabId; label: string; icon: React.FC<{ className?: string; style?: React.CSSProperties }> }> = [
    { id: 'dashboard', label: 'Visão Geral', icon: LayoutDashboard },
    { id: 'system', label: 'Sistema & Proteção', icon: Shield },
    { id: 'toolkit', label: 'Canivete Suíço Pro', icon: Wrench },
    { id: 'cloud', label: 'Cloud & Dev Host', icon: Server },
  ];

  const orderedTabs = useMemo(
    () => [...coreNavItems.map((c) => c.id), ...optionalNavItems.map((o) => o.id), 'settings' as TabId],
    [optionalNavItems]
  );

  const activeLabel = useMemo(() => {
    const all = [...coreNavItems, ...optionalNavItems, { id: 'settings' as TabId, label: 'Definições & Cofre' }];
    return all.find((x) => x.id === tab)?.label ?? 'AStrians Nexus';
  }, [optionalNavItems, tab]);

  useEffect(() => {
    if (mobileMenuOpen) {
      mobileCloseRef.current?.focus();
    } else if (mobileTriggerRef.current && document.activeElement === mobileCloseRef.current) {
      mobileTriggerRef.current.focus();
    }
  }, [mobileMenuOpen]);

  const selectTab = (next: TabId) => {
    setTab(next);
    setMobileMenuOpen(false);
  };

  const jumpSystemSubTab = (sub: SystemSubTab) => {
    setSystemSubTabReq({ tab: sub, nonce: Date.now() });
    selectTab('system');
  };

  const jumpSettingsSubTab = (sub: SettingsSubTab) => {
    setSettingsSubTabReq({ tab: sub, nonce: Date.now() });
    selectTab('settings');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < orderedTabs.length && orderedTabs[idx]) {
          e.preventDefault();
          selectTab(orderedTabs[idx]);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen, orderedTabs]);

  const paletteItems: PaletteItem[] = useMemo(() => {
    const shortcutFor = (id: TabId) => {
      const idx = orderedTabs.indexOf(id);
      return idx >= 0 && idx < 9 ? `Ctrl+${idx + 1}` : undefined;
    };
    return [
      { id: 'nav-dash', label: 'Ir para Visão Geral', group: 'Core', shortcut: shortcutFor('dashboard'), action: () => selectTab('dashboard') },
      { id: 'nav-sys', label: 'Ir para Sistema & Proteção', group: 'Core', shortcut: shortcutFor('system'), action: () => selectTab('system') },
      { id: 'nav-tk', label: 'Ir para Canivete Suíço Pro', group: 'Core', shortcut: shortcutFor('toolkit'), action: () => selectTab('toolkit') },
      { id: 'nav-cloud', label: 'Ir para Cloud & Dev Host', group: 'Core', shortcut: shortcutFor('cloud'), action: () => selectTab('cloud') },
      { id: 'sub-cleaner', label: 'Limpeza & Caches do Sistema', group: 'Fluxos Sistema', action: () => jumpSystemSubTab('cleaner') },
      { id: 'sub-antitrack', label: 'Anti-Track & Órfãos (Privacidade)', group: 'Fluxos Sistema', action: () => jumpSystemSubTab('antitrack') },
      { id: 'sub-shields', label: 'Escudos em Tempo Real & URL Check', group: 'Fluxos Sistema', action: () => jumpSystemSubTab('shields') },
      { id: 'sub-eventlogs', label: 'Logs de Eventos do Sistema', group: 'Fluxos Sistema', action: () => jumpSystemSubTab('eventlogs') },
      { id: 'sub-updates', label: 'Atualizador de Software', group: 'Fluxos Sistema', action: () => jumpSystemSubTab('updates') },
      { id: 'sub-scanner', label: 'Scanner de Ameaças & Quarentena', group: 'Fluxos Sistema', action: () => jumpSystemSubTab('scanner') },
      { id: 'sub-shredder', label: 'Shredder DoD 5220.22-M', group: 'Fluxos Sistema', action: () => jumpSystemSubTab('shredder') },
      { id: 'sub-startup', label: 'Arranque & Reciclagem', group: 'Fluxos Sistema', action: () => jumpSystemSubTab('startup') },
      ...optionalNavItems.map((it) => ({
        id: `nav-${it.id}`,
        label: `Abrir ${it.label}`,
        group: 'Extensões Ativas',
        shortcut: shortcutFor(it.id),
        action: () => selectTab(it.id),
      })),
      { id: 'nav-set', label: 'Abrir Definições, Cofre e Módulos', group: 'Sistema', shortcut: shortcutFor('settings'), action: () => selectTab('settings') },
      { id: 'sub-vault', label: 'Gerir Cofre de Segredos (API Keys)', group: 'Configurações', action: () => jumpSettingsSubTab('vault') },
      { id: 'sub-modules', label: 'Ativar ou Desativar Módulos Opcionais', group: 'Configurações', action: () => jumpSettingsSubTab('modules') },
      { id: 'sub-scheduler', label: 'Agendador & Webhook Discord', group: 'Configurações', action: () => jumpSettingsSubTab('scheduler') },
      { id: 'sub-migration', label: 'Migração Legada & Pacotes Cifrados', group: 'Configurações', action: () => jumpSettingsSubTab('migration') },
      {
        id: 'toggle-theme',
        label: 'Alternar Tema Claro / Escuro',
        group: 'Aparência',
        action: () => void handleSaveSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' }),
      },
      {
        id: 'clear-audit',
        label: 'Limpar Registos de Auditoria',
        group: 'Ações Rápidas',
        action: () => void handleClearAuditLogs(),
      },
    ];
  }, [optionalNavItems, orderedTabs, settings.theme]);

  const handleCoreNavigate = (target: 'dashboard' | 'system' | 'cloud' | 'settings') => selectTab(target);
  const activeTaskCount = tasks.filter((t) => t.status === 'running').length;
  const runningSitesCount = projects.filter((p) => p.status === 'running').length;

  const renderNavItem = (
    item: { id: TabId; label: string; icon: React.FC<{ className?: string; style?: React.CSSProperties }> },
    compact: boolean,
    badgeCount?: number
  ) => {
    const Icon = item.icon;
    const active = tab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => selectTab(item.id)}
        title={compact ? item.label : undefined}
        aria-current={active ? 'page' : undefined}
        style={{
          backgroundColor: active ? 'var(--nx-accent-soft)' : 'transparent',
          color: active ? 'var(--nx-text-primary)' : 'var(--nx-text-secondary)',
          borderLeftColor: active ? 'var(--nx-accent)' : 'transparent',
        }}
        className={`w-full px-2.5 py-2 rounded-md border-l-2 text-[13px] font-medium flex items-center gap-2.5 hover:bg-[color:var(--nx-bg-hover)] transition-colors ${
          compact ? 'justify-center' : 'justify-between'
        }`}
      >
        <span className={`flex items-center gap-2.5 min-w-0 ${compact ? 'justify-center' : ''}`}>
          <Icon
            className="w-4 h-4 shrink-0"
            style={{ color: active ? 'var(--nx-accent-fg)' : 'currentColor' }}
          />
          {!compact && <span className="truncate">{item.label}</span>}
        </span>
        {!compact && badgeCount !== undefined && badgeCount > 0 && (
          <span
            className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
            style={{ backgroundColor: 'var(--nx-success-soft)', color: 'var(--nx-success)' }}
          >
            {badgeCount}
          </span>
        )}
      </button>
    );
  };

  const renderNavContent = (compact: boolean) => (
    <>
      <nav aria-label="Navegação principal" className="flex-1 p-2 space-y-1 overflow-y-auto">
        {coreNavItems.map((item) =>
          renderNavItem(item, compact, item.id === 'cloud' ? runningSitesCount : undefined)
        )}

        {optionalNavItems.length > 0 && (
          <div className="pt-3 mt-3 border-t space-y-1" style={{ borderColor: 'var(--nx-border)' }}>
            {!compact && (
              <div
                className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--nx-text-muted)' }}
              >
                Extensões
              </div>
            )}
            {optionalNavItems.map((item) => renderNavItem(item, compact))}
          </div>
        )}

        <div className="pt-3 mt-3 border-t" style={{ borderColor: 'var(--nx-border)' }}>
          {renderNavItem({ id: 'settings', label: 'Definições & Cofre', icon: Settings }, compact)}
        </div>
      </nav>

      {!compact && (
        <div
          className="p-3 border-t text-[11px] tabular-nums space-y-1"
          style={{ borderColor: 'var(--nx-border)', color: 'var(--nx-text-muted)' }}
        >
          <div className="flex justify-between">
            <span>CPU</span>
            <span>{stats ? `${stats.cpuUsagePercent}%` : '--'}</span>
          </div>
          <div className="flex justify-between">
            <span>RAM</span>
            <span>{stats ? `${stats.usedMemPercent}%` : '--'}</span>
          </div>
        </div>
      )}
    </>
  );

  return (
    <div
      className="flex h-screen overflow-hidden"
      style={{ backgroundColor: 'var(--nx-bg-canvas)', color: 'var(--nx-text-primary)' }}
    >
      {/* Skip link WCAG 2.2 */}
      <a
        href="#nx-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-1.5 focus:rounded-md focus:text-xs focus:font-medium"
        style={{ backgroundColor: 'var(--nx-accent)', color: 'var(--nx-accent-contrast)' }}
      >
        Saltar para o conteúdo principal
      </a>

      {/* Sidebar Desktop */}
      <aside
        className={`hidden md:flex flex-col shrink-0 border-r transition-[width] duration-150 ${
          sidebarCollapsed ? 'w-14' : 'w-56'
        }`}
        style={{ backgroundColor: 'var(--nx-bg-surface)', borderColor: 'var(--nx-border)' }}
      >
        <div
          className={`h-12 px-3 border-b flex items-center ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
          style={{ borderColor: 'var(--nx-border)' }}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: 'var(--nx-accent)' }}
                aria-hidden="true"
              />
              <span className="font-semibold text-sm tracking-tight truncate">AStrians Nexus</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="p-1.5 rounded-md hover:bg-[color:var(--nx-bg-hover)] transition-colors"
            style={{ color: 'var(--nx-text-muted)' }}
            aria-label={sidebarCollapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {renderNavContent(sidebarCollapsed)}
      </aside>

      {/* Drawer Mobile (< md) */}
      {mobileMenuOpen && (
        <div
          id="nx-mobile-nav"
          className="fixed inset-0 z-40 md:hidden flex bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-label="Menu de navegação"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-64 h-full flex flex-col border-r"
            style={{ backgroundColor: 'var(--nx-bg-surface)', borderColor: 'var(--nx-border)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="h-12 px-4 border-b flex items-center justify-between"
              style={{ borderColor: 'var(--nx-border)' }}
            >
              <span className="font-semibold text-sm">AStrians Nexus</span>
              <button
                ref={mobileCloseRef}
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setTimeout(() => mobileTriggerRef.current?.focus(), 0);
                }}
                className="p-2 rounded-md hover:bg-[color:var(--nx-bg-hover)]"
                aria-label="Fechar menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderNavContent(false)}
          </aside>
        </div>
      )}

      {/* Conteúdo Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        <header
          className="h-12 px-4 sm:px-6 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ backgroundColor: 'var(--nx-bg-surface)', borderColor: 'var(--nx-border)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              ref={mobileTriggerRef}
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-expanded={mobileMenuOpen}
              aria-controls="nx-mobile-nav"
              className="md:hidden p-2 rounded-md border hover:bg-[color:var(--nx-bg-hover)] shrink-0"
              style={{ borderColor: 'var(--nx-border)' }}
              aria-label="Abrir navegação"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-xs font-medium truncate hidden sm:inline" style={{ color: 'var(--nx-text-muted)' }}>
              Workspace / <strong style={{ color: 'var(--nx-text-primary)' }}>{activeLabel}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2 flex-1 sm:flex-none justify-end min-w-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex-1 sm:flex-none sm:w-72 max-w-xs min-w-0 px-2.5 py-2 sm:py-1.5 rounded-md border text-xs flex items-center justify-between hover:border-[color:var(--nx-border-strong)] transition-colors"
              style={{
                backgroundColor: 'var(--nx-bg-canvas)',
                borderColor: 'var(--nx-border)',
                color: 'var(--nx-text-muted)',
              }}
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Ir para comando...</span>
              </span>
              <kbd
                className="px-1.5 py-0.5 rounded font-mono text-[10px] border hidden sm:inline"
                style={{ backgroundColor: 'var(--nx-bg-subtle)', borderColor: 'var(--nx-border)' }}
              >
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
              className="p-2 rounded-md border hover:bg-[color:var(--nx-bg-hover)] transition-colors"
              style={{ borderColor: 'var(--nx-border)', color: 'var(--nx-text-secondary)' }}
              aria-label="Alternar tema claro e escuro"
            >
              {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main id="nx-main-content" tabIndex={-1} className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 focus:outline-none">
          <div className="max-w-6xl mx-auto space-y-4">
            {updateAlert?.updateAvailable && (
              <Notice tone="info" title={`Atualização v${updateAlert.latestVersion ?? ''} disponível`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {updateProgress
                      ? `${updateProgress.message} (${updateProgress.percent}%)`
                      : updateAlert.message}
                  </span>
                  <div className="flex items-center gap-3">
                    {updateAlert.downloadUrl && !updateProgress && (
                      <button
                        type="button"
                        onClick={async () => {
                          setUpdateProgress({ percent: 5, message: 'A iniciar descarga...' });
                          try {
                            await window.nexus.installUpdate();
                          } catch {
                            setUpdateProgress(null);
                          }
                        }}
                        className="underline font-medium"
                      >
                        Atualizar e Reiniciar
                      </button>
                    )}
                    <button type="button" onClick={() => setUpdateAlert(null)} className="underline font-medium">
                      Dispensar
                    </button>
                  </div>
                </div>
              </Notice>
            )}

            {threatAlert && (
              <Notice tone="error" title="Alerta do Escudo em Tempo Real">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{threatAlert.text}</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={async () => {
                        await window.nexus.quarantineFile(threatAlert.filePath);
                        setThreatAlert(null);
                        jumpSystemSubTab('scanner');
                      }}
                      className="underline font-medium"
                    >
                      Mover para Quarentena
                    </button>
                    <button type="button" onClick={() => setThreatAlert(null)} className="underline font-medium">
                      Dispensar
                    </button>
                  </div>
                </div>
              </Notice>
            )}
            {tab === 'dashboard' && (
              <DashboardView
                stats={stats}
                projects={projects}
                tasks={tasks}
                logs={logs}
                onNavigate={handleCoreNavigate}
                onClearAuditLogs={handleClearAuditLogs}
              />
            )}
            {tab === 'system' && <SystemGuardView requestedTab={systemSubTabReq} />}
            {tab === 'toolkit' && <ToolkitView />}
            {tab === 'cloud' && <CloudHostView projects={projects} onRefresh={refreshProjects} logs={hostLogs} />}
            {tab === 're-studio' && (
              <ModuleErrorBoundary moduleName="Laboratório RE">
                <Suspense fallback={<ViewSkeleton label="A carregar Laboratório RE" />}>
                  <REStudioView />
                </Suspense>
              </ModuleErrorBoundary>
            )}
            {tab === 'voice-studio' && (
              <ModuleErrorBoundary moduleName="Estúdio de Voz IA">
                <Suspense fallback={<ViewSkeleton label="A carregar Estúdio de Voz" />}>
                  <VoiceStudioView />
                </Suspense>
              </ModuleErrorBoundary>
            )}
            {tab === 'radar-invest' && (
              <ModuleErrorBoundary moduleName="RadarInvest">
                <Suspense fallback={<ViewSkeleton label="A carregar RadarInvest" />}>
                  <RadarInvestView />
                </Suspense>
              </ModuleErrorBoundary>
            )}
            {tab === 'media-capture' && (
              <ModuleErrorBoundary moduleName="Media Capture">
                <Suspense fallback={<ViewSkeleton label="A carregar Media Capture" />}>
                  <MediaCaptureView />
                </Suspense>
              </ModuleErrorBoundary>
            )}
            {tab === 'vocalis' && (
              <ModuleErrorBoundary moduleName="Vocalis AI">
                <Suspense fallback={<ViewSkeleton label="A carregar Vocalis AI" />}>
                  <VocalisView
                    persistedCompletedIds={settings.vocalisCompletedIds}
                    onCompletedChange={(ids) => void handleSaveSettings({ vocalisCompletedIds: ids })}
                  />
                </Suspense>
              </ModuleErrorBoundary>
            )}
            {tab === 'settings' && (
              <SettingsView
                settings={settings}
                onSaveSettings={handleSaveSettings}
                onRefreshProjects={refreshProjects}
                onModulesChanged={refreshModules}
                requestedTab={settingsSubTabReq}
              />
            )}
          </div>
        </main>

        {/* Barra de Estado Operacional */}
        <footer
          className="h-7 px-4 sm:px-6 border-t text-[11px] tabular-nums flex items-center justify-between shrink-0"
          style={{
            backgroundColor: 'var(--nx-bg-surface)',
            borderColor: 'var(--nx-border)',
            color: 'var(--nx-text-muted)',
          }}
        >
          <div className="flex items-center gap-4">
            <span>SO: {stats?.platform ?? '--'}</span>
            <span className="hidden sm:inline">LAN: {stats?.localIp ?? '127.0.0.1'}</span>
          </div>
          <div className="flex items-center gap-4">
            <span>Tarefas em curso: {activeTaskCount}</span>
            <span>Sites ativos: {runningSitesCount}</span>
          </div>
        </footer>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={paletteItems} />
    </div>
  );
};
