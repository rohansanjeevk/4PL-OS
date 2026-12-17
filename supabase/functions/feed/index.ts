// Supabase Edge Function (Deno) for the analytics feed (issue #37). The code lives in server/feed and the
// kernel; `pnpm build:worker` bundles it into feed.mjs beside this file (not committed).
// Deploy with `pnpm build:worker && pnpm dlx supabase@3.6.0 functions deploy feed --use-api` (README "Analytics feed").
// @ts-nocheck: Deno globals, outside the repo's TypeScript projects
import { handleFeed } from './feed.mjs';

Deno.serve((req: Request) => handleFeed(req, Deno.env.toObject()));
