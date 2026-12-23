import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { captureReferrerCode } from './hooks/referrerCode'

// Capture `?ref=…` from the landing URL into localStorage before React mounts.
// First-touch: the earliest code wins and survives navigation and 30 days of
// idle time. The production site attached it to the waitlist submit; in this
// archived copy the waitlist has no backend, so it never leaves the browser.
captureReferrerCode()

// TEMPORARY — suppress R3F internal THREE.Clock deprecation warning.
// @react-three/fiber uses THREE.Clock internally for its render loop delta.
// Three.js r170+ deprecated Clock in favour of Timer; R3F has not updated yet.
// TO REMOVE: delete these 4 lines once @react-three/fiber ships a fix (track:
// https://github.com/pmndrs/react-three-fiber/issues — search "THREE.Clock").
// Last checked: @react-three/fiber@9.6.0 still affected (2026-04-14).
const _warn = console.warn.bind(console);
console.warn = (...args) => {
  if (typeof args[0] === "string" && args[0].includes("THREE.Clock")) return;
  _warn(...args);
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
