import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './styles/app.css';
import LivePage from './pages/LivePage.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <LivePage />
  </StrictMode>,
);
