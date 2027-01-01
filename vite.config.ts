import path from "path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { headersFile } from "./scripts/security-headers.mjs";

// When SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are set, the standalone app signs people in and keeps the
// team's data in Supabase (src/kernel/providers/supabase.ts). Both values are public by design; row-level
// security is the guard. Never set a service-role key here. MAP_TILES_URL (#706) is the public address of the
// owner's Cloudflare R2 tile bucket (docs/MAP-TILES.md); it is public by design too, and the app refuses an
// address carrying credentials or a query. The artifact build (Parcel) does not use this file, so the artifact
// never carries either setting.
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

// The settings go in their own file, /backend-config.js, loaded by a plain <script src> before the app, so the
// pages carry no inline script and the Content-Security-Policy can refuse inline scripts outright (#487).
function backendConfig(): Plugin {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY;
  const tiles = process.env.MAP_TILES_URL;
  const on = !!((url && key) || tiles);
  const script = () => {
    if (key && isSecret(key)) throw new Error("SUPABASE_PUBLISHABLE_KEY looks like a secret key; use the publishable (anon) key");
    const data = JSON.stringify({ ...(url && key ? { supabaseUrl: url, supabaseKey: key } : {}), ...(tiles ? { mapTilesUrl: tiles } : {}) }).replace(/</g, "\\u003c");
    return `window.__BACKEND=${data};\n`;
  };
  return {
    name: "backend-config",
    configureServer(server) {
      if (!on) return;
      server.middlewares.use("/backend-config.js", (_req, res) => {
        res.setHeader("content-type", "text/javascript; charset=utf-8");
        res.end(script());
      });
    },
    transformIndexHtml(_html, ctx) {
      // the public invoice check (#1621) and delivery check (#2160) talk to no backend, so they are not told where one is
      if (!on || /\/(check|late)\.html$/.test(ctx.path)) return;
      return [{ tag: "script", attrs: { src: "/backend-config.js" }, injectTo: "head-prepend" }];
    },
    generateBundle() {
      if (on) this.emitFile({ type: "asset", fileName: "backend-config.js", source: script() });
    },
  };
}

// What a link to the standalone site shows when it is posted elsewhere (#1625). Here and not in index.html: the artifact is
// built from that file too, and may not name an outside host.
const SITE = "https://4pl-os.pages.dev";
const TITLE = "4PL OS: check freight bills and see late shipments coming";
const ABOUT = "Follow every shipment from order to invoice, check carriers' bills against what was agreed, and see which ones look likely to be late. Try it with made-up shipments, without an account.";
function shareTags(): Plugin {
  const meta = (attrs: Record<string, string>) => ({ tag: "meta", attrs, injectTo: "head" as const });
  return {
    name: "share-tags",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (!ctx.path.endsWith("/index.html")) return; // the pages for drivers, carriers and suppliers keep their own
        return {
          html: html.replace(/<title>[^<]*<\/title>/, `<title>${TITLE}</title>`),
          tags: [
            meta({ name: "description", content: ABOUT }),
            meta({ property: "og:type", content: "website" }),
            meta({ property: "og:site_name", content: "4PL OS" }),
            meta({ property: "og:title", content: TITLE }),
            meta({ property: "og:description", content: ABOUT }),
            meta({ property: "og:url", content: `${SITE}/` }),
            meta({ property: "og:image", content: `${SITE}/check-share.png` }),
            meta({ name: "twitter:card", content: "summary_large_image" }),
          ],
        };
      },
    },
  };
}

// dist/_headers: the security headers Cloudflare Pages sends with every page (scripts/security-headers.mjs)
function securityHeaders(): Plugin {
  return {
    name: "security-headers",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "_headers", source: headersFile(process.env.SUPABASE_URL, process.env.MAP_TILES_URL) });
    },
  };
}

export default defineConfig({
  plugins: [react(), backendConfig(), shareTags(), securityHeaders()],
  // act.html: the page behind alert links (issue #104), pod.html: proof of delivery from the driver's phone (#135),
  // tender.html: a carrier answers a tender (#381); rates.html: a transporter quotes a weekly rate request (#406); supplier.html: a supplier updates its purchase order lines (#497); supplier-plan.html: a supplier confirms or proposes the quantities a supply plan asks of it (#760); track.html: a consignee follows one shipment (#382); all get the same backend settings as index.html. check.html: anyone checks a freight invoice in their own browser (#1621); it gets no backend settings. late.html: the same for which shipments came late (#2160)
  build: { rollupOptions: { input: { main: path.resolve(import.meta.dirname, "index.html"), act: path.resolve(import.meta.dirname, "act.html"), pod: path.resolve(import.meta.dirname, "pod.html"), tender: path.resolve(import.meta.dirname, "tender.html"), rates: path.resolve(import.meta.dirname, "rates.html"), supplier: path.resolve(import.meta.dirname, "supplier.html"), supplierPlan: path.resolve(import.meta.dirname, "supplier-plan.html"), track: path.resolve(import.meta.dirname, "track.html"), consent: path.resolve(import.meta.dirname, "oauth-consent.html"), check: path.resolve(import.meta.dirname, "check.html"), late: path.resolve(import.meta.dirname, "late.html") } } },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      // three's DRACOLoader names five decoder files; the trimmed copy names the two in use (#339). Same as package.json "alias".
      "three/examples/jsm/loaders/DRACOLoader.js": path.resolve(import.meta.dirname, "./src/ui/freight/DRACOLoader.js"),
    },
  },
});
