# zelezo

zelezo is a project room for a team and its coding agents. The client request, the tasks, and what each agent is doing sit in one place. People steer from the browser: add a task, assign a person and an agent, or answer a question. Nobody has to read a terminal.

The demo is Hausverwaltung Lindenhof, a property manager that wants an email module. Ira is the admin, Lena is the project manager, and Tom and Sara are the developers. Each developer’s coding agent is a Grok Build run. Mail to the project alias, the client mailbox, and the team shares one Emails tab.

## Run

Node.js 22 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. `npm run dev` starts Next.js and the room on port 3000. The room listens on `0.0.0.0`, so a second laptop on the same network can open `http://<this-computer>:3000/project` and pick a different seat. Both see the same board, the same questions, and who is online.

The browser connects to `/api/realtime`. That is the same path on localhost and on Vercel. Vercel does not run `server/index.ts`; the Fluid function in `app/api/realtime/route.ts` upgrades the socket and keeps the room in that instance. A second visitor usually joins the instance that already has the room open. To keep one board when Vercel spreads sockets across instances, add the Upstash Redis or Vercel KV REST variables from `.env.example`. The page still connects when those variables are absent.

```bash
npm test   # domain, room, and two-socket checks
npm run lint
npm run build
npm start  # production, after the build
```

The room keeps its state in memory. Restarting the process restores the Lindenhof seed.

## What you can do

1. Sit as Ira, Lena, Tom, or Sara. That seat is this laptop, and the role decides what you can change.
2. Read the client request, the four tasks, and the Grok Build panel (run id, duration, tokens).
3. Open Emails. The heating note arrived on both the project alias and Tom’s address as one thread. Lena can turn it into a task. Sara’s repair mail is already linked to her card.
4. Answer Grok Build. It asks Sara whether repair mail gets a reply draft or only goes to the caretaker. A quick reply moves the task to in progress.
5. Open Budget for the project rollup (Lena or Ira) or your own limit (Tom or Sara). Open Pull requests for the runs tied to the board.
6. Open the same URL on another laptop, pick another seat, and watch the board and inbox move.

Tom’s Grok Build run keeps posting what it is doing on “Sort incoming tenant emails”. The runs in this demo are simulated so the room works without a cloud-agent credential. The cards still carry a Grok Build run id and a link to Grok Build.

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

Wire messages from a browser are `join`, `create_task`, `assign`, and `answer`. The server answers with `{ type: "snapshot", room }` or `{ type: "error", message }`.

## File map

```
lib/domain/        types, seed, reduce, the wire protocol
server/room.ts     in-memory project, presence, commands
server/realtime.ts WebSocket on /api/realtime and /realtime
server/index.ts    Next.js plus the room, one port
app/api/realtime  Vercel Fluid WebSocket for the deployed site
server/bridges/    AgentBridge, the mock, and Grok
app/project/       the project view
components/project the board, agents, questions, presence
```

## Where the next branch starts

- A local agent process (Claude Code or OpenCode in headless or PTY mode) implements `AgentBridge` and registers in `server/bridges/index.ts`. It may only call `BridgeContext`: `recordUpdate`, `ask`, `setStatus`, `setActivity`.
- A new event type is added in `lib/domain/types.ts`, folded in `reduce.ts`, and described in `describe.ts`.
- The React room does not learn about a specific agent. It renders the snapshot.

## Grok

`XAI_API_KEY` in `.env.local` connects Grok Build to `grok-4.7` through `@ai-sdk/xai`. The key is read on the server. The other two agents stay on the mock bridge, which emits the Lindenhof events without a model. Create a key in the [xAI console](https://console.x.ai).
