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
    assigneeIds: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
    agentId: z.string().trim().min(1).max(40).nullable(),
  }),
  z.object({
    type: z.literal("answer"),
    questionId: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(500),
  }),
  z.object({
    type: z.literal("set_credential"),
    provider: z.string().trim().min(1).max(40),
    apiKey: z.string().trim().min(1).max(500),
    defaultModel: z.string().trim().min(1).max(120),
    label: z.string().trim().max(80).optional(),
    baseUrl: z.string().trim().max(300).optional(),
    shared: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("revoke_credential"),
    credentialId: z.string().trim().min(1).max(80),
  }),
  z.object({
    type: z.literal("start_agent"),
    taskId: z.string().trim().min(1).max(80),
    credentialId: z.string().trim().min(1).max(80),
    model: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    type: z.literal("bind_session"),
    taskId: z.string().trim().min(1).max(80),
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
