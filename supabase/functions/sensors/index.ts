// Supabase Edge Function (Deno) for cargo sensor readings (issue #186). The code lives in server/sensors and the
// kernel; `pnpm build:worker` bundles it into sensors.mjs beside this file (not committed).
// @ts-nocheck: Deno globals, outside the repo's TypeScript projects
import { handleSensors } from './sensors.mjs';

Deno.serve((req: Request) => handleSensors(req, Deno.env.toObject()));
