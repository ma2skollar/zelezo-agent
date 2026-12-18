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

- Prefer Server Components. Add `"use client"` only for the room, which owns the socket and the forms.
- The room state lives in the Node process (`server/room.ts`), not in React state. Locally that process is `server/index.ts`. On Vercel the Fluid route `app/api/realtime/route.ts` holds the same room for the sockets on that instance, and `app/api/[...path]/route.ts` plus `app/mcp/route.ts` serve transcripts, credentials, tokens, the proxy, ingest, and MCP on that same room. The socket is bound to the signed-in person. Clients send `create_task`, `assign`, `answer`, `set_credential`, `start_agent`, `bind_session`, `connect_cursor`, `disconnect_cursor`, `claim_agent`, and `instruct` to `/api/realtime`. When `MONGODB_URI` is set, `server/mongo-store.ts` persists three document collections: `users` (UUID `_id`), `tasks` (UUID `_id`, `assigneeIds` of user UUIDs, LLM logs embedded per assigned user), and `projects` (the event log). The same shape lives in `server/documents.ts`. Without `MONGODB_URI`, the room stays in memory and starts empty. Upstash or KV REST env vars, when present, publish the board across instances. `npm run seed:lindenhof` writes the Lindenhof sample into an empty MongoDB project.
- There are no demo catalog agents. The Agents tab shows only `bc-…` agents from the Cursor Cloud Agents API.
- Live Cursor agents: the only API key field is on `/account`. It posts to `/api/account/cursor`, which checks the key with Cursor before sealing it on that user's document. The plaintext stays in the server process. The room loads that user's key from the document when they sign in, when they save or remove it, and when their room connection opens, then keeps it for the session and refreshes the agent list from it. Each sync reloads saved keys from the user documents, opens them, and records whether Cursor accepts them. The Agents tab shows the `bc-…` agents from a healthy key, with `ownerId` = that developer. Claimed agent ids are stored on the user. The Budget tab sums `GET /v1/agents/{id}/usage` for current and archived agents on that same key, and reads the dollar spend and per-user limit from `POST /teams/spend` when the key can. Optional shared `CLOUD_AGENTS_API_KEY` for unclaimed/team agents. Never put keys in snapshots, cookies, or the browser. Do not use env name `CURSOR_API_KEY` (reserved).
- In-app model runs use `SdkBridge` in `server/bridges/sdk.ts` (`ask_team`, `post_update`). Other providers come from `server/bridges/providers.ts`. xAI calls stay in `server/bridges/grok.ts`. Do not route model calls through the Vercel AI Gateway. Live board agents stay external Cursor runs.
- Roles: the platform admin signs in with a password at `/admin/login` and maps GitHub usernames to roles. Project managers can create tasks and assign anyone. Developers see only their own tasks and assign only themselves and their own live Cursor agent. An admin or the asked person can answer agent questions. The only API key field is the Cursor key on `/account`. There is no Grok OAuth login.
- Event types live in `lib/domain/types.ts`. Fold them in `lib/domain/reduce.ts`. Describe them in `lib/domain/describe.ts`.
- Style with Tailwind CSS. Share small controls through `components/ui`.
- Do not commit secrets. `.env.local` stays untracked. Document new variables in `.env.example`.
