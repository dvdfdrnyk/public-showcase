import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './design-system/app.css'; // 23 STREET app surface — palette, fonts, .standard-* vocabulary (@imports colors_and_type.css)
import { App } from './App';
import { CopyNotice } from './components/CopyNotice';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CopyNotice />
    <App />
  </StrictMode>,
);
