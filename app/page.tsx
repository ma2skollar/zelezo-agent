import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="font-medium tracking-tight">
          zelezo
        </Link>
        <Link href="/login" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
          Sign in
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-6 pb-20 pt-8">
        <section className="max-w-3xl">
          <p className="text-sm font-medium text-copper-deep">Beyond the terminal</p>
          <h1 className="mt-3 font-display text-5xl leading-[1.05] tracking-tight sm:text-6xl">
            See the team’s real Grok Build agents in one room.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-8 text-muted">
            Each person adds a Cursor API key on their account. Zelezo loads live{" "}
            <span className="font-mono text-base">bc-…</span> agents from that key. An admin maps each GitHub username to a
            role before that person can sign in.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/login" className={cn(buttonVariants({ size: "lg" }))}>
              Sign in with GitHub
            </Link>
            <Link href="/admin/login" className={cn(buttonVariants({ variant: "secondary", size: "lg" }))}>
              Admin
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
