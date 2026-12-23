import type { Metadata } from "next";
import { InvalidLinkView } from "@/features/events/components/guest-page";
import { isUploadOpen, loadGuestEvent } from "@/features/events/guest";
import { UploadProvider } from "@/features/upload/upload-context";

export const metadata: Metadata = { robots: { index: false } };

export default async function GuestEventLayout({
  children,
  params,
}: LayoutProps<"/e/[eventRef]">) {
  const { eventRef } = await params;
  const access = await loadGuestEvent(eventRef);
  if (access.status === "missing") return <InvalidLinkView />;

  // Kolejka zostaje zamontowana także przy blokadzie hasłem, żeby włączenie
  // hasła w trakcie imprezy nie skasowało wybranych plików.
  return (
    <UploadProvider
      token={access.event.token}
      maxVideoSeconds={access.event.maxVideoSeconds}
      uploadOpen={access.status === "open" && isUploadOpen(access.event)}
    >
      {children}
    </UploadProvider>
  );
}
