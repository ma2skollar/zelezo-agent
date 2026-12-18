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

This is a Next.js App Router workspace for a team and its agents. Read `node_modules/next/dist/docs/` before changing framework code.

- Prefer Server Components. Add `"use client"` only when a component needs state, effects, or browser events.
- Keep routes in the App Router. The shared room lives at `app/(workspace)/workspace/[projectId]/page.tsx`.
- Keep agent prompts, tools, and streaming in `lib/agents.ts` and `app/api/agents/*/route.ts`. Do not call models from client components.
- Client chat uses `useChat` from `@ai-sdk/react` with `DefaultChatTransport`.
- Agents call Grok through `@ai-sdk/xai` and `XAI_API_KEY`. The model id lives in `lib/agents.ts` (`grok-4.7`). Do not route model calls through the Vercel AI Gateway.
- Style with Tailwind CSS. Share small controls through `components/ui`.
- Do not commit secrets. `.env.local` stays untracked. Document new variables in `.env.example`.

