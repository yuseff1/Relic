import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';

// Align Liquid Glass physics springs and swaps with Relic's crisp interaction tempo
void import('./components/liquid-glass/engine').then((m) => m.setGlassTempo('quick'));

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found.');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
