import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const configDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(configDir, '..');

export default defineConfig({
  root: rootDir,
  resolve: {
    alias: {
      '@nexus/contracts': path.resolve(rootDir, 'packages/contracts/src/index.ts'),
      '@nexus/database': path.resolve(rootDir, 'packages/database/src/index.ts'),
      '@nexus/ai-gateway': path.resolve(rootDir, 'packages/ai-gateway/src/index.ts'),
      '@nexus/security-engines': path.resolve(rootDir, 'packages/security-engines/src/index.ts'),
      '@nexus/host-engines': path.resolve(rootDir, 'packages/host-engines/src/index.ts'),
      '@nexus/re-core': path.resolve(rootDir, 'packages/re-core/src/index.ts'),
      '@nexus/invest-core': path.resolve(rootDir, 'packages/invest-core/src/index.ts'),
      '@nexus/media-capture': path.resolve(rootDir, 'packages/media-capture/src/index.ts'),
      '@nexus/cloud-sync': path.resolve(rootDir, 'packages/cloud-sync/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['e2e/helpers/electronMock.ts'],
    include: ['e2e/tests/**/*.e2e.test.ts'],
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
