import { lazy, StrictMode, Suspense, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

const Dashboard = lazy(() => import("./ui/Dashboard").then((m) => ({ default: m.Dashboard })));

/** Two pages: the street (default) and the dashboard (#dashboard; #evidence is the old name). */
function Root() {
  const hash = useSyncExternalStore(
    (cb) => (addEventListener("hashchange", cb), () => removeEventListener("hashchange", cb)),
    () => location.hash,
  );
  return hash.startsWith("#dashboard") || hash === "#evidence" ? (
    <Suspense fallback={null}>
      <Dashboard />
    </Suspense>
  ) : (
    <App />
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
