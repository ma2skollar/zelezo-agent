import Link from "next/link";
import { connection } from "next/server";
import { AdminLoginForm } from "@/components/auth/AdminLoginForm";

export const instant = false;

export default async function AdminLoginPage() {
  await connection();
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-6 py-16">
      <div>
        <Link href="/" className="text-sm text-muted">
          zelezo
        </Link>
        <h1 className="mt-3 font-display text-4xl">Admin</h1>
        <p className="mt-2 text-sm leading-6 text-muted">The platform admin signs in here. GitHub users use the project sign-in.</p>
      </div>
      <AdminLoginForm />
    </main>
  );
}
