# AStrians Nexus — Design System ("Precision Technical Atelier")

Referência canónica de tokens, tipografia, composição, primitivas reutilizáveis e regras de acessibilidade de `apps/desktop/src/`.

## 1. Tokens Visuais (`src/styles/tokens.css`)

| Categoria | Token | Claro ("Mineral Paper") | Escuro ("Obsidian Graphite") | Finalidade |
|---|---|---|---|---|
| **Superfícies** | `--nx-bg-canvas` | `#f7f7f5` | `#0b0b0d` | Fundo principal da janela |
| | `--nx-bg-surface` | `#ffffff` | `#131316` | Painéis, tabelas e sidebar |
| | `--nx-bg-raised` | `#fcfcfa` | `#17171c` | Instrumentos elevados (KPIs, bancada IA) sem sombra pesada |
| | `--nx-bg-subtle` | `#efeff0` | `#1b1b20` | Barras auxiliares, pistas e placeholders |
| | `--nx-bg-elevated` | `#ffffff` | `#1c1c22` | Sobreposições (`CommandPalette`, `ConfirmDialog`) |
| **Bordas** | `--nx-border` | `rgba(20, 20, 19, 0.1)` | `rgba(255, 255, 255, 0.08)` | Contornos e divisores hairline |
| | `--nx-border-strong` | `rgba(20, 20, 19, 0.2)` | `rgba(255, 255, 255, 0.16)` | Hover em inputs e bordas vazias |
| **Texto** | `--nx-text-primary` | `#141413` | `#f4f4f2` | Títulos e texto principal |
| | `--nx-text-secondary` | `#52514d` | `#b0b0ba` | Subtítulos e labels |
| | `--nx-text-muted` | `#6e6d68` | `#84848f` | Metadados e caminhos de ficheiro |
| **Acento** | `--nx-accent` | `#c2410c` | `#c2410c` | Preenchimento CTA e `accent-color` nativo |
| | `--nx-accent-fg` | `#c2410c` | `#fb923c` | Texto de acento, badges e ícones (AA/AAA) |
| | `--nx-accent-soft` | `rgba(194, 65, 12, 0.1)` | `rgba(234, 88, 12, 0.16)` | Seleção em sidebar, tabs e paleta |
| **Estados** | `--nx-success` | `#14732f` | `#22c55e` | Sucesso / serviço ativo (AA sobre `*-soft`) |
| | `--nx-warning` | `#92400e` | `#f59e0b` | Aviso / fallback (AA sobre `*-soft`) |
| | `--nx-danger` | `#b91c1c` | `#f87171` | Texto de erro e alertas (AA sobre `*-soft`) |
| | `--nx-danger-fill` | `#b91c1c` | `#b91c1c` | Fundo de botões destrutivos com texto `#ffffff` (6.47:1 AA) |
| | `--nx-info` | `#0369a1` | `#38bdf8` | Informação neutra |
| **Consola** | `--nx-terminal-bg` | `#101114` | `#08080a` | Logs do Host e saída REA |
| | `--nx-terminal-text` | `#d4f4dd` | `#bbf7d0` | Texto principal em terminal |
| **Raios** | `--nx-radius-sm/md/lg` | `0.25rem` / `0.375rem` / `0.5rem` | Igual | Escala geométrica estrita |

## 2. Tipografia & Densidade

- **Sans**: `Inter Variable` (self-hosted via `@fontsource-variable/inter`, subset latino) com `system-ui` como último recurso.
- **Mono**: `JetBrains Mono` (self-hosted via `@fontsource/jetbrains-mono`, pesos 400/500/600, subset latino) para caminhos, portas, hashes SHA-256 e atalhos `<kbd>`.
- As fontes são embutidas pelo Vite (`.woff2` com hash), pré-carregadas em `main.tsx` e permitidas pela CSP (`font-src 'self' data:`), garantindo rendering idêntico em Windows e Linux sem pedidos externos.
- **Escala**: utilitário `text-xs` fixado em 13 px/18 px para linhas de dados; KPIs em 28 px via `--nx-kpi-size`; ritmo vertical 4/8/12/16/24 (painéis `p-4`, páginas `space-y-6`).
- **Arranque sem flash**: `public/theme-boot.js` (script clássico marcado com `vite-ignore`, executado antes do bundle) aplica a classe `.dark` e `color-scheme` a partir de `localStorage['nx-theme']`; o `BrowserWindow` usa `#0b0b0d` / `#f7f7f5` como cor de fundo para o primeiro frame coincidir com o tema.
- **Classes utilitárias (`src/index.css`)**: `.nx-surface`, `.nx-raised`, `.nx-subtle`, `.nx-overlay`, `.nx-terminal`, `.nx-kicker`, `.nx-kpi`, `.nx-input`, `.tabular-nums`.

## 3. Inventário de Primitivas (`src/components/ui/index.ts`)

- `Button`: variantes `primary | secondary | ghost | danger`, tamanhos `sm | md`, estado `loading`.
- `Badge`: variantes `neutral | accent | success | warning | danger | info`.
- `Notice`: `role="alert" | "status"` com `aria-live="polite"`.
- `PageHeader` & `EmptyState`: cabeçalho uniforme com descrição + ações, e estado vazio acionável.
- `Panel`: secção estandardizada com cabeçalho hairline, ações opcionais e corpo configurável (`flush`).
- `Tabs`: separadores WAI-ARIA (`role="tablist"`, `role="tab"`, `aria-controls`, *roving focus* via `ArrowLeft`/`ArrowRight`/`Home`/`End`).
- `FilterPills`: barra de filtros com `aria-pressed` e contagens `tabular-nums`.
- `MeterBar`: barra de telemetria (`role="progressbar"`) para CPU, RAM, progresso e scores.
- `ConfirmDialog`: modal `role="alertdialog"` portado para `#nx-modal-root`, foco inicial em cancelar, *focus trap* e fecho por `Escape`.
- `ToastProvider` + `useToast()`: feedback de ações em `aria-live`, com auto-dismiss para sucesso/info e erros persistentes.
- `Skeleton`/`SkeletonRows`: estados de carregamento distintos de vazio e erro.

## 4. Regras Anti-Genérico, Acessibilidade e Responsividade

- Zero gradientes decorativos, zero glassmorphism sem função e sombras restritas a `.nx-overlay`.
- Conteúdo principal limitado a `max-w-6xl` com sidebar retrátil em desktop (`w-56` <-> `w-14`) e *drawer* acessível em `< md`.
- `*:focus-visible` obrigatório, *skip-link* `#nx-main-content` com `tabIndex={-1}`, e `@media (prefers-reduced-motion: reduce)` global.
- **Resiliência de IPC**: cada vista normaliza payloads (`Array.isArray(...) ? ... : []`, `?? null`) antes de alimentar estado, de modo a que uma resposta parcial do processo principal degrade para *empty state* em vez de quebrar o módulo; `ModuleErrorBoundary` continua a ser a última linha de defesa.

## 5. Mapa Nexus (3D)

- **Propósito**: topologia operacional — nós representam o núcleo e os projetos alojados; arestas representam a ligação ao núcleo. O 3D não é decoração: responde a "o que está a correr, em que porta e em que estado".
- **Guardrails de runtime**: exige `WebGL 2`; sem ele (ou com `prefers-reduced-motion`) a vista cai para um SVG estático com a mesma informação.
- **Orçamento de performance**: `frameloop="demand"`, DPR limitado a 1.75, pausa por `IntersectionObserver` + `visibilitychange`, chunk `lazy` (~256 KB gzip) carregado apenas ao abrir a vista. Sem física dedicada; inércia via `OrbitControls` com damping.
- **Pipeline visual**: shader Fresnel próprio nos nós, `@react-three/postprocessing` com Bloom subtil e Vignette, sem gradientes ou glassmorphism.
- **Acessibilidade**: a lista HTML de serviços (botões com `aria-pressed`) e o detalhe em `<dl>` são a interface principal para teclado e leitores de ecrã; o canvas é complementar.

## 6. Chrome de janela e ícone

- Windows usa `titleBarStyle: 'hidden'` + `titleBarOverlay` (altura 48 px), com região arrastável no header e `no-drag` nos controlos. Linux/macOS mantêm o chrome nativo até validação por ambiente.
- `build/icon.ico` contém 16/32/48/256 px; `build/icon.png` (256) permanece para Linux/AppImage.
