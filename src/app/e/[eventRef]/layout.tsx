import type { Metadata } from "next";
import { InvalidLinkView } from "@/features/events/components/guest-page";
import { isUploadOpen, loadGuestEvent } from "@/features/events/guest";
import { parseEventRef } from "@/features/events/ref";
import { StaleLinkUploads } from "@/features/upload/components/stale-link-uploads";
import { UploadProvider } from "@/features/upload/upload-context";
import { guestLimits } from "@/lib/validation/limits";

export const metadata: Metadata = { robots: { index: false } };

export default async function GuestEventLayout({
  children,
  params,
}: LayoutProps<"/e/[eventRef]">) {
  const { eventRef } = await params;
  const access = await loadGuestEvent(eventRef);
  if (access.status === "missing") {
    const token = parseEventRef(eventRef);
    return (
      <InvalidLinkView>
        {token && <StaleLinkUploads token={token} />}
      </InvalidLinkView>
    );
  }

  // Kolejka zostaje zamontowana także przy blokadzie hasłem, żeby włączenie
  // hasła w trakcie imprezy nie skasowało wybranych plików.
  return (
    <UploadProvider
      token={access.event.token}
      eventId={access.event.id}
      open={access.status === "open"}
      limits={
        access.status === "open"
          ? guestLimits(access.event)
          : access.event.limits
      }
      uploadOpen={access.status === "open" && isUploadOpen(access.event)}
    >
      {children}
    </UploadProvider>
  );
}
