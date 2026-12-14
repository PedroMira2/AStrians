import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/space-grotesk/wght.css';
import '@fontsource-variable/inter/wght.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import spaceGroteskLatinFont from '@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2?url';
import interLatinFont from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url';
import jetBrainsMonoLatinFont from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url';
import { App } from './App.js';
import { AppErrorBoundary } from './components/AppErrorBoundary.js';
import { ToastProvider } from './components/ui/ToastProvider.js';
import { applyThemeClass, isDarkTheme, readStoredTheme } from './theme/themeBoot.js';
import './index.css';

const InstallerView = lazy(() =>
  import('./views/InstallerView.js').then((m) => ({ default: m.InstallerView }))
);

function preloadFont(href: string): void {
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'font';
  link.type = 'font/woff2';
  link.crossOrigin = 'anonymous';
  link.href = href;
  document.head.appendChild(link);
}

if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
  // Local file:// loads fonts synchronously from disk; preloading there only
  // produces a credentials-mode mismatch warning and a duplicate fetch.
  preloadFont(spaceGroteskLatinFont);
  preloadFont(interLatinFont);
  preloadFont(jetBrainsMonoLatinFont);
}

applyThemeClass(isDarkTheme(readStoredTheme(), window.matchMedia('(prefers-color-scheme: dark)').matches));

const urlMode = new URLSearchParams(window.location.search).get('mode');
const isInstallerMode = urlMode === 'installer' || urlMode === 'uninstall';

async function bootstrap(): Promise<void> {
  if (import.meta.env.DEV && typeof window !== 'undefined' && !('nexus' in window)) {
    const { installBrowserPreviewBridge } = await import('./dev/browserPreviewBridge.js');
    installBrowserPreviewBridge();
  }

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <AppErrorBoundary>
        <ToastProvider>
          {isInstallerMode ? (
            <Suspense fallback={null}>
              <InstallerView mode={urlMode} />
            </Suspense>
          ) : (
            <App />
          )}
        </ToastProvider>
      </AppErrorBoundary>
    </React.StrictMode>
  );
}

void bootstrap();
