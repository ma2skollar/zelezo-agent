"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { personName, liveAgentName } from "@/lib/domain/lookup";
import type { Question, Snapshot } from "@/lib/domain/types";

export function QuestionList({
  room,
  seat,
  canAct,
  canAnswer,
  onAnswer,
  taskId,
  pendingOnly = false,
}: {
  room: Snapshot;
  seat: string | null;
  canAct: boolean;
  canAnswer: (questionPersonId: string) => boolean;
  onAnswer: (questionId: string, text: string) => void;
  taskId?: string;
  pendingOnly?: boolean;
}) {
  const questions = [...room.questions]
    .filter((question) => !taskId || question.taskId === taskId)
    .filter((question) => !pendingOnly || question.answer === null)
    .sort((a, b) => Number(a.answer !== null) - Number(b.answer !== null));
  if (questions.length === 0) return null;

  return (
    <section aria-label="Agent questions" className="flex flex-col gap-3">
      {questions.map((question) => (
        <QuestionCard
          key={question.id}
          room={room}
          question={question}
          canAct={canAct}
          allowed={canAnswer(question.personId)}
          seat={seat}
          onAnswer={onAnswer}
        />
      ))}
    </section>
  );
}

function QuestionCard({
  room,
  question,
  canAct,
  allowed,
  seat,
  onAnswer,
}: {
  room: Snapshot;
  question: Question;
  canAct: boolean;
  allowed: boolean;
  seat: string | null;
  onAnswer: (questionId: string, text: string) => void;
}) {
  const [text, setText] = useState("");
  const asked = personName(room.people, question.personId);
  const agent = liveAgentName(room.liveAgents, question.agentId);
  const enabled = canAct && allowed;

  return (
    <article className="rounded-2xl border border-copper bg-card p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-copper-deep">
        {agent} asked {asked}
      </p>
      <h2 className="mt-2 text-lg leading-7">{question.body}</h2>
      {question.answer ? (
        <p className="mt-3 text-sm leading-6 text-muted">
          {personName(room.people, question.answeredBy)} answered: {question.answer}
        </p>
      ) : (
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const next = text.trim();
            if (!next || !enabled) return;
            onAnswer(question.id, next);
            setText("");
          }}
        >
          <div className="flex flex-wrap gap-2">
            {question.choices.map((choice) => (
              <Button key={choice} type="button" size="sm" disabled={!enabled} onClick={() => onAnswer(question.id, choice)}>
                {choice}
              </Button>
            ))}
          </div>
          <label className="text-sm text-muted" htmlFor={`answer-${question.id}`}>
            Or write an answer
          </label>
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
            <input
              id={`answer-${question.id}`}
              value={text}
              maxLength={500}
              onChange={(event) => setText(event.target.value)}
              className="h-10 min-w-0 flex-1 rounded-full border border-line bg-paper px-4 text-sm"
            />
            <Button type="submit" size="sm" disabled={!enabled || text.trim().length === 0}>
              Send answer
            </Button>
          </div>
          {!seat ? <p className="text-sm text-muted">Pick a seat to answer.</p> : null}
          {seat && !allowed ? (
            <p className="text-sm text-muted">Only {asked} or the project manager can answer this.</p>
          ) : null}
        </form>
      )}
    </article>
  );
}
