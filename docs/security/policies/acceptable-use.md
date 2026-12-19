**DRAFT – not adopted.** Owner to review, adopt and date. Part A is for our own people (today the founder, later
staff and contractors). Part B is for customers' users and should be referenced from the customer terms.

# Acceptable use policy

## Part A – our people

### Devices

- Full-disk encryption on (FileVault on macOS), screen lock after 5 minutes, automatic operating system and browser
  updates.
- A password manager for every account; unique passwords; MFA on every work account.
- Wipe a device before it is sold, given away or repaired by someone else.
- Report a lost or stolen device at once; revoke its sessions and rotate any secrets it held.

### Accounts and secrets

- Use your own account; never share logins.
- Never paste a secret (API keys, the service-role key, database password, webhook addresses) into chat tools, AI
  assistants, issues, pull requests, CI logs or screenshots. The repository is public.
- Production secrets are set only in the Cloudflare, Supabase and GitHub dashboards.

### Customer data

- Use customer data only to provide and support the service.
- Do not copy production data to a laptop, a spreadsheet or a test environment. Tests use simulated or synthetic data
  (`src/kernel/sim.ts`, `docs/SYNTH_TEST.md`).
- Do not send customer data to AI tools other than through the product's own AI proxy. The OpenRouter test workflow
  takes synthetic data only, because its output is public (`.github/workflows/openrouter-test.yml`).
- Do not put real customer data in the published Claude artifact; it is a showcase on practice data.

### AI builder sessions

AI coding sessions follow `CLAUDE.md` and `policies/secure-development.md`, hold no production secrets, and work only
in the repository.

## Part B – customers' users

Users of 4PL OS must not:

1. share their sign-in or sign-in links, or forward approve or reject links meant for them;
2. try to read another team's or another client's data, or test the service's security without written permission
   (see the disclosure policy in `vulnerability-management.md`);
3. upload documents holding data the service does not need, especially government identity numbers, payment card
   numbers, health information or children's data;
4. upload malware or files they have no right to share;
5. use the service to send unsolicited messages;
6. overload the service (bulk scraping, automated calls beyond the published feeds and keys);
7. give a team-scoped feed key to anyone who could not be a viewer of the team.

Customer admins are responsible for inviting only people who need access, removing them when they leave, and
choosing the right role.

We may suspend an account that breaks these rules, and will tell the customer admin why.
