// Supabase Edge Function (Deno) for approving or rejecting an ops plan from an alert link (issue #104). The code
// lives in server/notify; `pnpm build:worker` bundles it into act.mjs beside this file (not committed).
// @ts-nocheck: Deno globals, outside the repo's TypeScript projects
import { handleAct } from './act.mjs';

Deno.serve((req: Request) => handleAct(req, Deno.env.toObject()));
