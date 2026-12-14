import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  Binary,
  Camera,
  GraduationCap,
  LayoutDashboard,
  Menu,
  Mic,
  Moon,
  Orbit,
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
import type { AppSettings, AuditLogEntry, HostedProject, ModuleManifest, TaskRecord } from '@nexus/contracts';
import type { UpdateCheckResult } from '../electron/updater.js';
import { ActivityCenterButton } from './components/ActivityCenterButton.js';
import { CommandPalette, type PaletteItem } from './components/CommandPalette.js';
import { FirstRunSetup } from './components/FirstRunSetup.js';
import { HealthChip } from './components/HealthChip.js';
import { LiveTelemetryWidget } from './components/LiveTelemetryWidget.js';
import { ModuleErrorBoundary } from './components/ModuleErrorBoundary.js';
import { NexusBrandMark } from './components/NexusBrandMark.js';
import { SlidingIndicator } from './components/motion/SlidingIndicator.js';
import { Notice } from './components/ui/Notice.js';
import { useToast } from './components/ui/ToastProvider.js';
import { useModalFocus } from './hooks/useModalFocus.js';
import { useAnimatedPresence } from './lib/motion.js';
import { getModalRoot } from './lib/portal.js';
import { systemStatsStore, useSystemStats } from './store/systemStats.js';
import { applyThemeClass, isDarkTheme, readStoredTheme, storeTheme } from './theme/themeBoot.js';
import { DashboardView } from './views/DashboardView.js';
import type { SettingsSubTab } from './views/SettingsView.js';
import type { SystemSubTab } from './views/SystemGuardView.js';

const SystemGuardView = lazy(() =>
  import('./views/SystemGuardView.js').then((m) => ({ default: m.SystemGuardView }))
);
const ToolkitView = lazy(() =>
  import('./views/ToolkitView.js').then((m) => ({ default: m.ToolkitView }))
);
const CloudHostView = lazy(() =>
  import('./views/CloudHostView.js').then((m) => ({ default: m.CloudHostView }))
);
const SettingsView = lazy(() =>
  import('./views/SettingsView.js').then((m) => ({ default: m.SettingsView }))
);
const NexusMapView = lazy(() => import('./views/NexusMapView.js').then((m) => ({ default: m.NexusMapView })));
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
  | 'nexus-map'
  | 're-studio'
  | 'voice-studio'
  | 'radar-invest'
  | 'media-capture'
  | 'vocalis'
  | 'settings';

const ViewSkeleton: React.FC<{ label: string }> = ({ label }) => (
  <div role="status" aria-label={label} className="space-y-5">
    <div className="nx-surface p-6 space-y-3">
      <div className="h-3 w-28 rounded-full nx-shimmer" />
      <div className="h-7 w-64 rounded-[var(--nx-radius-sm)] nx-shimmer" />
      <div className="h-4 w-96 max-w-full rounded-[var(--nx-radius-sm)] nx-shimmer" />
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="nx-surface p-5 space-y-3">
        <div className="h-4 w-40 rounded-[var(--nx-radius-xs)] nx-shimmer" />
        <div className="h-28 w-full rounded-[var(--nx-radius-md)] nx-shimmer" />
      </div>
      <div className="nx-surface p-5 space-y-3">
        <div className="h-4 w-44 rounded-[var(--nx-radius-xs)] nx-shimmer" />
        <div className="h-28 w-full rounded-[var(--nx-radius-md)] nx-shimmer" />
      </div>
    </div>
  </div>
);

const StatusBarTelemetry: React.FC = () => {
  const stats = useSystemStats();
  return (
    <div className="flex items-center gap-2 sm:gap-3.5 min-w-0 whitespace-nowrap">
      <span className="inline-flex items-center gap-1.5 shrink-0">
        <span
          className="nx-beacon w-1.5 h-1.5 rounded-full"
          style={{ backgroundColor: 'var(--nx-success)', color: 'var(--nx-success)' }}
          aria-hidden="true"
        />
        <span className="font-medium" style={{ color: 'var(--nx-text-secondary)' }}>
          Núcleo Local
        </span>
      </span>
      <span className="hidden sm:inline opacity-35" aria-hidden="true">/</span>
      <span className="hidden sm:inline capitalize shrink-0">SO: {stats?.platform ?? '--'}</span>
      <span className="hidden lg:inline font-mono shrink-0">LAN {stats?.localIp ?? '127.0.0.1'}</span>
    </div>
  );
};

const ALL_TABS: TabId[] = [
  'dashboard',
  'system',
  'toolkit',
  'cloud',
  'nexus-map',
  're-studio',
  'voice-studio',
  'radar-invest',
  'media-capture',
  'vocalis',
  'settings',
];

const TAB_STORAGE_KEY = 'nx-tab';
const IS_WINDOWS_SHELL = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
const DRAG_REGION_STYLE: React.CSSProperties = IS_WINDOWS_SHELL
  ? ({ WebkitAppRegion: 'drag', paddingRight: 150 } as React.CSSProperties)
  : {};
const NO_DRAG_STYLE: React.CSSProperties = IS_WINDOWS_SHELL
  ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties)
  : {};

function readStoredTab(): TabId {
  try {
    const value = window.localStorage.getItem(TAB_STORAGE_KEY);
    return value && (ALL_TABS as string[]).includes(value) ? (value as TabId) : 'dashboard';
  } catch {
    return 'dashboard';
  }
}

export const App: React.FC = () => {
  const { toast } = useToast();
  const [tab, setTab] = useState<TabId>(readStoredTab);
  const [modulesReady, setModulesReady] = useState(false);
  const [systemSubTabReq, setSystemSubTabReq] = useState<{ tab: SystemSubTab; nonce: number } | null>(null);
  const [settingsSubTabReq, setSettingsSubTabReq] = useState<{ tab: SettingsSubTab; nonce: number } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileCloseRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerRef = useRef<HTMLElement | null>(null);
  const desktopNavRef = useRef<HTMLElement | null>(null);
  const closeMobileMenu = () => setMobileMenuOpen(false);
  const mobilePresence = useAnimatedPresence(mobileMenuOpen, 150);
  useModalFocus(mobileDrawerRef, mobileMenuOpen, {
    initialFocusRef: mobileCloseRef,
    onEscape: closeMobileMenu,
  });

  const [projects, setProjects] = useState<HostedProject[]>([]);
  const [modules, setModules] = useState<Array<ModuleManifest & { enabled: boolean }>>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [hostLogs, setHostLogs] = useState<Array<{ time: string; category: string; message: string }>>([]);
  const [threatAlert, setThreatAlert] = useState<{ text: string; filePath: string } | null>(null);
  const [threatCount, setThreatCount] = useState(0);
  const [updateAlert, setUpdateAlert] = useState<UpdateCheckResult | null>(null);
  const [updateProgress, setUpdateProgress] = useState<{ percent: number; message: string } | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    theme: readStoredTheme(),
    enabledModules: {
      'system-guard': true,
      'toolkit-canivete': true,
      'cloud-host': true,
      're-studio': false,
      'voice-studio': false,
      'radar-invest': false,
      'media-capture': false,
      'vocalis': false,
    },
    hasCompletedOnboarding: false,
    ollamaUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'llama3',
    geminiModel: 'gemini-2.5-flash',
    discordWebhook: '',
    notificationsEnabled: true,
    antiSleep: false,
    minimizeToTray: true,
  });

  const refreshProjects = useCallback(async () => {
    const list = await window.nexus.listHostedProjects();
    setProjects(Array.isArray(list) ? list : []);
  }, []);

  const refreshModules = useCallback(async () => {
    const list = await window.nexus.getModules();
    setModules(Array.isArray(list) ? list : []);
  }, []);

  const handleClearAuditLogs = useCallback(async () => {
    await window.nexus.clearAuditLogs();
    setLogs([]);
  }, []);

  useEffect(() => {
    const loadInitial = async () => {
      try {
        const [projs, mods, tsk, aud, cfg] = await Promise.all([
          window.nexus.listHostedProjects(),
          window.nexus.getModules(),
          window.nexus.getTasks(),
          window.nexus.getAuditLogs(100),
          window.nexus.getSettings(),
        ]);
        setProjects(Array.isArray(projs) ? projs : []);
        setModules(Array.isArray(mods) ? mods : []);
        setTasks(Array.isArray(tsk) ? tsk : []);
        setLogs(Array.isArray(aud) ? aud : []);
        if (cfg) setSettings(cfg);
      } catch (err) {
        toast({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Falha ao carregar o estado inicial da aplicação.',
        });
      } finally {
        setModulesReady(true);
      }
    };
    void loadInitial();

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
      const text = `${ev.shield}: ${ev.threat.threatName ?? 'Ameaça'} em ${ev.threat.fileName}`;
      setThreatAlert({ text, filePath: ev.threat.filePath });
      setThreatCount((count) => count + 1);
      toast({ tone: 'error', title: 'Escudo em tempo real', text });
    });
    const unsubUpdate = window.nexus.onUpdateStatus((res) => {
      if (res.updateAvailable) setUpdateAlert(res);
    });
    const unsubUpdateProg = window.nexus.onUpdateProgress((ev) => {
      setUpdateProgress(ev);
    });

    return () => {
      unsubTask();
      unsubHost();
      unsubAudit();
      unsubThreat();
      unsubUpdate();
      unsubUpdateProg();
    };
  }, [toast]);

  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      setSystemPrefersDark(mq.matches);
      applyThemeClass(isDarkTheme(settings.theme, mq.matches));
    };
    applyTheme();
    storeTheme(settings.theme);
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [settings.theme]);

  const effectiveDark = isDarkTheme(settings.theme, systemPrefersDark);

  const handleSaveSettings = useCallback(async (next: Partial<AppSettings>) => {
    const updated = await window.nexus.saveSettings(next);
    setSettings(updated);
  }, []);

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
    if (enabledOptionalIds.has('vocalis')) list.push({ id: 'vocalis', label: 'Vocalis AI', icon: GraduationCap });
    return list;
  }, [enabledOptionalIds]);

  const coreNavItems: Array<{ id: TabId; label: string; icon: React.FC<{ className?: string; style?: React.CSSProperties }> }> = [
    { id: 'dashboard', label: 'Visão Geral', icon: LayoutDashboard },
    { id: 'system', label: 'Sistema & Proteção', icon: Shield },
    { id: 'toolkit', label: 'Canivete Suíço Pro', icon: Wrench },
    { id: 'cloud', label: 'Cloud & Dev Host', icon: Server },
    { id: 'nexus-map', label: 'Mapa Nexus', icon: Orbit },
  ];

  const orderedTabs = useMemo(
    () => [...coreNavItems.map((c) => c.id), ...optionalNavItems.map((o) => o.id), 'settings' as TabId],
    [optionalNavItems]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(TAB_STORAGE_KEY, tab);
    } catch {
      // Persisting the tab is a convenience; storage can be unavailable in hardened contexts.
    }
  }, [tab]);

  useEffect(() => {
    if (!modulesReady) return;
    if (!orderedTabs.includes(tab)) setTab('dashboard');
  }, [modulesReady, orderedTabs, tab]);

  const activeNavMeta = useMemo(() => {
    const all = [...coreNavItems, ...optionalNavItems, { id: 'settings' as TabId, label: 'Definições & Cofre', icon: Settings }];
    return all.find((x) => x.id === tab) ?? { id: 'dashboard' as TabId, label: 'AStrians Nexus', icon: LayoutDashboard };
  }, [optionalNavItems, tab]);

  const selectTab = useCallback((next: TabId) => {
    const commit = () => {
      setTab(next);
      setMobileMenuOpen(false);
    };
    const doc = document as Document & {
      startViewTransition?: (callback: () => void) => {
        finished?: Promise<unknown>;
        ready?: Promise<unknown>;
        updateCallbackDone?: Promise<unknown>;
      };
    };
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!doc.startViewTransition || reduceMotion) {
      commit();
      return;
    }
    try {
      const vt = doc.startViewTransition(() => flushSync(commit));
      vt?.finished?.catch(() => {});
      vt?.ready?.catch(() => {});
      vt?.updateCallbackDone?.catch(() => {});
    } catch {
      commit();
    }
  }, []);

  const completeOnboarding = useCallback(
    async (destination: 'cloud' | 'dashboard') => {
      try {
        await handleSaveSettings({ hasCompletedOnboarding: true });
        selectTab(destination);
      } catch (err) {
        toast({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Não foi possível guardar a configuração inicial.',
        });
      }
    },
    [handleSaveSettings, selectTab, toast]
  );

  const jumpSystemSubTab = useCallback(
    (sub: SystemSubTab) => {
      setSystemSubTabReq({ tab: sub, nonce: Date.now() });
      selectTab('system');
    },
    [selectTab]
  );

  const jumpSettingsSubTab = useCallback(
    (sub: SettingsSubTab) => {
      setSettingsSubTabReq({ tab: sub, nonce: Date.now() });
      selectTab('settings');
    },
    [selectTab]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setMobileMenuOpen(false);
        setPaletteOpen((v) => !v);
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
  }, [orderedTabs, selectTab]);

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
      { id: 'nav-map', label: 'Abrir Mapa Nexus (topologia 3D)', group: 'Core', shortcut: shortcutFor('nexus-map'), action: () => selectTab('nexus-map') },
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
        action: () => void handleSaveSettings({ theme: effectiveDark ? 'light' : 'dark' }),
      },
      {
        id: 'toggle-sidebar',
        label: sidebarCollapsed ? 'Expandir Barra Lateral' : 'Recolher Barra Lateral',
        group: 'Aparência',
        action: () => setSidebarCollapsed((v) => !v),
      },
      {
        id: 'telemetry-1s',
        label: 'Telemetria: Tempo Real (1s)',
        group: 'Telemetria',
        action: () => {
          systemStatsStore.setPaused(false);
          systemStatsStore.setIntervalMs(1000);
          toast({ tone: 'success', text: 'Telemetria em tempo real (1s).' });
        },
      },
      {
        id: 'telemetry-3s',
        label: 'Telemetria: Modo Equilibrado (3s)',
        group: 'Telemetria',
        action: () => {
          systemStatsStore.setPaused(false);
          systemStatsStore.setIntervalMs(3000);
          toast({ tone: 'info', text: 'Telemetria definida para 3s.' });
        },
      },
      ...projects.map((p) => ({
        id: `host-toggle-${p.id}`,
        label: p.status === 'running' ? `Parar servidor: ${p.name}` : `Iniciar servidor: ${p.name}`,
        group: 'Cloud & Dev Host',
        action: () => {
          void (p.status === 'running' ? window.nexus.stopHostedProject(p.id) : window.nexus.startHostedProject(p.id))
            .then(() => refreshProjects())
            .then(() =>
              toast({
                tone: 'success',
                text: p.status === 'running' ? `Servidor "${p.name}" parado.` : `Servidor "${p.name}" iniciado.`,
              })
            )
            .catch((err: unknown) =>
              toast({
                tone: 'error',
                text: err instanceof Error ? err.message : `Falha ao alterar "${p.name}".`,
              })
            );
        },
      })),
      {
        id: 'clear-audit',
        label: 'Limpar Registos de Auditoria',
        group: 'Ações Rápidas',
        action: () => void handleClearAuditLogs(),
      },
    ];
  }, [handleClearAuditLogs, handleSaveSettings, jumpSettingsSubTab, jumpSystemSubTab, optionalNavItems, orderedTabs, projects, refreshProjects, selectTab, sidebarCollapsed, effectiveDark, toast]);

  const handleCoreNavigate = useCallback(
    (target: 'dashboard' | 'system' | 'cloud' | 'settings') => selectTab(target),
    [selectTab]
  );
  const activeTaskCount = tasks.filter((t) => t.status === 'running').length;
  const runningSitesCount = projects.filter((p) => p.status === 'running').length;

  const renderNavItem = (
    item: { id: TabId; label: string; icon: React.FC<{ className?: string; style?: React.CSSProperties }> },
    compact: boolean,
    badgeCount?: number,
    badgeTone: 'success' | 'danger' = 'success'
  ) => {
    const Icon = item.icon;
    const active = tab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        data-nx-active={active ? 'true' : undefined}
        onClick={() => selectTab(item.id)}
        title={compact ? item.label : undefined}
        aria-current={active ? 'page' : undefined}
        style={{
          color: active ? 'var(--nx-text-primary)' : 'var(--nx-text-secondary)',
        }}
        className={`relative z-10 w-full px-3 py-2 rounded-[var(--nx-radius-md)] text-[13px] font-medium flex items-center gap-2.5 transition-colors ${
          active ? '' : 'nx-hover-row'
        } ${compact ? 'justify-center' : 'justify-between'}`}
      >
        <span className={`flex items-center gap-2.5 min-w-0 ${compact ? 'justify-center' : ''}`}>
          <Icon
            className="w-4 h-4 shrink-0 transition-colors"
            style={{ color: active ? 'var(--nx-accent-fg)' : 'currentColor' }}
          />
          {!compact && <span className="truncate">{item.label}</span>}
        </span>
        {!compact && badgeCount !== undefined && badgeCount > 0 && (
          <span
            className="text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-full leading-none"
            style={{
              backgroundColor: `var(--nx-${badgeTone}-soft)`,
              color: `var(--nx-${badgeTone})`,
            }}
          >
            {badgeCount}
          </span>
        )}
      </button>
    );
  };

  const renderNavContent = (compact: boolean, navRef?: React.RefObject<HTMLElement>) => (
    <>
      <nav
        ref={navRef}
        aria-label="Navegação principal"
        className="relative flex-1 p-2.5 space-y-1 overflow-y-auto"
      >
        {navRef && <SlidingIndicator containerRef={navRef} activeKey={`${tab}-${compact}-${optionalNavItems.length}`} className="nx-nav-pill" />}

        {!compact && (
          <div className="px-3 pb-1 pt-0.5 nx-kicker">
            Núcleo
          </div>
        )}
        {coreNavItems.map((item) =>
          renderNavItem(
            item,
            compact,
            item.id === 'cloud'
              ? runningSitesCount
              : item.id === 'system'
                ? threatCount
                : undefined,
            item.id === 'system' ? 'danger' : 'success'
          )
        )}

        {optionalNavItems.length > 0 && (
          <div className="pt-3 mt-3 border-t space-y-1" style={{ borderColor: 'var(--nx-border)' }}>
            {!compact && (
              <div className="px-3 pb-1 nx-kicker">
                Estúdios & Extensões
              </div>
            )}
            {optionalNavItems.map((item) => renderNavItem(item, compact))}
          </div>
        )}

        <div className="pt-3 mt-3 border-t space-y-1" style={{ borderColor: 'var(--nx-border)' }}>
          {!compact && (
            <div className="px-3 pb-1 nx-kicker">
              Sistema
            </div>
          )}
          {renderNavItem({ id: 'settings', label: 'Definições & Cofre', icon: Settings }, compact)}
        </div>
      </nav>

      <LiveTelemetryWidget compact={compact} />
    </>
  );

  const ActiveNavIcon = activeNavMeta.icon;

  return (
    <div
      className="flex h-screen overflow-hidden md:p-2.5 md:gap-2.5"
      style={{ backgroundColor: 'var(--nx-bg-canvas)', color: 'var(--nx-text-primary)' }}
    >
      {/* Skip link WCAG 2.2 */}
      <a
        href="#nx-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-3.5 focus:py-2 focus:rounded-[var(--nx-radius-md)] focus:text-xs focus:font-medium"
        style={{ backgroundColor: 'var(--nx-accent)', color: 'var(--nx-accent-contrast)' }}
      >
        Saltar para o conteúdo principal
      </a>

      {/* Navigation Rail Desktop */}
      <aside
        className={`hidden md:flex flex-col shrink-0 nx-rail overflow-hidden transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[4.5rem]' : 'w-64'
        }`}
      >
        <div
          className={`h-14 px-3.5 border-b flex items-center ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
          style={{ borderColor: 'var(--nx-border)' }}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <NexusBrandMark size={30} />
              <div className="min-w-0 leading-tight">
                <div className="font-semibold text-[14px] nx-display truncate">AStrians Nexus</div>
                <div className="text-[10px] font-mono uppercase tracking-[0.12em]" style={{ color: 'var(--nx-text-muted)' }}>
                  Astral Atelier
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="p-2 rounded-[var(--nx-radius-sm)] nx-hover-row nx-control"
            style={{ color: 'var(--nx-text-muted)' }}
            aria-label={sidebarCollapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {renderNavContent(sidebarCollapsed, desktopNavRef)}
      </aside>

      {/* Drawer Mobile (< md) */}
      {mobilePresence.mounted &&
        createPortal(
          <div
            id="nx-mobile-nav"
            className="fixed inset-0 z-40 md:hidden flex bg-black/60 transition-opacity duration-150"
            style={{ opacity: mobilePresence.stage === 'idle' ? 1 : 0 }}
            role="dialog"
            aria-modal="true"
            aria-label="Menu de navegação"
            onClick={closeMobileMenu}
          >
            <aside
              ref={mobileDrawerRef}
              className="w-72 h-full flex flex-col border-r transition-transform duration-150"
              style={{
                backgroundColor: 'var(--nx-bg-surface)',
                borderColor: 'var(--nx-border)',
                transform: mobilePresence.stage === 'idle' ? 'translate3d(0, 0, 0)' : 'translate3d(-100%, 0, 0)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="h-14 px-4 border-b flex items-center justify-between"
                style={{ borderColor: 'var(--nx-border)' }}
              >
                <div className="flex items-center gap-2.5">
                  <NexusBrandMark size={28} />
                  <span className="font-semibold text-sm nx-display">AStrians Nexus</span>
                </div>
                <button
                  ref={mobileCloseRef}
                  type="button"
                  onClick={closeMobileMenu}
                  className="p-2 rounded-[var(--nx-radius-sm)] nx-hover-row"
                  aria-label="Fechar menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {renderNavContent(false)}
            </aside>
          </div>,
          getModalRoot()
        )}

      {/* Main Workspace Stage */}
      <div className="flex-1 flex flex-col min-w-0 nx-stage overflow-hidden">
        <header
          className="h-14 px-4 sm:px-6 nx-command-bar flex items-center justify-between gap-3 shrink-0"
          style={DRAG_REGION_STYLE}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              ref={mobileTriggerRef}
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-expanded={mobileMenuOpen}
              aria-controls="nx-mobile-nav"
              className="md:hidden p-2 rounded-[var(--nx-radius-sm)] border nx-hover-row shrink-0"
              style={{ borderColor: 'var(--nx-border)', ...NO_DRAG_STYLE }}
              aria-label="Abrir navegação"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="hidden lg:flex items-center gap-2 text-xs min-w-0">
              <span
                className="w-6 h-6 rounded-[var(--nx-radius-xs)] flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--nx-accent-soft)', color: 'var(--nx-accent-fg)' }}
                aria-hidden="true"
              >
                <ActiveNavIcon className="w-3.5 h-3.5" />
              </span>
              <span style={{ color: 'var(--nx-text-muted)' }}>Workspace</span>
              <span style={{ color: 'var(--nx-border-strong)' }}>/</span>
              <strong className="font-semibold nx-display text-[13px] truncate" style={{ color: 'var(--nx-text-primary)' }}>
                {activeNavMeta.label}
              </strong>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-1 sm:flex-none justify-end min-w-0" style={NO_DRAG_STYLE}>
            <HealthChip onOpenShields={() => jumpSystemSubTab('shields')} />
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex-1 sm:flex-none sm:w-56 lg:w-72 max-w-xs min-w-0 px-3 py-1.5 rounded-full border text-xs flex items-center justify-between nx-control nx-hover-row"
              style={{
                backgroundColor: 'var(--nx-bg-raised)',
                borderColor: 'var(--nx-border)',
                color: 'var(--nx-text-muted)',
                boxShadow: 'var(--nx-shadow-card)',
              }}
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--nx-accent-fg)' }} aria-hidden="true" />
                <span className="truncate">Ir para comando...</span>
              </span>
              <kbd className="nx-kbd hidden sm:inline">Ctrl+K</kbd>
            </button>

            <ActivityCenterButton
              tasks={tasks}
              auditLogs={logs}
              onClearAudit={() => void handleClearAuditLogs()}
            />

            <button
              type="button"
              onClick={() => void handleSaveSettings({ theme: effectiveDark ? 'light' : 'dark' })}
              className="p-2 rounded-full border nx-control nx-hover-row shrink-0"
              style={{
                backgroundColor: 'var(--nx-bg-raised)',
                borderColor: 'var(--nx-border)',
                color: 'var(--nx-text-secondary)',
                boxShadow: 'var(--nx-shadow-card)',
              }}
              aria-label="Alternar tema claro e escuro"
            >
              {effectiveDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main id="nx-main-content" tabIndex={-1} className="flex-1 overflow-y-auto px-4 sm:px-7 py-6 focus:outline-none">
          <div className="max-w-[78rem] mx-auto space-y-5 nx-view">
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
                            const result = await window.nexus.installUpdate();
                            if (!result.applied) {
                              setUpdateAlert(null);
                              setUpdateProgress(null);
                              toast({ tone: 'success', text: result.message });
                            }
                          } catch (err) {
                            setUpdateProgress(null);
                            toast({
                              tone: 'error',
                              text: err instanceof Error ? err.message : 'Falha ao instalar a atualização.',
                            });
                          }
                        }}
                        className="underline font-medium"
                      >
                        {updateAlert.assetName?.toLowerCase().endsWith('.deb')
                          ? 'Baixar pacote .deb'
                          : 'Atualizar e Reiniciar'}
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
                        setThreatCount(0);
                        jumpSystemSubTab('scanner');
                      }}
                      className="underline font-medium"
                    >
                      Mover para Quarentena
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setThreatAlert(null);
                        setThreatCount(0);
                      }}
                      className="underline font-medium"
                    >
                      Dispensar
                    </button>
                  </div>
                </div>
              </Notice>
            )}
            {modulesReady && settings.hasCompletedOnboarding === false ? (
              <FirstRunSetup onComplete={(destination) => void completeOnboarding(destination)} />
            ) : (
              <>
                {tab === 'dashboard' && (
                  <ModuleErrorBoundary moduleName="Visão Geral">
                    <DashboardView
                      projects={projects}
                      tasks={tasks}
                      logs={logs}
                      onNavigate={handleCoreNavigate}
                      onClearAuditLogs={handleClearAuditLogs}
                    />
                  </ModuleErrorBoundary>
                )}
                {tab === 'system' && (
                  <ModuleErrorBoundary moduleName="Sistema & Proteção">
                    <Suspense fallback={<ViewSkeleton label="A carregar Sistema e Proteção" />}>
                      <SystemGuardView requestedTab={systemSubTabReq} />
                    </Suspense>
                  </ModuleErrorBoundary>
                )}
                {tab === 'toolkit' && (
                  <ModuleErrorBoundary moduleName="Canivete Suíço Pro">
                    <Suspense fallback={<ViewSkeleton label="A carregar Canivete Suíço Pro" />}>
                      <ToolkitView />
                    </Suspense>
                  </ModuleErrorBoundary>
                )}
                {tab === 'cloud' && (
                  <ModuleErrorBoundary moduleName="Cloud & Dev Host">
                    <Suspense fallback={<ViewSkeleton label="A carregar Cloud e Dev Host" />}>
                      <CloudHostView projects={projects} onRefresh={refreshProjects} logs={hostLogs} />
                    </Suspense>
                  </ModuleErrorBoundary>
                )}
                {tab === 'nexus-map' && (
                  <ModuleErrorBoundary moduleName="Mapa Nexus">
                    <Suspense fallback={<ViewSkeleton label="A carregar o Mapa Nexus" />}>
                      <NexusMapView projects={projects} onNavigate={handleCoreNavigate} />
                    </Suspense>
                  </ModuleErrorBoundary>
                )}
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
                  <ModuleErrorBoundary moduleName="Definições & Cofre">
                    <Suspense fallback={<ViewSkeleton label="A carregar Definições" />}>
                      <SettingsView
                        settings={settings}
                        onSaveSettings={handleSaveSettings}
                        onRefreshProjects={refreshProjects}
                        onModulesChanged={refreshModules}
                        requestedTab={settingsSubTabReq}
                      />
                    </Suspense>
                  </ModuleErrorBoundary>
                )}
              </>
            )}
          </div>
        </main>

        {/* Barra de Estado Operacional */}
        <footer
          className="min-h-8 py-1 px-4 sm:px-6 border-t text-[11px] tabular-nums flex items-center justify-between gap-2 shrink-0 whitespace-nowrap"
          style={{
            backgroundColor: 'var(--nx-bg-surface)',
            borderColor: 'var(--nx-border)',
            color: 'var(--nx-text-muted)',
          }}
        >
          <StatusBarTelemetry />
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <span className="inline-flex items-center gap-1.5">
              {activeTaskCount > 0 && (
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--nx-accent-fg)' }}
                  aria-hidden="true"
                />
              )}
              <span>Tarefas em curso: {activeTaskCount}</span>
            </span>
            <span>Sites ativos: {runningSitesCount}</span>
          </div>
        </footer>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={paletteItems} />
    </div>
  );
};
