import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const steps = [
  {
    label: "Plan",
    text: "The brief becomes a board the whole room can see. Open questions stay open.",
  },
  {
    label: "Build",
    text: "The coding agent writes the next small change the plan already agreed to.",
  },
  {
    label: "Review",
    text: "The review agent marks the diff before anyone sends it to the client.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="font-medium tracking-tight">
          zelezo
        </Link>
        <Link href="/workspace/demo" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
          Open the room
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-16 px-6 pb-20 pt-8">
        <section className="grid items-end gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <div>
            <p className="text-sm font-medium text-copper-deep">A room for the team and its agents</p>
            <h1 className="mt-3 max-w-xl font-display text-5xl leading-[1.05] tracking-tight sm:text-6xl">
              Plan, build, and review the client project together.
            </h1>
            <p className="mt-5 max-w-lg text-lg leading-8 text-muted">
              zelezo is the shared table. People and agents work on the same brief, the same thread, and the
              same diff. Nobody has to open a terminal to keep the room moving.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/workspace/demo" prefetch className={cn(buttonVariants({ size: "lg" }))}>
                Enter the demo room
              </Link>
              <Link
                href="/workspace/new-room"
                className={cn(buttonVariants({ variant: "secondary", size: "lg" }))}
              >
                Start an empty room
              </Link>
            </div>
          </div>

          <div className="rounded-[28px] border border-line bg-card p-4 shadow-[0_20px_50px_-32px_rgba(28,23,18,0.6)]">
            <div className="mb-3 flex items-center justify-between px-2">
              <p className="text-sm font-medium">Northline Studio</p>
              <p className="text-xs text-muted">4 in the room</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {steps.map((step) => (
                <article key={step.label} className="rounded-2xl bg-paper p-3">
                  <h2 className="font-display text-xl">{step.label}</h2>
                  <p className="mt-2 text-sm leading-5 text-muted">{step.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="grid gap-6 border-t border-line pt-10 md:grid-cols-3">
          {steps.map((step, index) => (
            <article key={step.label}>
              <p className="font-mono text-xs text-copper-deep">0{index + 1}</p>
              <h2 className="mt-2 font-display text-3xl">{step.label}</h2>
              <p className="mt-2 max-w-sm leading-7 text-muted">{step.text}</p>
            </article>
          ))}
        </section>

        <section className="rounded-[28px] bg-ink px-6 py-8 text-card sm:px-8">
          <h2 className="font-display text-3xl">Ready for GitHub and Vercel.</h2>
          <p className="mt-3 max-w-2xl leading-7 text-card/75">
            Push the repository, import it on Vercel, and add an AI Gateway key. The app uses the App Router,
            and the agents stream from route handlers through the Vercel AI SDK.
          </p>
        </section>
      </main>
    </div>
  );
}
