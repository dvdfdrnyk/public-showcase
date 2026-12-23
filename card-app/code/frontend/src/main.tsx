import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Disable browser scroll-restoration so React Router's pushState navigations
// can't be overridden by the browser restoring a previous scroll position
// after the route's commit. ScrollToTop owns scroll behavior on every nav.
if (typeof history !== "undefined" && "scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}

createRoot(document.getElementById("root")!).render(<App />);
