"use client";

import { ArrowLeft, ArrowRight, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { BoardCard, ColumnId } from "@/types";

const columns: { id: ColumnId; label: string; hint: string }[] = [
  { id: "brief", label: "Brief", hint: "Not started" },
  { id: "doing", label: "In progress", hint: "Someone is on it" },
  { id: "review", label: "Ready for review", hint: "Needs a look" },
];

export function ProjectBoard({ initialCards }: { initialCards: BoardCard[] }) {
  const [cards, setCards] = useState(initialCards);
  const [title, setTitle] = useState("");

  function addCard() {
    const nextTitle = title.trim();
    if (!nextTitle) return;
    setCards((current) => [
      {
        id: crypto.randomUUID(),
        title: nextTitle,
        detail: "Added in the room.",
        column: "brief",
      },
      ...current,
    ]);
    setTitle("");
  }

  function move(id: string, direction: -1 | 1) {
    setCards((current) =>
      current.map((card) => {
        if (card.id !== id) return card;
        const index = columns.findIndex((column) => column.id === card.column);
        const next = columns[index + direction];
        return next ? { ...card, column: next.id } : card;
      }),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          addCard();
        }}
      >
        <label className="sr-only" htmlFor="new-task">
          New task
        </label>
        <input
          id="new-task"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Add a task to the brief"
          className="h-10 min-w-0 flex-1 rounded-full border border-line bg-card px-4 text-sm outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-copper"
        />
        <Button type="submit" size="md" disabled={!title.trim()}>
          <Plus className="size-4" aria-hidden />
          Add
        </Button>
      </form>

      <div className="flex flex-col gap-5">
        {columns.map((column) => {
          const columnCards = cards.filter((card) => card.column === column.id);
          return (
            <section key={column.id} className="min-w-0" aria-labelledby={`column-${column.id}`}>
              <div className="mb-2 flex items-baseline justify-between gap-2 px-1">
                <h3 id={`column-${column.id}`} className="text-sm font-medium">
                  {column.label}
                </h3>
                <span className="text-xs text-muted">
                  {columnCards.length} · {column.hint}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {columnCards.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-line px-3 py-6 text-center text-sm text-muted">
                    Nothing here yet.
                  </p>
                ) : (
                  columnCards.map((card) => {
                    const index = columns.findIndex((item) => item.id === card.column);
                    return (
                      <Card key={card.id} className="p-3">
                        <h4 className="text-sm font-medium leading-5">{card.title}</h4>
                        <p className="mt-1 text-xs leading-5 text-muted">{card.detail}</p>
                        <div className="mt-3 flex justify-between">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={index === 0}
                            onClick={() => move(card.id, -1)}
                            aria-label={`Move ${card.title} to the previous column`}
                          >
                            <ArrowLeft className="size-3.5" aria-hidden />
                            Back
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={index === columns.length - 1}
                            onClick={() => move(card.id, 1)}
                            aria-label={`Move ${card.title} to the next column`}
                          >
                            Forward
                            <ArrowRight className="size-3.5" aria-hidden />
                          </Button>
                        </div>
                      </Card>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
