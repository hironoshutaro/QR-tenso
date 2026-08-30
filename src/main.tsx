import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { registerPwa } from './pwa';
import { ThemeProvider } from './ui';
import './base.css';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element was not found.');

createRoot(root).render(
  <StrictMode>
    <ThemeProvider storageKey="qr-relay.theme">
      <div className="qr-transfer-app">
        <App />
      </div>
    </ThemeProvider>
  </StrictMode>,
);

registerPwa();
