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
    type: z.literal("create_from_email"),
    emailId: z.string().trim().min(1).max(80),
  }),
  z.object({
    type: z.literal("link_email"),
    emailId: z.string().trim().min(1).max(80),
    taskId: z.string().trim().min(1).max(80),
  }),
  z.object({
    type: z.literal("triage_email"),
    emailId: z.string().trim().min(1).max(80),
    triage: z.enum(["feedback", "bug", "change", "question", "fyi"]),
  }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

export type ServerMessage = { type: "snapshot"; room: Snapshot } | { type: "error"; message: string };
