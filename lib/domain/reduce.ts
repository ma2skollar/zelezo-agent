import { agents, people, projectShell } from "./catalog.ts";
import type { Question, RoomEvent, RoomState, Task } from "./types.ts";

const LOG_LIMIT = 80;

export function emptyRoom(): RoomState {
  return {
    project: { ...projectShell },
    people: people.map((person) => ({
      ...person,
      memberships: person.memberships.map((membership) => ({ ...membership })),
    })),
    agents: agents.map((agent) => ({ ...agent })),
    tasks: [],
    questions: [],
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
    case "session_started":
    case "session_ended":
    case "credential_set":
      return state;
    case "question":
      return addQuestion(state, event);
    case "answer":
      return answerQuestion(state, event);
    default: {
      const unreachable: never = event.type;
      return unreachable;
    }
  }
}

function addTask(state: RoomState, event: RoomEvent): RoomState {
  if (!event.taskId || state.tasks.some((task) => task.id === event.taskId)) return state;
  const primary = event.personId ?? null;
  const assigneeIds = event.assigneeIds?.length ? event.assigneeIds : primary ? [primary] : [];
  const task: Task = {
    id: event.taskId,
    title: event.body,
    assigneeId: assigneeIds[0] ?? primary,
    assigneeIds,
    agentId: event.agentId ?? null,
    status: event.status ?? "up_next",
    projectId: event.projectId,
    createdBy: event.actorId,
    createdAt: event.at,
    updatedAt: event.at,
  };
  return { ...state, tasks: [...state.tasks, task] };
}

function assignTask(state: RoomState, event: RoomEvent): RoomState {
  if (!event.taskId) return state;
  return {
    ...state,
    tasks: state.tasks.map((task) => {
      if (task.id !== event.taskId) return task;
      const assigneeIds = event.assigneeIds?.length
        ? event.assigneeIds
        : event.personId
          ? [event.personId]
          : task.assigneeIds;
      return {
        ...task,
        assigneeId: assigneeIds[0] ?? task.assigneeId,
        assigneeIds,
        agentId: event.agentId === undefined ? task.agentId : event.agentId,
        updatedAt: event.at,
      };
    }),
  };
}

function changeStatus(state: RoomState, event: RoomEvent): RoomState {
  if (!event.taskId || !event.status) return state;
  return {
    ...state,
    tasks: state.tasks.map((task) =>
      task.id === event.taskId ? { ...task, status: event.status!, updatedAt: event.at } : task,
    ),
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
    sessionId: event.sessionId ?? null,
  };
  return {
    ...state,
    questions: [...state.questions, question],
    tasks: state.tasks.map((task) => (task.id === event.taskId ? { ...task, status: "needs_input" } : task)),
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
