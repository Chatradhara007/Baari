import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Street } from "./street/Street";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Street />
  </StrictMode>,
);
