import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App.js';
import './index.css';

const InstallerView = lazy(() =>
  import('./views/InstallerView.js').then((m) => ({ default: m.InstallerView }))
);

const urlMode = new URLSearchParams(window.location.search).get('mode');
const isInstallerMode = urlMode === 'installer' || urlMode === 'uninstall';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isInstallerMode ? (
      <Suspense fallback={null}>
        <InstallerView mode={urlMode} />
      </Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>
);
