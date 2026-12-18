<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# zelezo conventions

This is the shared project room for a team and its coding agents. Read `node_modules/next/dist/docs/` before changing framework code.

- Prefer Server Components. Add `"use client"` only for the room, which owns the socket, the seat, and the forms.
- The room state lives in the Node process (`server/room.ts`), not in React state. Locally that process is `server/index.ts`. On Vercel the Fluid route `app/api/realtime/route.ts` holds the same room for the sockets on that instance, and `app/api/[...path]/route.ts` plus `app/mcp/route.ts` serve transcripts, credentials, tokens, the proxy, ingest, and MCP on that same room. Clients send `join`, `create_task`, `assign`, `answer`, `set_credential`, `start_agent`, `bind_session`, `connect_cursor`, `disconnect_cursor`, and `claim_agent` to `/api/realtime`. When `MONGODB_URI` is set, `server/mongo-store.ts` persists events, sessions, turns, and encrypted provider keys. Without it, the room stays in memory. Upstash or KV REST env vars, when present, publish the board across instances.
- There are no demo catalog agents. The Agents tab shows only `bc-…` agents from the Cursor Cloud Agents API.
- There is no seeded activity log. `events` starts empty; Activity only shows live room actions.
- Budget `tokenSpend` starts at zero and only increases when model turns are logged.
- Live Cursor agents: each developer connects their own API key via `connect_cursor` (stored only in server memory). `syncCursor` polls every key and merges `bc-…` agents with `ownerId` = that developer. Optional shared `CLOUD_AGENTS_API_KEY` for unclaimed/team agents. Never put keys in snapshots. Do not use env name `CURSOR_API_KEY` (reserved).
- In-app model runs use `SdkBridge` in `server/bridges/sdk.ts` (`ask_team`, `post_update`). Other providers come from `server/bridges/providers.ts`. xAI calls stay in `server/bridges/grok.ts`. Do not route model calls through the Vercel AI Gateway. Live board agents stay external Cursor runs.
- Roles: PM can create tasks and assign anyone; developers assign only themselves and their own live Cursor agent; PM or the asked person can answer agent questions.
- Assigning a live `bc-…` agent POSTs a follow-up run to Grok Build with the task prompt. Assigning `__new__` (board: “New Grok Build agent”) POSTs `/v1/agents`. Optional `CLOUD_AGENT_REPOSITORY` / `CLOUD_AGENT_STARTING_REF` set the create repos. Budget `tokenSpend` merges proxy/in-app deltas with Cursor `GET /v1/agents/{id}/usage` totals on each sync. PM can create/link/triage emails.
- Event types live in `lib/domain/types.ts`. Fold them in `lib/domain/reduce.ts`. Describe them in `lib/domain/describe.ts`.
- Email wire messages: `create_from_email`, `link_email`, `triage_email`.
- Style with Tailwind CSS. Share small controls through `components/ui`.
- Do not commit secrets. `.env.local` stays untracked. Document new variables in `.env.example`.
