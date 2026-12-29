import './app.css';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyTheme, storedTheme } from './lib/theme';
import { ensureCatalog, getLocale } from './lib/i18n';

// The catalog of the current language is loaded before the first component mounts: the entry no longer imports every
// locale file, so the page would otherwise paint catalog keys for the first frames.
if (!storedTheme()) applyTheme(false);
await ensureCatalog(getLocale());


const target = document.getElementById('app');
if (!target) {
  throw new Error('Root element #app was not found');
}

const root = createRoot(target);
root.render(createElement(App));
export default root;
