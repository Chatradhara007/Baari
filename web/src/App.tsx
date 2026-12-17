import { useEffect } from "react";
import { DebugHud } from "./data/DebugHud";
import { startClock, useTelemetry } from "./data/store";
import { Street } from "./street/Street";

export function App() {
  useEffect(() => {
    void useTelemetry.getState().load();
    return startClock();
  }, []);
  return (
    <>
      <Street world="baari" />
      <DebugHud />
    </>
  );
}
