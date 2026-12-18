import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const seats = [
  { id: "lena", name: "Lena", agent: "Grok Build", task: "Connected the shared mailbox." },
  { id: "tom", name: "Tom", agent: "Claude Code", task: "Sorting tenant emails now." },
  { id: "sara", name: "Sara", agent: "OpenCode", task: "Waiting on a repair-mail decision." },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="font-medium tracking-tight">
          zelezo
        </Link>
        <Link href="/project" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
          Open the project
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-16 px-6 pb-20 pt-8">
        <section className="max-w-3xl">
          <p className="text-sm font-medium text-copper-deep">Beyond the terminal</p>
          <h1 className="mt-3 font-display text-5xl leading-[1.05] tracking-tight sm:text-6xl">
            The whole team can see the agents, and steer them.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-8 text-muted">
            Claude Code, OpenCode, and Grok Build stop living in one person’s terminal. The demo is
            Hausverwaltung Lindenhof, a property manager that wants an email module. The client request, the
            tasks, and what each agent is doing stay in one room. Anyone can add a task, assign it, or answer an
            agent without typing a command.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/project?as=sara" className={cn(buttonVariants({ size: "lg" }))}>
              Open the Lindenhof project
            </Link>
            <Link href="/project" className={cn(buttonVariants({ variant: "secondary", size: "lg" }))}>
              Pick a seat first
            </Link>
          </div>
        </section>

        <section className="grid gap-3 md:grid-cols-3">
          {seats.map((seat) => (
            <Link
              key={seat.id}
              href={`/project?as=${seat.id}`}
              className="rounded-[28px] border border-line bg-card p-5 transition-colors hover:bg-paper"
            >
              <p className="text-sm text-muted">{seat.agent}</p>
              <h2 className="mt-2 font-display text-3xl">{seat.name}</h2>
              <p className="mt-2 leading-7 text-muted">{seat.task}</p>
            </Link>
          ))}
        </section>

        <section className="grid gap-8 border-t border-line pt-10 md:grid-cols-3">
          <article>
            <p className="font-mono text-xs text-copper-deep">01</p>
            <h2 className="mt-2 font-display text-3xl">One board</h2>
            <p className="mt-2 leading-7 text-muted">Every task shows the person, the agent, and whether it is up next, in progress, needs input, or done.</p>
          </article>
          <article>
            <p className="font-mono text-xs text-copper-deep">02</p>
            <h2 className="mt-2 font-display text-3xl">Steer in the room</h2>
            <p className="mt-2 leading-7 text-muted">Agent questions arrive as cards. A quick reply or a sentence sends the agent on.</p>
          </article>
          <article>
            <p className="font-mono text-xs text-copper-deep">03</p>
            <h2 className="mt-2 font-display text-3xl">Same room, live</h2>
            <p className="mt-2 leading-7 text-muted">Two laptops share one project. Who is online changes as people sit down.</p>
          </article>
        </section>
      </main>
    </div>
  );
}
