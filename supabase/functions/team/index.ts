// Supabase Edge Function (Deno) for inviting people to a team from the app (issue #377). The code lives in
// server/team; `pnpm build:worker` bundles it into team.mjs beside this file (not committed).
// Deploy with `pnpm deploy:worker` (README "Team").
// @ts-nocheck: Deno globals, outside the repo's TypeScript projects
import { handleTeam } from './team.mjs';

Deno.serve((req: Request) => handleTeam(req, Deno.env.toObject()));
