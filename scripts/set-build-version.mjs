import fs from 'node:fs';

const refType = process.env.GITHUB_REF_TYPE;
const refName = process.env.GITHUB_REF_NAME ?? '';
const runNumber = process.env.GITHUB_RUN_NUMBER ?? '';
const version = refType === 'tag' ? refName.replace(/^v/i, '') : `1.0.0-omega.${runNumber}`;

if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(version)) {
  throw new Error(`Versão de build inválida: ${version}`);
}

const rootPackage = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const desktopPackage = JSON.parse(fs.readFileSync('apps/desktop/package.json', 'utf8'));
const lockfile = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));

rootPackage.version = version;
desktopPackage.version = version;
lockfile.version = version;
lockfile.packages[''].version = version;
lockfile.packages['apps/desktop'].version = version;

fs.writeFileSync('package.json', `${JSON.stringify(rootPackage, null, 2)}\n`);
fs.writeFileSync('apps/desktop/package.json', `${JSON.stringify(desktopPackage, null, 2)}\n`);
fs.writeFileSync('package-lock.json', `${JSON.stringify(lockfile, null, 2)}\n`);
console.log(`Build version set to ${version}`);
