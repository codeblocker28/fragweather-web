import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { wireSwAutoUpdate } from './lib/swUpdate';

// Reload open tabs onto new bundles as soon as a new service worker
// activates; also nudge registration.update() on focus/visibility.
wireSwAutoUpdate();

// Dark only luxury mode is permanent (obsidian + perfume mist backdrop).
document.documentElement.dataset.theme = 'dark';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
