---
section: session-log
---
- **2026-12-22 · agent team** – #495 first slice: self-serve shipper sign-up (standalone) and Free/Starter/Growth plans as events with limits (`kernel/plans.ts`, Sim & data → Plan). Migration `20261222120000_shipper_signup_plans.sql` held for the database session; the owner turns sign-up on. Left: 30-day purge of empty teams, worker-inbox invoices against the import limit.
