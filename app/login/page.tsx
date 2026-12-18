import Link from "next/link";
import { connection } from "next/server";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const instant = false;

const errors: Record<string, string> = {
  github_config: "GitHub sign-in needs GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_APP_CLIENT_ID, and GITHUB_APP_CLIENT_SECRET.",
  github: "GitHub did not complete sign-in.",
  state: "That sign-in expired. Try again.",
  not_invited: "An admin has to map your GitHub username before you can sign in.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await connection();
  const params = await searchParams;
  const message = params.error ? errors[params.error] ?? "Sign-in did not complete." : null;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-6 py-16">
      <div>
        <Link href="/" className="text-sm text-muted">
          zelezo
        </Link>
        <h1 className="mt-3 font-display text-4xl">Sign in</h1>
        <p className="mt-2 text-sm leading-6 text-muted">Use the GitHub account an admin has mapped to this project.</p>
      </div>
      {message ? (
        <p role="alert" className="text-sm text-copper-deep">
          {message}
        </p>
      ) : null}
      <form action="/api/auth/github/start" method="get">
        <button type="submit" className={cn(buttonVariants({ size: "lg" }), "w-full")}>
          Continue with GitHub
        </button>
      </form>
      <Link href="/admin/login" className="text-sm text-muted underline">
        Platform admin
      </Link>
    </main>
  );
}
