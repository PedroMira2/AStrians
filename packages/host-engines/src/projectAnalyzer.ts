import fs from 'node:fs';
import path from 'node:path';
import type { ProjectAnalysis } from '@nexus/contracts';

export function analyzeProjectFolder(projectPath: string): ProjectAnalysis {
  const resolved = path.resolve(projectPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Diretório não encontrado: ${resolved}`);
  }

  const folderName = path.basename(resolved);
  const pkgPath = path.join(resolved, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    return {
      name: folderName,
      projectPath: resolved,
      type: 'static',
      typeName: 'HTML / Estático',
      buildRequired: false,
      buildCommand: null,
      hasBackend: false,
      backendEntry: null,
      packageScripts: {},
    };
  }

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
    name?: string;
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };

  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const scripts = pkg.scripts ?? {};
  const hasVite = Boolean(deps.vite || deps['@vitejs/plugin-react']);
  const backendCandidates = ['server.js', 'server.mjs', 'app.js', 'api/index.js'].find((entry) =>
    fs.existsSync(path.join(resolved, entry))
  );

  if (hasVite && backendCandidates) {
    return {
      name: pkg.name || folderName,
      projectPath: resolved,
      type: 'fullstack',
      typeName: 'Full-Stack (Vite + Node)',
      buildRequired: true,
      buildCommand: scripts.build ? 'npm run build' : null,
      hasBackend: true,
      backendEntry: backendCandidates,
      packageScripts: scripts,
    };
  }

  if (hasVite || Boolean(scripts.build)) {
    return {
      name: pkg.name || folderName,
      projectPath: resolved,
      type: 'vite-react',
      typeName: hasVite ? 'React / Vite SPA' : 'Web App c/ Build',
      buildRequired: Boolean(scripts.build),
      buildCommand: scripts.build ? 'npm run build' : null,
      hasBackend: false,
      backendEntry: null,
      packageScripts: scripts,
    };
  }

  if (backendCandidates || deps.express || deps.fastify) {
    return {
      name: pkg.name || folderName,
      projectPath: resolved,
      type: 'node-api',
      typeName: 'Node.js API / Backend',
      buildRequired: false,
      buildCommand: null,
      hasBackend: true,
      backendEntry: backendCandidates ?? 'index.js',
      packageScripts: scripts,
    };
  }

  return {
    name: pkg.name || folderName,
    projectPath: resolved,
    type: 'static',
    typeName: 'Projeto Web Estático',
    buildRequired: false,
    buildCommand: null,
    hasBackend: false,
    backendEntry: null,
    packageScripts: scripts,
  };
}
