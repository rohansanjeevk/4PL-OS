// Supabase Edge Function (Deno) for the client portal's item custody download (issue #427). The code lives in
// server/custody; `pnpm build:worker` bundles it into custody.mjs beside this file (not committed).
// @ts-nocheck: Deno globals, outside the repo's TypeScript projects
import { handleCustody } from './custody.mjs';

Deno.serve((req: Request) => handleCustody(req, Deno.env.toObject()));
