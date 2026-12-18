import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const seats = [
  { id: "ira", name: "Ira", role: "Admin", task: "Sees every project, person, and inbox." },
  { id: "lena", name: "Lena", role: "Project manager", task: "Triage mail and assign the board." },
  { id: "tom", name: "Tom", role: "Developer", task: "Grok Build is sorting tenant emails." },
  { id: "sara", name: "Sara", role: "Developer", task: "Grok Build is waiting on a repair-mail decision." },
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
            The whole team can see the Grok Build runs, the mail, and the spend.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-8 text-muted">
            Hausverwaltung Lindenhof wants an email module. Customer mail lands on more than the project manager’s
            address. Lena, Tom, and Sara share one board, one inbox, and a Grok Build agent each. Ira can see the
            whole project. Nobody has to open a terminal.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/project?as=lena" className={cn(buttonVariants({ size: "lg" }))}>
              Open the Lindenhof project
            </Link>
            <Link href="/project" className={cn(buttonVariants({ variant: "secondary", size: "lg" }))}>
              Pick a seat first
            </Link>
          </div>
        </section>

        <section className="grid gap-3 md:grid-cols-2">
          {seats.map((seat) => (
            <Link
              key={seat.id}
              href={`/project?as=${seat.id}`}
              className="rounded-[28px] border border-line bg-card p-5 transition-colors hover:bg-paper"
            >
              <p className="text-sm text-muted">{seat.role}</p>
              <h2 className="mt-2 font-display text-3xl">{seat.name}</h2>
              <p className="mt-2 leading-7 text-muted">{seat.task}</p>
            </Link>
          ))}
        </section>

        <section className="grid gap-8 border-t border-line pt-10 md:grid-cols-3">
          <article>
            <p className="font-mono text-xs text-copper-deep">01</p>
            <h2 className="mt-2 font-display text-3xl">One inbox</h2>
            <p className="mt-2 leading-7 text-muted">Mail to the alias, the client mailbox, and each person shows up as one project thread.</p>
          </article>
          <article>
            <p className="font-mono text-xs text-copper-deep">02</p>
            <h2 className="mt-2 font-display text-3xl">Grok Build runs</h2>
            <p className="mt-2 leading-7 text-muted">Each developer’s agent shows its run, how long it has been going, and the tokens it has used.</p>
          </article>
          <article>
            <p className="font-mono text-xs text-copper-deep">03</p>
            <h2 className="mt-2 font-display text-3xl">Same room, live</h2>
            <p className="mt-2 leading-7 text-muted">Two laptops share the board, the inbox, and the budget. A reply moves the task for everyone.</p>
          </article>
        </section>
      </main>
    </div>
  );
}
