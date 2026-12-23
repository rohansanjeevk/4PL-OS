// Supabase Edge Function (Deno) taking the nightly Python jobs' results (#448). The code lives in server/pyjobs;
// `pnpm build:worker` bundles it into pyjobs.mjs beside this file (not committed).
// @ts-nocheck: Deno globals, outside the repo's TypeScript projects
import { handlePyJobs } from './pyjobs.mjs';

Deno.serve((req: Request) => handlePyJobs(req, Deno.env.toObject()));
