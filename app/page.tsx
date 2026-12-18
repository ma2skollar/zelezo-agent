import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const seats = [
  { id: "lena", name: "Lena", role: "Project manager", task: "Owns the board and assigns live Cursor agents." },
  { id: "tom", name: "Tom", role: "Developer", task: "Connects his Cursor key and shows his Grok Build agents." },
  { id: "sara", name: "Sara", role: "Developer", task: "Connects her Cursor key and shows her Grok Build agents." },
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
            See the team’s real Grok Build agents in one room.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-8 text-muted">
            Developers connect their own Cursor API keys. Zelezo pulls live <span className="font-mono text-base">bc-…</span>{" "}
            agents from Cursor—no demo agents. The Lindenhof board stays shared; agent status comes only from Grok Build.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/project?as=sara" className={cn(buttonVariants({ size: "lg" }))}>
              Open as Sara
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
              <p className="text-sm text-muted">{seat.role}</p>
              <h2 className="mt-2 font-display text-3xl">{seat.name}</h2>
              <p className="mt-2 leading-7 text-muted">{seat.task}</p>
            </Link>
          ))}
        </section>
      </main>
    </div>
  );
}
