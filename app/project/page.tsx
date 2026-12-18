import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { ProjectRoom } from "@/components/project/ProjectRoom";
import { SESSION_COOKIE } from "@/server/auth/cookies";
import { sessionById } from "@/server/auth/session";

export const instant = false;

export const metadata: Metadata = {
  title: "Project",
  description: "The shared project room for the team and its agents.",
};

export default async function ProjectPage() {
  await connection();
  const jar = await cookies();
  const session = await sessionById(jar.get(SESSION_COOKIE)?.value);
  if (!session) redirect("/login");
  return <ProjectRoom personId={session.personId} platformAdmin={session.kind === "admin"} />;
}
