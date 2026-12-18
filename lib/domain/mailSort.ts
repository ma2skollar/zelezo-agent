import type { Email } from "./types.ts";

/** Tenant sorter piles named in the Lindenhof client notes. */
export type MailPile = "urgent" | "general" | "staff";

export type MailSortResult = {
  pile: MailPile;
  reason: string;
};

const STAFF_DOMAIN = /@lindenhof\.example>?$/i;

/** Heating / cold water / boiler → Urgent (Mara, heat thread). */
const URGENT =
  /\b(heating|heater|radiator|boiler|cold\s+water|no\s+heat|kein\s+heizung|heizung)\b/i;

function senderAddress(from: string): string {
  const angle = from.match(/<([^>]+)>/);
  return (angle?.[1] ?? from).trim();
}

/**
 * Sort one inbound message for the tenant piles.
 * Staff @lindenhof.example senders skip the tenant sorter (Mara, internal thread).
 * Rent and document piles wait on client keywords — everything else stays General.
 */
export function sortTenantMail(email: Pick<Email, "from" | "subject" | "body">): MailSortResult {
  const address = senderAddress(email.from);
  if (STAFF_DOMAIN.test(address)) {
    return { pile: "staff", reason: "Sender is @lindenhof.example — leave for the house team." };
  }

  const text = `${email.subject}\n${email.body}`;
  if (URGENT.test(text)) {
    return { pile: "urgent", reason: "Mentions heating, cold water, or a boiler." };
  }

  return { pile: "general", reason: "Tenant mail with no Urgent keywords yet." };
}

export function pileLabel(pile: MailPile): string {
  switch (pile) {
    case "urgent":
      return "Urgent";
    case "general":
      return "General";
    case "staff":
      return "Staff (skip sorter)";
  }
}

/** Latest message in a thread decides the pile shown in the inbox. */
export function sortThread(emails: Array<Pick<Email, "from" | "subject" | "body" | "at">>): MailSortResult {
  const latest = [...emails].sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  if (!latest) return { pile: "general", reason: "Empty thread." };
  return sortTenantMail(latest);
}
