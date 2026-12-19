import path from "path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// When SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are set, the standalone app signs people in and keeps the
// team's data in Supabase (src/kernel/providers/supabase.ts). Both values are public by design; row-level
// security is the guard. Never set a service-role key here. The artifact build (Parcel) does not use this.
function isSecret(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  const payload = key.split(".")[1];
  if (!payload) return false;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString()).role === "service_role";
  } catch {
    return false;
  }
}

function backendConfig(): Plugin {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY;
  return {
    name: "backend-config",
    transformIndexHtml() {
      if (!url || !key) return;
      if (isSecret(key)) throw new Error("SUPABASE_PUBLISHABLE_KEY looks like a secret key; use the publishable (anon) key");
      const data = JSON.stringify({ supabaseUrl: url, supabaseKey: key }).replace(/</g, "\\u003c");
      return [{ tag: "script", children: `window.__BACKEND=${data}`, injectTo: "head-prepend" }];
    },
  };
}

export default defineConfig({
  plugins: [react(), backendConfig()],
  // act.html: the page behind alert links (issue #104), pod.html: proof of delivery from the driver's phone (#135),
  // tender.html: a carrier answers a tender (#381); track.html: a consignee follows one shipment (#382); all get the same backend settings as index.html
  build: { rollupOptions: { input: { main: path.resolve(import.meta.dirname, "index.html"), act: path.resolve(import.meta.dirname, "act.html"), pod: path.resolve(import.meta.dirname, "pod.html"), tender: path.resolve(import.meta.dirname, "tender.html"), track: path.resolve(import.meta.dirname, "track.html") } } },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      // three's DRACOLoader names five decoder files; the trimmed copy names the two in use (#339). Same as package.json "alias".
      "three/examples/jsm/loaders/DRACOLoader.js": path.resolve(import.meta.dirname, "./src/ui/freight/DRACOLoader.js"),
    },
  },
});
