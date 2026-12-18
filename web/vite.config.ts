import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Pre-bundle every runtime dep in one pass. Otherwise a dep found late (e.g. zustand) is
  // optimised alone, gets its own React copy, and hooks fail with "Invalid hook call".
  optimizeDeps: {
    include: ["react", "react-dom/client", "react/jsx-dev-runtime", "three", "@react-three/fiber", "zustand", "recharts", "mqtt", "@aws-sdk/credential-providers", "@smithy/signature-v4", "@aws-crypto/sha256-js"],
  },
  resolve: { dedupe: ["react", "react-dom", "three"] },
});
