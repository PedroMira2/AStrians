# Astral Atelier — Design System do AStrians Nexus

Identidade visual oficial da consola desktop **AStrians Nexus**: rigor arquitetónico inspirado no hardware e interfaces da Apple, leveza cinética da Google, precisão editorial da Stripe e pragmatismo tátil de ferramentas de engenharia modernas, sem recorrer a genéricos SaaS ou templates padronizados.

## Princípios Diretores

1. **Silhueta de Palco & Rail Flutuante**: A aplicação separa o rail lateral flutuante (`.nx-rail`) do palco de trabalho elevado (`.nx-stage`), criando leitura imediata de profundidade física sem ruído decorativo.
2. **Hierarquia Concêntrica de Raios**: Todos os contentores seguem uma progressão geométrica consistente para que painéis aninhados mantenham margens óticas proporcionais:
   - `--nx-radius-xs` (`7px`) — micro-tags e ícones inline
   - `--nx-radius-sm` (`10px`) — botões, campos, linhas interativas
   - `--nx-radius-md` (`13px`) — cartões secundários e painéis internos
   - `--nx-radius-lg` (`18px`) — cartões elevados `.nx-raised` e painéis principais
   - `--nx-radius-xl` (`24px`) — palco `.nx-stage`, modais e secções hero
   - `--nx-radius-pill` (`9999px`) — segmentos, chips de estado e pesquisa `Ctrl+K`
3. **Tipografia Editorial em 3 Níveis (100% self-hosted)**:
   - **Display** (`--nx-font-display`, *Space Grotesk Variable*): títulos, H1, KPIs e identidade de marca (`.nx-display`).
   - **UI / Corpo** (`--nx-font-sans`, *Inter Variable*): legibilidade neutra em densidade operacional.
   - **Técnica** (`--nx-font-mono`, *JetBrains Mono*): portas, caminhos, IPs, JSON, hashes e tabelas numéricas com `tabular-nums`.
4. **Movimento Físico com Contenção**: Motor de molas (`src/lib/motion.ts`) e primitivos (`SlidingIndicator`, `TiltSurface`, `AnimatedNumber`, `StaggerGroup`, `useAnimatedPresence`) com easing natural e respeito rigoroso por `prefers-reduced-motion: reduce`.

## Tokens Cromáticos & Contraste WCAG 2.2 AA

Definidos em `apps/desktop/src/styles/tokens.css` (e espelhados antes da pintura em `src/theme/themeBoot.ts` e `public/theme-boot.js`):

| Papel Semântico | Light (*Warm Titanium & Alabaster*) | Dark (*Deep Astral Carbon*) |
| --- | --- | --- |
| `--nx-bg-canvas` | `#f3f2ee` | `#08090d` |
| `--nx-bg-stage` | `#f8f7f4` | `#0c0e14` |
| `--nx-bg-surface` | `#fbfaf7` | `#101218` |
| `--nx-bg-raised` | `#ffffff` | `#151821` |
| `--nx-bg-subtle` | `#ebe9e3` | `#191d28` |
| `--nx-text-primary` | `#111216` | `#f3f4f8` |
| `--nx-text-secondary` | `#454752` | `#aeb3c2` |
| `--nx-text-muted` | `#5f616e` | `#858b9c` |
| `--nx-accent` / `--nx-accent-fg` | `#c43c0b` / `#b33407` | `#c43c0b` / `#ff8a4c` |
| `--nx-success` / `--nx-warning` / `--nx-danger` / `--nx-info` / `--nx-iris` | `#0f6e3a` / `#8c4208` / `#b81d24` / `#075e8f` / `#5b3fd1` | `#34d399` / `#fbbf24` / `#fb7185` / `#38bdf8` / `#a78bfa` |

Todos os pares críticos cumprem rácio de contraste >= 4.5:1 validado em `apps/desktop/tests/uiDesignSystem.test.ts`.

## Superfícies, Primitivos UI & Gráficos

- **Superfícies** (`src/index.css`): `.nx-stage`, `.nx-rail`, `.nx-command-bar`, `.nx-card`, `.nx-card-interactive`, `.nx-raised`, `.nx-subtle`, `.nx-inset-well`, `.nx-ai-workbench`, `.nx-empty-well`, `.nx-terminal`.
- **Primitivos UI** (`src/components/ui/`): `Button`, `Badge`, `Panel`, `PageHeader`, `Tabs`, `FilterPills` (ambos com indicador deslizante por mola), `MeterBar`, `Notice`, `ConfirmDialog`, `ToastProvider`, `Skeleton`.
- **Visualização & Observatório**:
  - `NexusBrandMark` (`src/components/NexusBrandMark.tsx`): marca vetorial geométrica da órbita/núcleo.
  - Gráficos (`src/components/charts/`): `RadialGauge` (arco de 240° animado), `Sparkline` (curva Catmull-Rom com gradiente suave), `ScenarioFanChart` (leque de cenários interativo com scrubber) e `CapitalBarChart`.
  - **Mapa Nexus** (`src/components/nexus-map/`): cena 3D orbital com anéis de astrolábio vivos em `@react-three/fiber` (`NexusScene`) e alternativa vetorial `NexusMapFallback`.

## Verificação Contínua

1. `python3 scripts/verify_phase1_static.py` — valida tokens, tipografia self-hosted, classes proibidas e regressões estáticas.
2. `npm --workspace=apps/desktop run test` — valida regras de contraste WCAG AA, acessibilidade básica de formulários e presença das fontes locais.
3. `npm run build` — verifica orçamentos de bundle (`index` e `NexusMapView`).
