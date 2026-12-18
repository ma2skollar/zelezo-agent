import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AccountPanel } from "@/components/account/AccountPanel";
import { SESSION_COOKIE } from "@/server/auth/cookies";
import { sessionById } from "@/server/auth/session";
import { readyRoom } from "@/server/hub";

export const instant = false;

export default async function AccountPage() {
  await connection();
  const jar = await cookies();
  const session = await sessionById(jar.get(SESSION_COOKIE)?.value);
  if (!session) redirect("/login");
  const room = await readyRoom();
  const person = room.snapshot().people.find((item) => item.id === session.personId);
  if (!person) redirect("/login");
  const snapshot = room.snapshot();
  const grokLinked = snapshot.credentials.some((item) => item.provider === "xai" && item.ownerPersonId === person.id);
  const cursorLinked = snapshot.cursorSync.connectedPersonIds.includes(person.id);
  return (
    <AccountPanel
      name={person.name}
      role={person.role}
      githubLogin={session.githubLogin}
      platformAdmin={session.kind === "admin"}
      grokLinked={grokLinked}
      cursorLinked={cursorLinked}
    />
  );
}
