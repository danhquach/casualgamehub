import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { report, reportUncaught } from './report';
import { unlockSound } from './sound';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

reportUncaught();
unlockSound();

createRoot(root, {
  // Caught by a part of the page that then shows a message instead.
  onCaughtError(error) {
    console.error(error);
    report(error);
  },
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
