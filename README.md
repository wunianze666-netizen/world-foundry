# World Foundry · 世界铸造台

A one-line brief becomes a playable micro-world with a version history and executable feedback.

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
`npm run typecheck` checks the shared contract and client. The initial foundation includes
the two original gallery covers, a local D1 binding and an HTTP smoke script.
As the runner and interface land, this document will track the commands for the playable demo.

The gallery artwork depicts a moonlit tide observatory and a firefly post office.
It was generated for this project and is optimized as a two-panel WebP.
