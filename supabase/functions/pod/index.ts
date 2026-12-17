// Supabase Edge Function (Deno) for proof of delivery from the driver's phone (issue #135). The code lives in
// server/pod; `pnpm build:worker` bundles it into pod.mjs beside this file (not committed).
// @ts-nocheck: Deno globals, outside the repo's TypeScript projects
import { handlePod } from './pod.mjs';

Deno.serve((req: Request) => handlePod(req, Deno.env.toObject()));
