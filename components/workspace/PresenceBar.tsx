import type { PresenceMember } from "@/types";

export function PresenceBar({ members }: { members: PresenceMember[] }) {
  return (
    <ul className="flex max-w-full flex-wrap items-center gap-2" aria-label="Who is in the room">
      {members.map((member) => (
        <li
          key={member.id}
          className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-2.5 py-1 text-xs"
        >
          <span
            className={member.online ? "size-1.5 rounded-full bg-sage" : "size-1.5 rounded-full bg-line"}
            aria-hidden
          />
          <span className="font-medium">{member.name}</span>
          <span className="hidden text-muted sm:inline">{member.role}</span>
        </li>
      ))}
    </ul>
  );
}
