import { z } from "zod";
import type { Snapshot } from "./types.ts";

export const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("join"),
    personId: z.string().trim().min(1).max(40),
  }),
  z.object({
    type: z.literal("create_task"),
    title: z.string().trim().min(1).max(120),
  }),
  z.object({
    type: z.literal("assign"),
    taskId: z.string().trim().min(1).max(80),
    assigneeId: z.string().trim().min(1).max(40),
    agentId: z.string().trim().min(1).max(40).nullable(),
  }),
  z.object({
    type: z.literal("answer"),
    questionId: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(500),
  }),
  z.object({
    type: z.literal("claim_agent"),
    cursorAgentId: z.string().trim().min(1).max(80),
    ownerId: z.string().trim().min(1).max(40).nullable(),
  }),
  z.object({
    type: z.literal("connect_cursor"),
    apiKey: z.string().trim().min(8).max(200),
  }),
  z.object({
    type: z.literal("disconnect_cursor"),
  }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

export type ServerMessage = { type: "snapshot"; room: Snapshot } | { type: "error"; message: string };
