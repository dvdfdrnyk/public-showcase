import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { ProfilerWrap } from './lib/profile/reconcilerAttribution.jsx';

// Self-hosted Lora (the original loaded it from Google Fonts).
import '@fontsource/lora/400.css';
import '@fontsource/lora/600.css';
import '@fontsource/lora/700.css';
import '@fontsource/lora/400-italic.css';

// Stylesheet cascade (general → specific). Tokens first so vars resolve in every file.
import './styles/tokens.css';
import './styles/globals.css';
import './styles/layout.css';
import './styles/cards.css';
import './styles/controls.css';
import './styles/forms.css';
import './styles/tables.css';
import './styles/positions.css';
import './styles/charts.css';
import './styles/sim-status.css';
import './styles/alerts.css';
import './styles/modals.css';
import './styles/analytics.css';
import './styles/print.css';
import './styles/monitor.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ProfilerWrap id="App">
      <App />
    </ProfilerWrap>
  </React.StrictMode>,
);
