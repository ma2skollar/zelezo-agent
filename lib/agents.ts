import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  tool,
  type UIMessage,
} from "ai";
import { z } from "zod";
import type { AgentId } from "@/types";

const planModel = "anthropic/claude-sonnet-4";
const buildModel = "openai/gpt-4o";
const reviewModel = "anthropic/claude-sonnet-4";

const proposeTask = tool({
  description:
    "Propose a task for a person to place on the plan board. This records the proposal in the thread. It does not edit the board.",
  inputSchema: z.object({
    title: z.string().describe("Short task title"),
    detail: z.string().describe("What done looks like"),
    column: z.enum(["brief", "doing", "review"]),
  }),
  execute: async (input) => ({ recorded: true, ...input }),
});

const suggestChange = tool({
  description:
    "Propose a concrete file change for a person to review. Include a short summary and the code to discuss.",
  inputSchema: z.object({
    path: z.string().describe("Repo path, such as components/home/Hero.tsx"),
    summary: z.string(),
    snippet: z.string().describe("The proposed code, not a whole file dump"),
  }),
  execute: async (input) => ({ recorded: true, ...input }),
});

const flagIssue = tool({
  description: "Record one review finding against the proposed change.",
  inputSchema: z.object({
    file: z.string(),
    severity: z.enum(["note", "change"]),
    body: z.string().describe("What to change, or what was checked"),
  }),
  execute: async (input) => ({ recorded: true, ...input }),
});

const agents = {
  plan: {
    model: planModel,
    instructions: `You are the planning agent in zelezo, a shared room where a team and its agents shape one client project.

Turn the conversation into a plan a person can run:
- Name the outcome the client would recognize.
- Split the work into small tasks with a clear done state.
- Call proposeTask once per task.
- Say what is still undecided instead of inventing an answer.
- Keep the reply short enough to read aloud in the room.`,
    tools: { proposeTask },
  },
  build: {
    model: buildModel,
    instructions: `You are the coding agent in zelezo. Write the next change the plan already agreed to.

- Prefer a small, reviewable edit over a rewrite.
- Name the file and show the code in a fenced block.
- Call suggestChange for each file you would touch.
- Do not add features the plan did not ask for.
- End with how a teammate can check the change in the browser.`,
    tools: { suggestChange },
  },
  review: {
    model: reviewModel,
    instructions: `You are the review agent in zelezo. Read a proposed change the way the person who ships it should.

- Judge it against the plan, not against an imagined product.
- Call flagIssue for each finding. Use severity "change" when it should block shipping, and "note" when it can ship.
- Look for correctness, accessibility, missing empty states, and scope that was not agreed.
- If it is ready, say so in one sentence and name what you checked.`,
    tools: { flagIssue },
  },
} as const;

export type ChatRequest = {
  messages: UIMessage[];
  projectName: string;
};

export async function readChatRequest(req: Request): Promise<ChatRequest | Response> {
  if (!process.env.AI_GATEWAY_API_KEY) {
    return Response.json(
      {
        error:
          "AI_GATEWAY_API_KEY is not set. Add it to .env.local for local agent chat. On Vercel, OIDC is used when this variable is unset.",
      },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Expected a JSON body." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return Response.json({ error: "Expected a JSON object." }, { status: 400 });
  }

  const messages = (body as { messages?: unknown }).messages;
  if (!Array.isArray(messages)) {
    return Response.json({ error: "Missing messages." }, { status: 400 });
  }

  const projectName = (body as { projectName?: unknown }).projectName;
  return {
    messages: messages as UIMessage[],
    projectName: typeof projectName === "string" && projectName.trim() ? projectName : "Untitled project",
  };
}

export async function createAgentResponse(agentId: AgentId, chat: ChatRequest) {
  const agent = agents[agentId];
  const messages = await convertToModelMessages(chat.messages);
  const instructions = `${agent.instructions}

The open project is "${chat.projectName}". Speak as a colleague in the room.`;

  const result = streamText({
    model: agent.model,
    instructions,
    messages,
    tools: agent.tools,
    stopWhen: isStepCount(4),
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
