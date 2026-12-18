# zelezo

zelezo is a project room for a team and its **Grok Build** coding agents. The client request, the tasks, and live agent status from Cursor sit in one place. People steer from the browser: add a task, assign a person and a live Cursor agent, or answer a question. Nobody has to read a terminal.

The demo board is Hausverwaltung Lindenhof (people and tasks only). Agents appear only after a developer connects their Cursor API key and the room pulls `bc-…` agents from Cursor—there are no seeded demo agents.

## Run

Node.js 22 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. `npm run dev` starts Next.js and the room on port 3000. The room listens on `0.0.0.0`, so a second laptop on the same network can open `http://<this-computer>:3000/project` and pick a different seat. Both see the same board, the same questions, and who is online.

The browser connects to `/api/realtime`. That is the same path on localhost and on Vercel. Vercel does not run `server/index.ts`; the Fluid function in `app/api/realtime/route.ts` upgrades the socket and keeps the room in that instance. When `MONGODB_URI` is set, the board is stored in MongoDB and shared across instances. Upstash Redis or Vercel KV is used only if that variable is empty. The page still connects when none of them are set.

```bash
npm test   # domain, room, and two-socket checks
npm run lint
npm run build
npm start  # production, after the build
```

Without `MONGODB_URI`, the room keeps its state in memory. Restarting the process restores the Lindenhof seed (people and tasks; agents come back on the next Cursor sync). With `MONGODB_URI`, the board is reloaded from MongoDB.

## What you can do

1. Sit as Lena (PM), Tom, or Sara (developers). That seat is this laptop.
2. As Sara or Tom, connect your own Cursor API key under **Live from Cursor**. The room polls your account and lists your `bc-…` agents.
3. Read the client request and the four tasks. Assign a task to a person and a live Cursor agent from the pull.
4. As PM, add a task and assign it to anyone. Developers can only assign themselves and their own live agents.
5. Open the same URL on another laptop, pick another seat, and watch the board move.

## Event schema

Every change is an event. Tasks and questions are folded from the log; the log itself keeps the latest 80 lines so a long run does not drop the board.

| Type | Meaning | Fields |
| --- | --- | --- |
| `client_request` | The client asked for the work | `body` |
| `task_created` | A task landed on the board | `taskId`, `body` (title), `status` |
| `task_assigned` | A person, and maybe an agent, owns it | `taskId`, `personId`, `agentId` |
| `status_changed` | Up next, in progress, needs input, or done | `taskId`, `status` |
| `agent_update` | What an agent is doing | `agentId`, `taskId`, `body` |
| `question` | An agent needs a decision | `agentId`, `taskId`, `personId`, `body`, `choices` |
| `answer` | Someone answered in the room | `questionId`, `body` |

Every event also has `id`, `type`, `at`, `projectId`, and `actorId`.

Wire messages from a browser include `join`, `create_task`, `assign`, `answer`, `connect_cursor`, `disconnect_cursor`, and `claim_agent`. The server answers with `{ type: "snapshot", room }` or `{ type: "error", message }`.

## File map

```
lib/domain/        types, seed, reduce, the wire protocol
server/room.ts     in-memory project, presence, commands, Cursor sync
server/realtime.ts WebSocket on /api/realtime and /realtime
server/index.ts    Next.js plus the room, one port
server/cursor/     Cloud Agents API client
app/api/realtime  Vercel Fluid WebSocket for the deployed site
app/project/       the project view
components/project the board, live agents, questions, presence
```

## Where the next branch starts

- P1: project Emails tab (multi-address inbox) and email → task.
- P1: budget / token overview from Grok Build usage.
- Wire richer Cursor Cloud / Grok Build run detail into the board.
- A new event type is added in `lib/domain/types.ts`, folded in `reduce.ts`, and described in `describe.ts`.
- The React room does not invent agents. It renders the live Cursor pull in the snapshot.

## Live Grok Build agents (per developer)

Sara and Tom each run agents in **their own** Cursor / Grok Build account. Zelezo does not use one shared key for everyone.

**Mechanism**

1. Each developer sits as themselves and **connects their own Cursor API key** in **Live from Cursor** (key stays on the server; never sent out in snapshots).
2. The room polls `GET https://api.cursor.com/v1/agents` **once per connected key** and merges the results.
3. Agents pulled with Sara’s key are owned by Sara (`bc-…` id); Tom’s by Tom. The whole team sees everyone’s live status; each person also has **My agents**.
4. Optional: `CLOUD_AGENTS_API_KEY` as a shared/team key for agents that still need a manual claim/assign.

Create keys under [Cursor Dashboard → API Keys](https://cursor.com/dashboard?tab=integrations).
