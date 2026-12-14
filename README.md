<div align="center">

<br />

# AStrians Nexus

**O centro de comando local para quem constrói, protege e mede o seu próprio sistema.**

Gestão de sistema · Segurança · Cloud & Dev Host · IA local · Windows e Linux

<br />

[![Release](https://img.shields.io/github/v/release/PedroMira2/AStrians?include_prereleases&style=flat-square&color=c43c0b&label=release)](https://github.com/PedroMira2/AStrians/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/PedroMira2/AStrians/ci-and-release.yml?branch=main&style=flat-square&label=CI)](https://github.com/PedroMira2/AStrians/actions)
![Plataformas](https://img.shields.io/badge/Windows%20%C2%B7%20Linux-1c1f2a?style=flat-square)
![Electron](https://img.shields.io/badge/Electron-45-1c1f2a?style=flat-square&logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-1c1f2a?style=flat-square&logo=react&logoColor=61dafb)

<br />

<img src="docs/screenshots/dashboard-dark.png" alt="AStrians Nexus — Visão Geral (tema escuro)" width="92%" />

<br />
<br />

[Descarregar](#-instalar-ou-apenas-abrir) &nbsp;·&nbsp; [Funcionalidades](#-o-que-vive-dentro) &nbsp;·&nbsp; [Desenvolver](#-desenvolver) &nbsp;·&nbsp; [Atualizações](#-atualizações-automáticas)

</div>

<br />

## ✦ Em poucas palavras

O Nexus junta numa única janela o que normalmente está espalhado por dez ferramentas: telemetria do sistema em tempo real, limpeza e proteção, alojamento local de projetos com WAF, um gateway de IA que funciona online ou offline, e estúdios especializados que só ligas quando precisas.

Tudo corre **localmente**. Os segredos ficam no cofre nativo do sistema operativo, os backups são verificáveis e nada sai da máquina sem o pedires.

<br />

## ✦ Identidade visual — Astral Atelier

Uma linguagem própria, desenhada para ser calma em uso prolongado.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/dashboard-light.png" alt="Tema claro — Warm Titanium & Alabaster" /></td>
<td width="50%"><img src="docs/screenshots/nexus-map.png" alt="Mapa Nexus — observatório 3D" /></td>
</tr>
<tr>
<td align="center"><sub><b>Warm Titanium &amp; Alabaster</b> — tema claro</sub></td>
<td align="center"><sub><b>Mapa Nexus</b> — topologia 3D viva dos teus serviços</sub></td>
</tr>
</table>

- **Rail flutuante e palco elevado** — a navegação flutua sobre a tela, o trabalho acontece num palco com profundidade real.
- **Curvatura concêntrica** — raios de `7 → 10 → 13 → 18 → 24 px` e cápsulas, para que painéis dentro de painéis respirem de forma proporcional.
- **Tipografia em três vozes** — *Space Grotesk* nos títulos, *Inter* na interface, *JetBrains Mono* nos números e caminhos. Tudo self-hosted, sem pedidos externos.
- **Movimento com intenção** — molas físicas, indicadores que deslizam entre estados e números que contam em vez de saltar. Respeita `prefers-reduced-motion`.
- **Acessível por desenho** — contraste WCAG 2.2 AA verificado por teste automático, navegação total por teclado e `Ctrl+K` para tudo.

Documentação completa em [`apps/desktop/DESIGN_SYSTEM.md`](apps/desktop/DESIGN_SYSTEM.md).

<br />

## ✦ O que vive dentro

<table>
<tr>
<td width="50%" valign="top">

### Telemetria em tempo real
CPU, memória, rede, disco e os processos mais pesados, atualizados ao segundo. Clica no widget lateral para abrir o monitor completo e escolher entre `1 s`, `3 s` ou pausa.

### Sistema & Proteção
Limpeza de caches, duplicados por SHA-256, Shredder DoD 5220.22-M, quarentena cifrada AES-256-GCM e ponte opcional para ClamAV / YARA.

### Cloud & Dev Host
Alojamento local multi-projeto com WAF, templates, túneis Cloudflare, PocketBase embutido, gestão de `.env` e backups `.tar.gz` verificáveis.

</td>
<td width="50%" valign="top">

### Mapa Nexus
Observatório 3D dos projetos alojados, com portas ativas e ligações ao núcleo. Cai para uma vista estática se não houver WebGL.

### Gateway de IA
Gemini com *Search Grounding*, Ollama local e heurística offline, com fallback automático entre eles.

### Centro de Atividade & `Ctrl+K`
Tarefas em curso e eventos recentes num só painel. A paleta de comandos navega, alterna tema e **inicia ou pára servidores** sem tirar as mãos do teclado.

</td>
</tr>
</table>

<details>
<summary><b>Estúdios opcionais</b> &nbsp;<sub>desligados por omissão, ativam-se em Definições → Módulos</sub></summary>

<br />

| Estúdio | O que faz |
| --- | --- |
| **Laboratório RE** | Integração segura com a CLI `reaproject` |
| **Estúdio de Voz IA** | Sidecar Python em `127.0.0.1` com token efémero `X-Nexus-Token` |
| **RadarInvest Global** | Análise multi-mercado, simulador de capital e cenários, agendamento periódico |
| **Media Capture** | Janela isolada (`sandbox: true`) com extração, FFmpeg e catálogo SQLite |
| **Vocalis AI** | Treino de oratória e fluência sobre o sidecar de voz |
| **Cloud Sync** | Exportação portátil e envio remoto cifrados (AES-256-GCM + `scrypt`) para PocketBase / Supabase |

<br />

<img src="docs/screenshots/radar-invest.png" alt="RadarInvest Global" width="88%" />

</details>

<br />

## ✦ Instalar ou apenas abrir

Descarrega a versão mais recente em **[Releases](https://github.com/PedroMira2/AStrians/releases/latest)**.

| Sistema | Instalar | Clicar e abrir (sem instalar) |
| --- | --- | --- |
| **Windows 10 / 11** | `AStrians-Nexus-Setup-*.exe` | `AStrians-Nexus-Portable-*.exe` |
| **Linux** | `AStrians-Nexus-*-amd64.deb` | `AStrians-Nexus-*-x86_64.AppImage` |

Já tens o repositório clonado e compilado? Abre diretamente, sem instalar nada:

```bash
npm run open:local
```

ou faz duplo clique em `Abrir AStrians Nexus (Linux).desktop` / `Abrir AStrians Nexus (Windows).vbs` na raiz do projeto.

<br />

## ✦ Atualizações automáticas

Quem já tem o Nexus instalado é avisado dentro da app quando existe uma versão nova, e atualiza com um clique.

```mermaid
flowchart LR
    A["push para main"] --> B["CI: typecheck e testes<br/>Linux + Windows"]
    B --> C["Build dos instaladores"]
    C --> D["Release Omega<br/>+ update-manifest.json"]
    D --> E["App instalada<br/>deteta nova versão"]
    E --> F["Download + SHA-256<br/>+ instalação"]
```

- Cada build da `main` publica a sua própria release **Omega** (`1.0.0-omega.<n>`), marcada como *Latest*. Tags `vX.Y.Z[-pre]` usam a versão da tag.
- O atualizador lê `update-manifest.json` e **exige SHA-256 válido** antes de instalar. Sem manifesto ou hash válido, nada é aplicado.
- **AppImage** e **Windows (NSIS)** atualizam automaticamente. Em Linux com `.deb`, o pacote é descarregado para instalação manual.

<br />

## ✦ Desenvolver

**Requisitos:** Node.js `>= 22.13` (para `node:sqlite` sem flags), npm `>= 10` e `tar` no `PATH`.

```bash
git clone https://github.com/PedroMira2/AStrians.git
cd AStrians
npm ci
npm run dev
```

`npm run dev` abre o Electron com o sandbox ativo. Em VS Code via Flatpak, o launcher delega apenas o processo Electron ao host; não usa `--no-sandbox`.

| Comando | Para quê |
| --- | --- |
| `npm run typecheck` | Todos os workspaces **e** `e2e/` |
| `npm test` | Testes unitários (`packages/**/tests`, `apps/**/tests`) |
| `npm run test:e2e` | Integração tier-1: IPC, kernel, serviços, segurança, updates |
| `npm run test:all` | Unitários + integração |
| `npm run build` | Build de produção com orçamento de bundle verificado |
| `npm run dist:win` · `npm run dist:linux` | Gerar instaladores |
| `python3 -m unittest scripts/verify_phase1_static.py -v` | Auditoria estática, de esquema SQLite e de segurança |

<details>
<summary><b>Arquitetura do monorepo</b></summary>

<br />

```text
apps/
  desktop/            Electron + React + Vite + Tailwind
packages/
  contracts/          Tipos e contratos IPC partilhados
  database/           SQLite (WAL) + MigrationWizard não-destrutivo
  ai-gateway/         Gemini, Ollama e fallback heurístico
  security-engines/   Limpeza, shredder, quarentena, scanner
  host-engines/       Cloud Host, WAF, túneis, backups
  re-core/            Laboratório RE
  invest-core/        RadarInvest
  media-capture/      Captura isolada + FFmpeg
  cloud-sync/         Exportação e envio cifrados
sidecars/
  voice-python/       Servidor de voz local
e2e/                  Testes de integração tier-1
```

</details>

<br />

## ✦ Privacidade e dados

- O fluxo inicial prioriza **Cloud & Dev Host**. Em instalações novas, as extensões começam desativadas; as preferências de instalações existentes são preservadas.
- Chaves de integração só são guardadas quando o armazenamento seguro do sistema operativo está disponível. **Nunca** se usa Base64 como substituto de cifragem.
- A exportação portátil e o envio remoto cifram localmente definições, metadados dos projetos e até 10 relatórios. A passphrase exige 12+ caracteres, nunca é transmitida nem guardada, e o Cofre de Segredos fica de fora. O envio remoto é unidirecional.
- **Exportar diagnóstico** grava apenas dados operacionais resumidos — sem segredos, caminhos ou detalhes de projetos.
- Os backups `.tar.gz` podem ser verificados e restaurados na app. A restauração valida caminhos e links, extrai numa área temporária privada e cria uma pasta nova sem sobrescrever nada; `node_modules`, `.git` e `dist` ficam fora do backup.

<br />

<div align="center">

<sub>Construído por <a href="https://github.com/PedroMira2">Pedro Mira</a> · Windows e Linux · Tudo correeeeeeeeeeee na tua máquina</sub>

</div>
