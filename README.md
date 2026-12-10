# AStrians Nexus — Plataforma Modular Multiplataforma (Fases 1, 2 e 3)

Plataforma desktop modular para **Windows e Linux** construída a partir da auditoria e consolidação do ecossistema `Projetos/`.

## Arquitetura Implementada (Fases 1 a 3)

1. **Núcleo & Sistema (`@nexus/contracts`, `@nexus/database`, `@nexus/ai-gateway`, `@nexus/security-engines`, `@nexus/host-engines`)**
   - Base **SQLite** unificada (`node:sqlite` em WAL) + `MigrationWizard` não-destrutivo.
   - Gateway de IA centralizado (Gemini + Search Grounding + Ollama local + fallback heurístico) e `SecretsVault` (`safeStorage`).
   - Limpeza de caches Win/Linux, duplicados 3-fases (SHA-256 completo), Shredder DoD 5220.22-M, scanner heurístico, quarentena AES-256-GCM, ponte opcional **ClamAV/YARA** e Cloud Host com WAF/backups `.tar.gz`.
   - `CoreScheduler`, `NotificationService`, `Tray`, modo Anti-Suspensão (`powerSaveBlocker`) e `updater.ts`.
   - **Mapa Nexus**: topologia 3D (Three.js/R3F) dos projetos alojados, com fallback estático em WebGL ausente ou `prefers-reduced-motion`.
2. **Módulos Opcionais & Extensões (`@nexus/re-core`, `@nexus/invest-core`, `@nexus/media-capture`, `@nexus/cloud-sync`, `sidecars/voice-python`)**
   - **Laboratório RE:** integração CLI segura com `reaproject`.
   - **Estúdio de Voz IA:** sidecar Python em `127.0.0.1` com token efémero `X-Nexus-Token`, integrado também ao workspace **Vocalis AI**.
   - **RadarInvest Global:** análise e simulador de capital/cenários com agendamento periódico.
   - **Media Capture (CAPFACE Isolado):** janela isolada com `sandbox: true` e persistência no SQLite.
   - **Cloud Sync:** exportação/importação portátil e envio remoto cifrados (AES-256-GCM + `scrypt`) para PocketBase/Supabase.
3. **CI/CD Multiplataforma (`.github/workflows/ci-and-release.yml`)**
   - Matriz automática `ubuntu-latest` + `windows-latest` para `typecheck` (incluindo `e2e/`), Vitest unitário, integração tier-1 (`npm run test:e2e`), testes Python e geração de instaladores (`.exe`, `.AppImage`, `.deb`).

## Requisitos de Execução (Windows e Linux)

- **Node.js >= 22.13.0** (necessário para usar o módulo nativo `node:sqlite` sem flags experimentais).
- **npm >= 10**.
- `tar` no PATH (incluído nativamente no Windows 10/11 e Linux) para snapshots de backup.

## Como Instalar e Executar

```bash
cd AStriansNexus
npm ci
npm run typecheck
npm test
npm run dev
```

`npm run dev` inicia o Electron com o sandbox ativo. Em VS Code instalado via Flatpak, o launcher delega apenas o processo Electron ao host para contornar as restrições de namespaces da sandbox do editor; não usa `--no-sandbox`.

`npm test` corre as suites unitárias (`packages/**/tests`, `apps/**/tests`). Os fluxos de integração tier-1 (IPC + kernel + serviços) estão em `e2e/` e correm com:

```bash
npm run test:e2e   # testes de integração (IPC, serviços, segurança, updates e módulos)
npm run test:all   # unitários + integração
```

`npm run typecheck` cobre também `e2e/` (`typecheck:e2e`), pelo que uma alteração de contratos que quebre o harness falha na CI e não apenas em runtime.

Para executar a auditoria estática, de esquema SQLite e de invariantes de segurança (sem exigir Node.js):

```bash
python3 -m unittest scripts/verify_phase1_static.py -v
```

## Primeira execução, módulos e dados

- O fluxo inicial prioriza **Cloud & Dev Host**. Extensões especializadas começam desativadas em instalações novas e podem ser ativadas em **Definições → Módulos**; preferências de instalações existentes são preservadas.
- Chaves de integração só são guardadas quando o armazenamento seguro do sistema operacional está disponível. O app não usa Base64 como substituto de criptografia.
- A exportação portátil e o envio remoto cifram localmente as configurações, metadados dos projetos hospedados e até 10 relatórios (AES-256-GCM + `scrypt`). O envio exige passphrase com pelo menos 12 caracteres, nunca a transmite nem a guarda. O servidor ainda vê horário/tamanho e metadados da requisição; o Cofre de Segredos é excluído. O envio remoto é unidirecional; para importar noutro dispositivo, use a exportação/importação portátil cifrada.
- **Exportar diagnóstico** grava apenas dados operacionais resumidos (versões, estados de módulos, contagens e metadados de auditoria), sem valores de segredos, caminhos ou detalhes de projetos.
- Backups `.tar.gz` podem ser verificados e restaurados pelo app. A restauração valida os caminhos/links do arquivo, extrai numa área temporária privada e cria uma nova pasta no destino sem sobrescrever arquivos existentes; `node_modules`, `.git` e `dist` não fazem parte do backup.

## Atualizações

- Builds da branch principal recebem versões monotônicas `0.1.0-mvp.<run>`; tags `vX.Y.Z[-pre]` usam a versão da tag.
- O atualizador lê `update-manifest.json` da release e exige SHA-256 válido antes de instalar um artefato. Uma release sem manifesto/hash válido não será aplicada.
- O AppImage pode ser substituído automaticamente. Para instalações Linux via `.deb`, o pacote é baixado para instalação manual; Windows usa o instalador NSIS.

## Como Gerar Instaladores

- **Windows (NSIS `.exe` + Portátil):**
  ```bash
  npm run dist:win
  ```
- **Linux (`.AppImage` + `.deb`):**
  ```bash
  npm run dist:linux
  ```
