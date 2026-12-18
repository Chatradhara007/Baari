import { lazy, StrictMode, Suspense, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

const Evidence = lazy(() => import("./ui/Evidence").then((m) => ({ default: m.Evidence })));

/** Two pages: the street (default) and #evidence. */
function Root() {
  const hash = useSyncExternalStore(
    (cb) => (addEventListener("hashchange", cb), () => removeEventListener("hashchange", cb)),
    () => location.hash,
  );
  return hash === "#evidence" ? (
    <Suspense fallback={null}>
      <Evidence />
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
