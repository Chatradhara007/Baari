import { lazy, StrictMode, Suspense, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

const About = lazy(() => import("./ui/About").then((m) => ({ default: m.About })));
const Household = lazy(() => import("./ui/Household").then((m) => ({ default: m.Household })));
const Lab = lazy(() => import("./ui/Lab").then((m) => ({ default: m.Lab })));
const Dashboard = lazy(() => import("./ui/Dashboard").then((m) => ({ default: m.Dashboard })));

/** Pages (one header, SiteNav): the street and story (default, #story), the lab (#lab), the evidence (#dashboard; #evidence is the old name), the household phone screen (#homes) and #about. Was: three pages: the street (default), the dashboard (#dashboard; #evidence is the old name) and the model street lab (#lab). */
function Root() {
  const hash = useSyncExternalStore(
    (cb) => (addEventListener("hashchange", cb), () => removeEventListener("hashchange", cb)),
    () => location.hash,
  );
  if (hash.startsWith("#about")) {
    return (
      <Suspense fallback={null}>
        <About />
      </Suspense>
    );
  }
  if (hash.startsWith("#homes")) {
    return (
      <Suspense fallback={null}>
        <Household />
      </Suspense>
    );
  }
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
