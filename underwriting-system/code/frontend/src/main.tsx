import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Disable browser scroll-restoration so React Router pushState navigations are not
// overridden by the browser restoring a prior scroll position; ScrollToTop owns scroll
// behavior on every nav (mirrors the standard-card analog).
if (typeof history !== "undefined" && "scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}

createRoot(document.getElementById("root")!).render(<App />);
