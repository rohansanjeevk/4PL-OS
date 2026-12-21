// Supabase Edge Function (Deno) counting errors inside the page for the uptime record (issue #488). The code lives in
// server/errors; `pnpm build:worker` bundles it into errors.mjs beside this file (not committed).
// @ts-nocheck: Deno globals, outside the repo's TypeScript projects
import { handleErrors } from './errors.mjs';

Deno.serve((req: Request) => handleErrors(req, Deno.env.toObject()));
