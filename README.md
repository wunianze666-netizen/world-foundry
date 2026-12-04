# World Foundry · 世界铸造台

A one-line brief becomes a playable micro-world with a version history and executable feedback.

[Play the illustrated tide mission](https://world-foundry.xingma-python-lab.workers.dev) · [Open the live workshop](https://world-foundry.xingma-python-lab.workers.dev/?view=forge)

## Play or build

The tide mission starts at the observatory. Lower the tide, inspect the tidal pool, align the telescope, retrieve the compass, and send the beacon signal. Its original atlas and compass art are prepared assets. Player actions control the water, beam, artwork reveal, and success state.

Open the workshop to build a different scene from one sentence. A planning model writes a validated specification. A separate call turns it into a bounded scene recipe and the compiler produces a standalone HTML app. The verifier executes control traces and checks the compiled artifact. One repair can use the actual failing checks. The sandbox reports actual browser startup separately.

The Worker uses signed anonymous access and D1 for prompts, run events, version history, and verified HTML. Visitors can reopen a world, generate another version, restore a passing version, and export its HTML. The hosted planner is Gemma and the construction model is Llama. The built-in mission runs using the shipped assets and game rules.

The opening takes inspiration from the first interactive reveal in [Atoms’ BATHYS gallery entry](https://explore.atoms.dev/gallery). The build flow adapts the structured handoffs and executable feedback described in [MetaGPT](https://arxiv.org/abs/2308.00352).

## Implementation handoff

The UI uses the types in `src/contract.ts`. The engine exports `exhibits: Exhibit[]` from
`src/engine/exhibits.ts`. The browser runs each artifact as an opaque-origin iframe
with `sandbox="allow-scripts"`. The server generates and verifies bounded world rules
before compiling self-contained HTML. The HTML includes its own keyboard-accessible main
control and CSP, and embeds no external resources.

- `GET /api/health` returns `{ ok: boolean, generation: boolean }`.
- `POST /api/projects` accepts `{ prompt: string }` and returns `{ project: Project }`.
- `GET /api/projects/:id` returns the owner's `{ project: Project }`.
- `POST /api/projects/:id/step` completes the next stage and returns `{ project: Project }`.
- `POST /api/projects/:id/restore` accepts `{ versionId: string }` and returns `{ project: Project }`.

The UI may persist the current project ID for reload. All private reads and writes rely on
the server's anonymous cookie. Version checks and timeline entries reflect executed steps.
A failed version remains available as evidence and is never activated. API errors return
`{ error: string }`.

## Start here

Install the locked dependencies with `npm ci` on Node.js 22 or newer.
`npm run typecheck` checks the project, and `npm test` exercises the world compiler
and verification logic. Two self-contained exhibits demonstrate continuous tide
simulation and a three-delivery firefly cycle. Their checks run against actual
interaction traces.

The gallery artwork depicts a moonlit tide observatory and a firefly post office.
It was generated for this project and is optimized as a two-panel WebP.

## Cloudflare release setup

The production environment uses a dedicated D1 database, an AI binding and a
server-side SESSION_SECRET. GitHub contains configuration and migrations, while
the session secret is stored in Wrangler. For a new environment, create the database,
update its ID in the production binding, apply migrations, and set the secret:

```powershell
npx wrangler d1 migrations apply world-foundry --remote --env production
npx wrangler secret put SESSION_SECRET --env production
```

After deployment, set FOUNDRY_URL to the release URL and run `npm run smoke`.
Use `npm run smoke -- --live --revisions` to exercise generation and verify that
restoring a prior approved version survives a fresh request. That check uses the
configured provider's inference quota.

## Run the workshop locally

```powershell
npm ci
npm run build
npx wrangler d1 migrations apply world-foundry --local
npm run dev:worker
```

Open http://127.0.0.1:8787. Both exhibits run with the offline configuration.
The same Worker serves the built interface and its API. Hosted generation uses the
production AI binding and enforces project, session, network, and daily limits.
