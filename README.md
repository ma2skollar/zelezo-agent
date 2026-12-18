# zelezo

zelezo is a shared workspace for a team and its AI agents. Plan a client project, ask an agent to build the next change, and review the diff in the same room. People stay in the browser.

The demo room is a spring homepage for a small clothing label, Northline Studio, at `/workspace/demo`.

## Local setup

Node.js 22 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. `npm run dev` uses Turbopack.

Agent chat needs `AI_GATEWAY_API_KEY` in `.env.local`. Create a key in the Vercel AI Gateway dashboard, or run `vercel env pull` after the project is linked. The landing page, plan board, and review panel work without the key. The plan, build, and review routes answer with an error until the key is set.

## Scripts

```bash
npm run dev    # Next.js dev server
npm run lint   # ESLint
npm run build  # Production build
npm start      # Serve the production build
```

## Deploy on Vercel

1. Push this repository to GitHub.
2. In Vercel, import the GitHub repository. The framework preset is Next.js. Leave the build command as `next build` and the start command as `next start`.
3. In the Vercel project settings, add `AI_GATEWAY_API_KEY`. On Vercel, an OIDC token is used when that variable is unset, so a key is only required if you are not relying on OIDC.
4. Push to `main`. Vercel deploys that branch.

## How the room is put together

- `app/page.tsx` is the landing page.
- `app/(workspace)/workspace/[projectId]/page.tsx` is the shared room: plan board, agent chat, and review.
- `app/api/agents/plan`, `build`, and `review` stream from the Vercel AI SDK (`streamText`) through the AI Gateway.
- Prompts and tools live in `lib/agents.ts`. The chat UI uses `useChat` from `@ai-sdk/react`.
- The board and review panel in this starter keep their state in the browser. They are the shape of the room, ready for a shared backend later.

## Conventions

See `AGENTS.md`. Prefer Server Components, keep model calls on the server, and style with Tailwind.
