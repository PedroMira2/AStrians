import fs from 'node:fs';
import path from 'node:path';

export type FakeToolName =
  | 'ffmpeg'
  | 'apt'
  | 'flatpak'
  | 'cloudflared'
  | 'pocketbase'
  | 'clamscan'
  | 'python3';

export interface FakeCliConfig {
  ffmpeg?: {
    mode?: 'success' | 'slow' | 'fail';
    version?: string;
    sleepSeconds?: number;
  };
  apt?: {
    mode?: 'updates' | 'empty' | 'fail';
    customStdout?: string;
  };
  flatpak?: {
    mode?: 'updates' | 'empty' | 'fail';
    customUpdatesStdout?: string;
    customInstalledStdout?: string;
  };
  cloudflared?: {
    mode?: 'ready' | 'fail';
    tunnelUrl?: string;
  };
  pocketbase?: {
    mode?: 'ready' | 'fail';
    version?: string;
  };
  clamscan?: {
    mode?: 'clean' | 'infected' | 'error';
    outputText?: string;
  };
  python3?: {
    mode?: 'venv-success' | 'venv-fail' | 'missing';
    delegateRealPythonForServer?: boolean;
    realPythonPath?: string;
  };
}

export interface FakeCliHandle {
  binDir: string;
  logDir: string;
  install(tools: FakeCliConfig): void;
  updateConfig(tools: FakeCliConfig): void;
  readInvocations(tool: FakeToolName): string[][];
  clearInvocations(): void;
  restore(): void;
}

const TOOL_NAMES: FakeToolName[] = [
  'ffmpeg',
  'apt',
  'flatpak',
  'cloudflared',
  'pocketbase',
  'clamscan',
  'python3',
];

function resolveExecutableFromPath(exeName: string, pathEnv: string, excludeDir: string): string | null {
  const excluded = path.resolve(excludeDir);
  for (const dir of pathEnv.split(path.delimiter).filter(Boolean)) {
    if (path.resolve(dir) === excluded) continue;
    const candidate = path.join(dir, exeName);
    try {
      if (!fs.statSync(candidate).isFile()) continue;
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // try next PATH entry
    }
  }
  return null;
}

function buildToolScript(
  tool: FakeToolName,
  configPath: string,
  logDir: string,
  defaultRealPythonPath: string | null
): string {
  const invocationFile = path.join(logDir, `${tool}.invocations.jsonl`);
  return `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const args = process.argv.slice(2);
const configPath = ${JSON.stringify(configPath)};
const invocationFile = ${JSON.stringify(invocationFile)};
const tool = ${JSON.stringify(tool)};
const defaultRealPythonPath = ${JSON.stringify(defaultRealPythonPath)};

fs.mkdirSync(path.dirname(invocationFile), { recursive: true });
fs.appendFileSync(invocationFile, JSON.stringify(args) + '\\n', 'utf8');

let cfg = {};
try {
  cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
} catch {
  cfg = {};
}
const toolCfg = cfg[tool] || {};

if (tool === 'ffmpeg') {
  if (args.includes('-version') || args.includes('--version')) {
    process.stdout.write((toolCfg.version || 'ffmpeg version 7.0.2-nexus-fake') + '\\n');
    process.exit(0);
  }
  const mode = toolCfg.mode || 'success';
  if (mode === 'fail') {
    process.stderr.write('Fake ffmpeg error\\n');
    process.exit(1);
  }
  if (mode === 'slow') {
    process.on('SIGTERM', () => process.exit(143));
    process.on('SIGINT', () => process.exit(130));
    const sleepMs = Math.max(100, Number(toolCfg.sleepSeconds || 30) * 1000);
    process.stderr.write('frame=    1 fps=1.0 time=00:00:01.00 bitrate=100.0kbits/s\\n');
    const tick = setInterval(() => {
      process.stderr.write('frame=   10 fps=1.0 time=00:00:02.00 bitrate=100.0kbits/s\\n');
    }, 250);
    setTimeout(() => {
      clearInterval(tick);
      process.exit(0);
    }, sleepMs);
    return;
  }
  const outPath = args[args.length - 1];
  if (!outPath || outPath.startsWith('-')) {
    process.stderr.write('Missing output path\\n');
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, Buffer.from('FAKE_FFMPEG_MEDIA_OUTPUT:' + args.join(' '), 'utf8'));
  process.stderr.write('time=00:00:02.00\\n');
  process.exit(0);
}

if (tool === 'apt') {
  if (args[0] === 'list' && args.includes('--upgradable')) {
    const mode = toolCfg.mode || 'updates';
    if (mode === 'fail') {
      process.stderr.write('E: Could not open lock file\\n');
      process.exit(1);
    }
    if (mode === 'empty') {
      process.stdout.write('Listing...\\n');
      process.exit(0);
    }
    const out = toolCfg.customStdout || [
      'Listing...',
      'openssl/noble-updates 3.0.13-0ubuntu3.4 amd64 [upgradable from: 3.0.13-0ubuntu3.1]',
      'curl/noble-updates 8.5.0-2ubuntu10.5 amd64 [upgradable from: 8.5.0-2ubuntu10.1]',
      '',
    ].join('\\n');
    process.stdout.write(out);
    process.exit(0);
  }
  process.exit(0);
}

if (tool === 'flatpak') {
  if (args.includes('remote-ls')) {
    const mode = toolCfg.mode || 'updates';
    if (mode === 'fail') {
      process.stderr.write('error: Remote lookup failed\\n');
      process.exit(1);
    }
    if (mode === 'empty') {
      process.exit(0);
    }
    const out = toolCfg.customUpdatesStdout || 'org.mozilla.firefox\\t133.0.1\\norg.videolan.VLC\\t3.0.21\\n';
    process.stdout.write(out);
    process.exit(0);
  }
  if (args.includes('list')) {
    const out = toolCfg.customInstalledStdout || 'Firefox\\t133.0\\nVLC\\t3.0.20\\n';
    process.stdout.write(out);
    process.exit(0);
  }
  process.exit(0);
}

if (tool === 'cloudflared') {
  if (args.includes('--version')) {
    if (toolCfg.mode === 'fail') process.exit(1);
    process.stdout.write('cloudflared version 2025.2.0\\n');
    process.exit(0);
  }
  if (args[0] === 'tunnel') {
    if (toolCfg.mode === 'fail') {
      process.stderr.write('ERR failed to start tunnel\\n');
      process.exit(1);
    }
    const url = toolCfg.tunnelUrl || 'https://e2e-nexus-demo.trycloudflare.com';
    process.stderr.write('INF +------------------------------------------------------------+\\n');
    process.stderr.write('INF |  ' + url + ' |\\n');
    process.on('SIGTERM', () => process.exit(0));
    setInterval(() => {}, 1000);
    return;
  }
  process.exit(0);
}

if (tool === 'pocketbase') {
  if (args.includes('--version')) {
    if (toolCfg.mode === 'fail') process.exit(1);
    process.stdout.write((toolCfg.version || 'pocketbase version 0.25.9') + '\\n');
    process.exit(0);
  }
  if (args[0] === 'serve') {
    if (toolCfg.mode === 'fail') {
      process.stderr.write('failed to start pocketbase\\n');
      process.exit(1);
    }
    const dirArg = args.find((a) => a.startsWith('--dir='));
    if (dirArg) {
      fs.mkdirSync(dirArg.slice('--dir='.length), { recursive: true });
    }
    process.stdout.write('Server started at http://127.0.0.1:8090\\n');
    process.on('SIGTERM', () => process.exit(0));
    setInterval(() => {}, 1000);
    return;
  }
  process.exit(0);
}

if (tool === 'clamscan') {
  if (args.includes('--version')) {
    process.stdout.write('ClamAV 1.3.1/27400/Fake\\n');
    process.exit(0);
  }
  const mode = toolCfg.mode || 'clean';
  const target = args[args.length - 1] || 'unknown';
  if (mode === 'error') {
    process.stderr.write(toolCfg.outputText || 'LibClamAV Error\\n');
    process.exit(2);
  }
  if (mode === 'infected') {
    process.stdout.write((toolCfg.outputText || target + ': Eicar-Signature FOUND') + '\\n');
    process.exit(1);
  }
  process.stdout.write((toolCfg.outputText || target + ': OK') + '\\n');
  process.exit(0);
}

if (tool === 'python3') {
  const mode = toolCfg.mode || 'venv-success';
  if (mode === 'missing') {
    process.stderr.write('python3: command not found\\n');
    process.exit(127);
  }
  if (args.includes('--version')) {
    process.stdout.write('Python 3.12.3\\n');
    process.exit(0);
  }
  if (args[0] === '-m' && args[1] === 'venv' && args[2]) {
    if (mode === 'venv-fail') {
      process.stderr.write('Error: venv creation failed\\n');
      process.exit(1);
    }
    const venvBin = path.join(args[2], 'bin');
    fs.mkdirSync(venvBin, { recursive: true });
    const shim = '#!/usr/bin/env bash\\necho "venv shim $*"\\n';
    for (const binName of ['python3', 'python', 'pip']) {
      const p = path.join(venvBin, binName);
      fs.writeFileSync(p, shim, { mode: 0o755 });
      fs.chmodSync(p, 0o755);
    }
    process.exit(0);
  }
  if ((args[0] === '-m' && args[1] === 'pip') || args[0] === 'pip') {
    if (mode === 'venv-fail') {
      process.stderr.write('ERROR: pip install failed\\n');
      process.exit(1);
    }
    process.stdout.write('Successfully installed mock requirements\\n');
    process.exit(0);
  }
  if (toolCfg.delegateRealPythonForServer !== false) {
    const pythonExe = toolCfg.realPythonPath || defaultRealPythonPath;
    if (!pythonExe) {
      process.stderr.write('Real python3 binary not found in original PATH\\n');
      process.exit(127);
    }
    const child = spawn(pythonExe, args, { stdio: 'inherit' });
    let shuttingDown = false;
    const forwardSignal = (sig) => {
      if (shuttingDown) return;
      shuttingDown = true;
      if (child.exitCode === null && child.signalCode === null) {
        try {
          child.kill(sig);
        } catch {
          // child already exited
        }
        const forceTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) {
            try {
              child.kill('SIGKILL');
            } catch {
              // ignore
            }
          }
        }, 1500);
        if (typeof forceTimer.unref === 'function') forceTimer.unref();
      }
    };
    process.on('SIGTERM', () => forwardSignal('SIGTERM'));
    process.on('SIGINT', () => forwardSignal('SIGINT'));
    child.on('error', (err) => {
      process.stderr.write('Failed to spawn real python3 (' + pythonExe + '): ' + err.message + '\\n');
      process.exit(err && err.code === 'ENOENT' ? 127 : 1);
    });
    child.on('exit', (code, signal) => {
      if (code !== null) {
        process.exit(code);
      }
      process.exit(signal === 'SIGINT' ? 130 : 143);
    });
    return;
  }
  process.exit(0);
}
`;
}

export function createFakeCliBin(baseTempDir: string): FakeCliHandle {
  const binDir = path.join(baseTempDir, 'fake-bin');
  const logDir = path.join(baseTempDir, 'fake-cli-logs');
  const configPath = path.join(logDir, 'config.json');
  const originalPath = process.env.PATH ?? '';
  const realPythonExe = process.platform === 'win32' ? 'python.exe' : 'python3';
  const defaultRealPythonPath =
    resolveExecutableFromPath(realPythonExe, originalPath, binDir) ??
    (process.platform !== 'win32' && fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : null);
  let currentConfig: FakeCliConfig = {};
  let pathInstalled = false;
  let restored = false;

  const ensureDirs = () => {
    fs.mkdirSync(binDir, { recursive: true });
    fs.mkdirSync(logDir, { recursive: true });
  };

  const writeConfig = () => {
    ensureDirs();
    fs.writeFileSync(configPath, JSON.stringify(currentConfig, null, 2), 'utf8');
  };

  const writeToolScript = (tool: FakeToolName) => {
    ensureDirs();
    const targetPath = path.join(binDir, tool);
    fs.writeFileSync(
      targetPath,
      buildToolScript(tool, configPath, logDir, defaultRealPythonPath),
      { encoding: 'utf8', mode: 0o755 }
    );
    fs.chmodSync(targetPath, 0o755);
  };

  return {
    binDir,
    logDir,

    install(tools: FakeCliConfig): void {
      currentConfig = { ...tools };
      writeConfig();
      for (const tool of TOOL_NAMES) {
        const scriptPath = path.join(binDir, tool);
        if (currentConfig[tool] !== undefined) {
          writeToolScript(tool);
        } else if (fs.existsSync(scriptPath)) {
          fs.rmSync(scriptPath, { force: true });
        }
      }
      if (!pathInstalled) {
        process.env.PATH = `${binDir}${path.delimiter}${originalPath}`;
        pathInstalled = true;
      }
    },

    updateConfig(tools: FakeCliConfig): void {
      currentConfig = { ...currentConfig, ...tools };
      writeConfig();
      for (const tool of TOOL_NAMES) {
        if (tools[tool] !== undefined) {
          writeToolScript(tool);
        }
      }
    },

    readInvocations(tool: FakeToolName): string[][] {
      const logFile = path.join(logDir, `${tool}.invocations.jsonl`);
      if (!fs.existsSync(logFile)) return [];
      const raw = fs.readFileSync(logFile, 'utf8');
      const rows: string[][] = [];
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        rows.push(JSON.parse(trimmed) as string[]);
      }
      return rows;
    },

    clearInvocations(): void {
      if (!fs.existsSync(logDir)) return;
      for (const entry of fs.readdirSync(logDir)) {
        if (entry.endsWith('.invocations.jsonl')) {
          fs.rmSync(path.join(logDir, entry), { force: true });
        }
      }
    },

    restore(): void {
      if (restored) return;
      restored = true;
      if (pathInstalled) {
        process.env.PATH = originalPath;
        pathInstalled = false;
      }
      fs.rmSync(binDir, { recursive: true, force: true });
      fs.rmSync(logDir, { recursive: true, force: true });
    },
  };
}
