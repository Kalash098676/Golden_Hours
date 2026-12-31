import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import 'leaflet/dist/leaflet.css';
import './styles/app.css';
import './styles/demo.css';
import { watchErrors } from './api/reportError.js';
import { watchTheme } from './theme.js';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';

watchErrors();
watchTheme();
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
