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
  const event = await loadGuestEvent(eventRef);
  if (!event) return <InvalidLinkView />;

  return (
    <UploadProvider
      token={event.token}
      maxVideoSeconds={event.maxVideoSeconds}
      uploadOpen={isUploadOpen(event)}
    >
      {children}
    </UploadProvider>
  );
}
