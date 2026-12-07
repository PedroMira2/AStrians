# AStrians Nexus — Design System ("Precision Technical Atelier")

Referência canónica de tokens, tipografia, composição, primitivas reutilizáveis e regras de acessibilidade de `apps/desktop/src/`.

## 1. Tokens Visuais (`src/styles/tokens.css`)

| Categoria | Token | Claro ("Mineral Paper") | Escuro ("Obsidian Graphite") | Finalidade |
|---|---|---|---|---|
| **Superfícies** | `--nx-bg-canvas` | `#f7f7f5` | `#0b0b0d` | Fundo principal da janela |
| | `--nx-bg-surface` | `#ffffff` | `#131316` | Painéis, tabelas e sidebar |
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
| **Estados** | `--nx-success` | `#15803d` | `#22c55e` | Sucesso / serviço ativo |
| | `--nx-warning` | `#b45309` | `#f59e0b` | Aviso / fallback |
| | `--nx-danger` | `#b91c1c` | `#ef4444` | Texto de erro e alertas (AA em superfícies) |
| | `--nx-danger-fill` | `#b91c1c` | `#b91c1c` | Fundo de botões destrutivos com texto `#ffffff` (6.47:1 AA) |
| | `--nx-info` | `#0369a1` | `#38bdf8` | Informação neutra |
| **Consola** | `--nx-terminal-bg` | `#101114` | `#08080a` | Logs do Host e saída REA |
| | `--nx-terminal-text` | `#d4f4dd` | `#bbf7d0` | Texto principal em terminal |
| **Raios** | `--nx-radius-sm/md/lg` | `0.25rem` / `0.375rem` / `0.5rem` | Igual | Escala geométrica estrita |

## 2. Tipografia & Densidade

- **Sans**: `Inter`, `Segoe UI`, `system-ui`, `-apple-system` com OpenType `'cv02', 'cv03', 'cv04', 'cv11'`.
- **Mono**: `JetBrains Mono`, `Cascadia Code`, `Consolas` para caminhos, portas, hashes SHA-256 e atalhos `<kbd>`.
- **Classes utilitárias (`src/index.css`)**: `.nx-surface`, `.nx-subtle`, `.nx-overlay`, `.nx-terminal`, `.nx-kicker`, `.nx-kpi`, `.nx-input`, `.tabular-nums`.

## 3. Inventário de Primitivas (`src/components/ui/index.ts`)

- `Button`: variantes `primary | secondary | ghost | danger`, tamanhos `sm | md`, estado `loading`.
- `Badge`: variantes `neutral | accent | success | warning | danger | info`.
- `Notice`: `role="alert" | "status"` com `aria-live="polite"`.
- `PageHeader` & `EmptyState`: cabeçalho uniforme com descrição + ações, e estado vazio acionável.
- `Panel`: secção estandardizada com cabeçalho hairline, ações opcionais e corpo configurável (`flush`).
- `Tabs`: separadores WAI-ARIA (`role="tablist"`, `role="tab"`, `aria-controls`, *roving focus* via `ArrowLeft`/`ArrowRight`/`Home`/`End`).
- `FilterPills`: barra de filtros com `aria-pressed` e contagens `tabular-nums`.
- `MeterBar`: barra de telemetria (`role="progressbar"`) para CPU, RAM, progresso e scores.
- `ConfirmDialog`: modal `role="alertdialog"` com foco inicial em cancelar e fecho por `Escape`.

## 4. Regras Anti-Genérico, Acessibilidade e Responsividade

- Zero gradientes decorativos, zero glassmorphism sem função e sombras restritas a `.nx-overlay`.
- Conteúdo principal limitado a `max-w-6xl` com sidebar retrátil em desktop (`w-56` <-> `w-14`) e *drawer* acessível em `< md`.
- `*:focus-visible` obrigatório, *skip-link* `#nx-main-content` com `tabIndex={-1}`, e `@media (prefers-reduced-motion: reduce)` global.
