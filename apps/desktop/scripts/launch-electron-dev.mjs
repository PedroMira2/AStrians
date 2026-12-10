import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspaceRoot = path.resolve(appDir, '../..');
const electronPath = path.join(
  workspaceRoot,
  'node_modules',
  'electron',
  'dist',
  process.platform === 'win32' ? 'electron.exe' : 'electron'
);

function decodeMountField(value) {
  return value.replace(/\\([0-7]{3})/g, (_match, octal) => String.fromCharCode(Number.parseInt(octal, 8)));
}

function hasSuidMount(targetPath) {
  const resolvedTarget = fs.realpathSync(targetPath);
  const mountInfo = fs.readFileSync('/proc/self/mountinfo', 'utf8');
  let bestMatch = null;

  for (const line of mountInfo.split('\n')) {
    const fields = line.split(' ');
    const mountPoint = decodeMountField(fields[4] ?? '');
    const relativePath = path.relative(mountPoint, resolvedTarget);
    if (relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) continue;
    if (!bestMatch || mountPoint.length > bestMatch.mountPoint.length) {
      bestMatch = { mountPoint, options: (fields[5] ?? '').split(',') };
    }
  }

  if (!bestMatch) throw new Error(`Não foi possível determinar a montagem de ${resolvedTarget}.`);
  return !bestMatch.options.includes('nosuid');
}

function hasUsableSuidHelper() {
  const helperPath = path.join(path.dirname(electronPath), 'chrome-sandbox');
  if (!fs.existsSync(helperPath)) return false;
  const stat = fs.statSync(helperPath);
  return stat.uid === 0 && (stat.mode & 0o7777) === 0o4755 && hasSuidMount(helperPath);
}

function findOnPath(executable) {
  return (process.env.PATH ?? '')
    .split(path.delimiter)
    .map((directory) => path.join(directory, executable))
    .find((candidate) => fs.existsSync(candidate));
}

const flatpakSandbox = process.platform === 'linux' && Boolean(process.env.FLATPAK_ID);
if (flatpakSandbox && !findOnPath('flatpak-spawn')) {
  throw new Error('VS Code está em Flatpak, mas flatpak-spawn não está disponível para iniciar o Electron no host.');
}

const launchArgs = [appDir];
if (process.platform === 'linux' && !hasUsableSuidHelper()) {
  launchArgs.push('--disable-setuid-sandbox');
}

const command = flatpakSandbox ? findOnPath('flatpak-spawn') : electronPath;
const args = flatpakSandbox
  ? ['--host', '--env=VITE_DEV_SERVER_URL=http://localhost:5173', electronPath, ...launchArgs]
  : launchArgs;
const electron = spawn(command, args, { cwd: appDir, stdio: 'inherit' });
let requestedSignal = null;

const forwardSignal = (signal) => {
  requestedSignal = signal;
  electron.kill(signal);
};
process.once('SIGINT', forwardSignal);
process.once('SIGTERM', forwardSignal);

try {
  const exitCode = await new Promise((resolve, reject) => {
    electron.once('error', reject);
    electron.once('exit', (code) => resolve(code ?? 1));
  });
  process.exitCode = requestedSignal === 'SIGINT' ? 130 : requestedSignal === 'SIGTERM' ? 143 : exitCode;
} finally {
  process.removeListener('SIGINT', forwardSignal);
  process.removeListener('SIGTERM', forwardSignal);
}
