import { notFound } from "next/navigation";
import { ResumeUploads } from "@/features/upload/components/resume-uploads";
import { UploadNotices } from "@/features/upload/components/upload-notices";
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
        // Pasek zabiera miejsce stronie zamiast spychać przycisk pod ekran.
        <div className="flex min-h-dvh flex-col [&>main]:min-h-0 [&>main]:flex-1">
          <ResumeUploads />
          <UploadNotices uploadPath={`/e/${eventRef}/upload`} />
          {await render(access.event, eventRef)}
        </div>
      );
  }
}
