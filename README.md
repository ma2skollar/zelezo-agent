# zelezo

zelezo is a project room for a team and its **Grok Build** coding agents. The client request, the tasks, and live agent status from Cursor sit in one place. People steer from the browser: add a task, assign a person and a live Cursor agent, or answer a question. Nobody has to read a terminal.

The running app starts from an empty project. Agents appear after a person saves a Cursor API key on **Account** and the room pulls `bc-…` agents from that key. The Hausverwaltung Lindenhof sample is not loaded on boot. `npm run seed:lindenhof` writes it into an empty MongoDB project (`--force` replaces an existing board).

## Run

Node.js 22 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. `npm run dev` starts Next.js and the room on port 3000. Sign in with GitHub at `/login`, or as the platform admin at `/admin/login` (default username `admin` and password `admin`). The admin maps GitHub usernames to roles before those people can sign in.

The browser connects to `/api/realtime`. That is the same path on localhost and on Vercel. Vercel does not run `server/index.ts`. The Fluid function in `app/api/realtime/route.ts` upgrades the socket, and `app/api/[...path]/route.ts` with `app/mcp/route.ts` serves the room HTTP API on that same instance: transcripts, credentials, tokens, the OpenAI-compatible proxy, ingest, and MCP. A second visitor usually joins the instance that already has the room open. To keep one board when Vercel spreads sockets across instances, add the Upstash Redis or Vercel KV REST variables from `.env.example`. The page still connects when those variables are absent.

```bash
npm test   # domain, room, and two-socket checks
npm run lint
npm run build
npm start  # production, after the build
```

The room keeps its state in memory until `MONGODB_URI` is set. With MongoDB (the Vercel integration injects that variable), the board survives a restart. The database is three document collections, not a table per relation:

- `users` — one document per person. `_id` is that person's UUID. The document holds the GitHub login, model keys, Cursor key, claimed Cursor agents, access tokens, and sign-in sessions.
- `tasks` — one document per task. `_id` is that task's UUID. `assigneeIds` is the list of user UUIDs assigned to the task. Each assigned user has a `participants` entry, and that entry holds the LLM logs for that task and that user.
- `projects` — the board itself, including the event log and any shared model keys.

A set URI that cannot connect fails startup instead of dropping back to memory. If an older database still has the previous collections (`people`, `turns`, `roomEvents`, and the rest), the first connection with an empty `users` collection folds those rows into the documents above and rewrites the Lindenhof slug ids to these UUIDs. Saved model keys and Cursor keys need `ZELEZO_SECRET_KEY` of at least 32 characters, or they cannot be opened after a restart. Restarting does not restore sample data. The browser keeps only the sign-in cookie. API keys are sealed on the user document.

GitHub sign-in uses the GitHub App. On Vercel, set `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY` (the RSA private key; literal `\n` is accepted), `GITHUB_APP_CLIENT_ID`, and `GITHUB_APP_CLIENT_SECRET`. The redirect URI is taken from the request host, so a wildcard redirect on the app covers every deployment. There is no Grok login. Each person saves one Cursor API key on **Account**. Signing in, saving the key, and opening the room each load that key from the user document for the rest of the session, and the Agents tab lists the agents from it.

## What you can do

1. Sign in as the platform admin and map a GitHub username to admin, project manager, or developer (for example `ma2skollar` as developer).
2. Sign in with that GitHub account. A developer sees their own tasks, agents, and keys. A project manager sees the project and can create and assign tasks.
3. Open **Account** and save a Cursor API key. That is the only key field. Cursor has to accept the key before it is saved.
4. Open **Agents**. The room polls that Cursor key and lists its `bc-…` agents.
5. Open **Budget** to see that Cursor account’s spend and limit in US dollars, including archived cloud agents. A project manager sees every connected account. A developer sees their own.

## Event schema

Every change is an event. Tasks and questions are folded from the log; the log itself keeps the latest 80 lines so a long run does not drop the board.

| Type | Meaning | Fields |
| --- | --- | --- |
| `client_request` | The client asked for the work | `body` |
| `task_created` | A task landed on the board | `taskId`, `body` (title), `status` |
| `task_assigned` | A person, and maybe an agent, owns it | `taskId` (task UUID), `personId` (user UUID), `agentId` |
| `status_changed` | Up next, in progress, needs input, or done | `taskId`, `status` |
| `agent_update` | What an agent is doing | `agentId`, `taskId`, `body` |
| `question` | An agent needs a decision | `agentId`, `taskId`, `personId`, `body`, `choices` |
| `answer` | Someone answered in the room | `questionId`, `body` |
| `session_started` | An agent session opened on a task | `taskId`, `sessionId`, `body` |
| `session_ended` | That session closed | `taskId`, `sessionId` |
| `credential_set` | Someone saved a model key (the secret is not in the log) | `body` |

Every event also has `id`, `type`, `at`, `projectId`, and `actorId`.

Wire messages from a browser are `join`, `create_task`, `assign`, `answer`, `connect_cursor`, `disconnect_cursor`, `claim_agent`, `set_credential`, `revoke_credential`, `start_agent`, `bind_session`, and `instruct`. `instruct` sends a follow-up to a live Cursor agent, or steers the run when it is already going. `assign` takes `assigneeId` and may also take `assigneeIds` when more than one developer owns the task. Those ids are user UUIDs, and `taskId` is the task UUID. The server answers with `{ type: "snapshot", room }` or `{ type: "error", message }`.

Chat turns are not part of the snapshot. `GET /api/tasks/:id/transcript` returns sessions and turns. A project manager can read every log. A developer can read logs for tasks they are assigned to, and their own.

`POST /api/credentials` stores an encrypted provider key. `POST /api/tokens` mints a `zl_live_…` token (shown once) for the proxy, MCP, and ingest. `POST /api/proxy/v1/chat/completions` is an OpenAI-compatible proxy: send `Authorization: Bearer <token>` and a model id such as `openai:gpt-4.1-mini`. Bind the task with `X-Zelezo-Task-Id`, `POST /api/proxy/v1/t/:taskId/chat/completions`, or MCP `bind_task`. `POST /mcp` is a Streamable HTTP MCP endpoint with `list_tasks`, `get_task_context`, `bind_task`, `post_update`, `set_status`, `ask_team`, and `get_answer`. `ask_team` can wait on `waitMs` until someone answers in the room. `POST /api/ingest/turns` is the hook path for tools that cannot use the proxy.

## File map

```
lib/domain/        types, seed, reduce, the wire protocol
server/room.ts     in-memory project, presence, commands, Cursor sync
server/realtime.ts WebSocket on /api/realtime and /realtime
server/index.ts    Next.js plus the room, one port
server/bridges/    in-app providers, including xAI in grok.ts
server/cursor/     Cloud Agents API client
server/documents.ts   user, task, and project documents; LLM logs live on the task under each user
server/mongo-store.ts  MongoDB store used when MONGODB_URI is set
server/api.ts      transcripts, credentials, tokens, proxy, ingest, MCP
app/api/realtime  Vercel Fluid WebSocket for the deployed site
app/project/       the project view
components/project the board, live agents, budget, questions, presence
```

## Where the next branch starts

- P1: project Emails tab (multi-address inbox) and email → task.
- Wire richer Cursor Cloud / Grok Build run detail into the board.
- A new event type is added in `lib/domain/types.ts`, folded in `reduce.ts`, and described in `describe.ts`.
- The React room does not invent agents. It renders the live Cursor pull in the snapshot.

## Live Grok Build agents (per developer)

Sara and Tom each run agents in **their own** Cursor / Grok Build account. Zelezo does not use one shared key for everyone.

**Mechanism**

1. Each developer saves their own Cursor API key on **Account** (the key stays on the server; never sent out in snapshots). Sign-in and that save load the key from the user document into the session. **Agents** lists the agents from it.
2. The room polls `GET https://api.cursor.com/v1/agents` **once per connected key** and merges the results.
3. Agents pulled with Sara’s key are owned by Sara (`bc-…` id); Tom’s by Tom. The whole team sees everyone’s live status; each person also has **My agents**.
4. Optional: `CLOUD_AGENTS_API_KEY` as a shared/team key for agents that still need a manual claim/assign.

Create keys under [Cursor Dashboard → API Keys](https://cursor.com/dashboard?tab=integrations).
