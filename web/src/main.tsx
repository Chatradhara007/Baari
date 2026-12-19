import { lazy, StrictMode, Suspense, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

const Lab = lazy(() => import("./ui/Lab").then((m) => ({ default: m.Lab })));
const Dashboard = lazy(() => import("./ui/Dashboard").then((m) => ({ default: m.Dashboard })));

/** Three pages: the street (default), the dashboard (#dashboard; #evidence is the old name) and the model street lab (#lab). */
function Root() {
  const hash = useSyncExternalStore(
    (cb) => (addEventListener("hashchange", cb), () => removeEventListener("hashchange", cb)),
    () => location.hash,
  );
  if (hash.startsWith("#lab")) {
    return (
      <Suspense fallback={null}>
        <Lab />
      </Suspense>
    );
  }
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
