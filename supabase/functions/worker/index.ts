// Supabase Edge Function (Deno) for the scheduled worker (issue #11). The code lives in server/worker and the
// kernel; `pnpm build:worker` bundles it into worker.mjs beside this file (not committed), and
// `pnpm deploy:worker` builds and deploys. See README "Scheduled worker".
// @ts-nocheck: Deno globals, outside the repo's TypeScript projects
import { handleWorker } from './worker.mjs';

Deno.serve((req: Request) => handleWorker(req, Deno.env.toObject()));
