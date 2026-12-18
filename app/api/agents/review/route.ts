import { createAgentResponse, readChatRequest } from "@/lib/agents";

export const maxDuration = 60;

export async function POST(req: Request) {
  const chat = await readChatRequest(req);
  if (chat instanceof Response) return chat;
  return createAgentResponse("review", chat);
}
