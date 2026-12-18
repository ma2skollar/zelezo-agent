import { agents, emails, mailboxes, people, projectShell, pullRequests } from "./catalog.ts";
import type { Question, RoomEvent, RoomState, Task } from "./types.ts";

const LOG_LIMIT = 80;

export function emptyRoom(): RoomState {
  return {
    project: { ...projectShell },
    people: people.map((person) => ({ ...person })),
    agents: agents.map((agent) => ({ ...agent })),
    tasks: [],
    questions: [],
    mailboxes: mailboxes.map((mailbox) => ({ ...mailbox })),
    emails: emails.map((email) => ({ ...email })),
    pullRequests: pullRequests.map((pull) => ({ ...pull })),
    events: [],
  };
}

function apply(state: RoomState, event: RoomEvent): RoomState {
  switch (event.type) {
    case "client_request":
      return { ...state, project: { ...state.project, request: event.body } };
    case "task_created":
      return addTask(state, event);
    case "task_assigned":
      return assignTask(state, event);
    case "status_changed":
      return changeStatus(state, event);
    case "agent_update":
      return addTokens(state, event);
    case "question":
      return addQuestion(state, event);
    case "answer":
      return answerQuestion(state, event);
    case "email_linked":
      return linkEmail(state, event);
    case "email_triaged":
      return triageEmail(state, event);
    default: {
      const unreachable: never = event.type;
      return unreachable;
    }
  }
}

function addTask(state: RoomState, event: RoomEvent): RoomState {
  if (!event.taskId || state.tasks.some((task) => task.id === event.taskId)) return state;
  const task: Task = {
    id: event.taskId,
    title: event.body,
    assigneeId: event.personId ?? null,
    agentId: event.agentId ?? null,
    status: event.status ?? "up_next",
  };
  return { ...state, tasks: [...state.tasks, task] };
}

function assignTask(state: RoomState, event: RoomEvent): RoomState {
  if (!event.taskId) return state;
  return {
    ...state,
    tasks: state.tasks.map((task) => {
      if (task.id !== event.taskId) return task;
      return {
        ...task,
        assigneeId: event.personId ?? task.assigneeId,
        agentId: event.agentId === undefined ? task.agentId : event.agentId,
      };
    }),
  };
}

function changeStatus(state: RoomState, event: RoomEvent): RoomState {
  if (!event.taskId || !event.status) return state;
  return {
    ...state,
    tasks: state.tasks.map((task) => (task.id === event.taskId ? { ...task, status: event.status! } : task)),
  };
}

function addQuestion(state: RoomState, event: RoomEvent): RoomState {
  if (!event.taskId || !event.agentId || !event.personId) return state;
  if (state.questions.some((question) => question.id === event.id)) return state;
  const question: Question = {
    id: event.id,
    taskId: event.taskId,
    agentId: event.agentId,
    personId: event.personId,
    body: event.body,
    choices: event.choices ?? [],
    answer: null,
    answeredBy: null,
  };
  return {
    ...state,
    questions: [...state.questions, question],
    tasks: state.tasks.map((task) => (task.id === event.taskId ? { ...task, status: "needs_input" } : task)),
  };
}

function addTokens(state: RoomState, event: RoomEvent): RoomState {
  if (!event.agentId || !event.tokens) return state;
  return {
    ...state,
    agents: state.agents.map((agent) =>
      agent.id === event.agentId ? { ...agent, tokens: agent.tokens + (event.tokens ?? 0) } : agent,
    ),
  };
}

function threadId(state: RoomState, emailId: string | undefined): string | null {
  if (!emailId) return null;
  return state.emails.find((email) => email.id === emailId)?.threadId ?? null;
}

function linkEmail(state: RoomState, event: RoomEvent): RoomState {
  const thread = threadId(state, event.emailId);
  if (!thread || !event.taskId) return state;
  return {
    ...state,
    emails: state.emails.map((email) => (email.threadId === thread ? { ...email, taskId: event.taskId ?? null } : email)),
  };
}

function triageEmail(state: RoomState, event: RoomEvent): RoomState {
  const thread = threadId(state, event.emailId);
  if (!thread || !event.triage) return state;
  return {
    ...state,
    emails: state.emails.map((email) => (email.threadId === thread ? { ...email, triage: event.triage ?? null } : email)),
  };
}

function answerQuestion(state: RoomState, event: RoomEvent): RoomState {
  if (!event.questionId) return state;
  return {
    ...state,
    questions: state.questions.map((question) =>
      question.id === event.questionId
        ? { ...question, answer: event.body, answeredBy: event.personId ?? event.actorId }
        : question,
    ),
  };
}

export function reduce(state: RoomState, event: RoomEvent): RoomState {
  const next = apply(state, event);
  return { ...next, events: [...state.events, event].slice(-LOG_LIMIT) };
}

export function activityFrom(state: RoomState): Record<string, string> {
  const activity: Record<string, string> = {};
  for (const agent of state.agents) activity[agent.id] = "Waiting for a task.";
  for (const event of state.events) {
    if ((event.type === "agent_update" || event.type === "question") && event.agentId) {
      activity[event.agentId] = event.body;
    }
  }
  return activity;
}
