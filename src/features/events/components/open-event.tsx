import { notFound } from "next/navigation";
import { ResumeUploads } from "@/features/upload/components/resume-uploads";
import type { EventRecord } from "@/lib/db/schema";
import { loadGuestEvent } from "../guest";
import { PasswordGate } from "./password-gate";

/**
 * Treść strony gościa tylko dla kogoś z dostępem do wydarzenia; bez hasła —
 * ekran hasła i żadnych danych. Każda strona `/e/[eventRef]/*` przechodzi
 * przez to.
 */
export async function withOpenEvent(
  params: Promise<{ eventRef: string }>,
  render: (event: EventRecord, eventRef: string) => React.ReactNode,
) {
  const { eventRef } = await params;
  const access = await loadGuestEvent(eventRef);
  switch (access.status) {
    // Nieaktualny link obsługuje layout; tu tylko zawężamy typ.
    case "missing":
      notFound();
    case "locked": {
      const { token, name, type } = access.event;
      return <PasswordGate token={token} name={name} type={type} />;
    }
    case "open":
      return (
        <>
          <ResumeUploads />
          {await render(access.event, eventRef)}
        </>
      );
  }
}
