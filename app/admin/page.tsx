import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { DirectoryPanel } from "@/components/admin/DirectoryPanel";
import { directory } from "@/server/auth/directory";
import { SESSION_COOKIE } from "@/server/auth/cookies";
import { sessionById } from "@/server/auth/session";

export const instant = false;

export default async function AdminPage() {
  await connection();
  const jar = await cookies();
  const session = await sessionById(jar.get(SESSION_COOKIE)?.value);
  if (!session) redirect("/admin/login");
  if (session.kind !== "admin") redirect("/project");
  const users = await (await directory()).users();
  return <DirectoryPanel initialUsers={users} />;
}
