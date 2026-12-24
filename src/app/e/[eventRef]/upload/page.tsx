import type { Metadata } from "next";
import { withOpenEvent } from "@/features/events/components/open-event";
import { BackLink } from "@/components/ui/back-link";
import { GuestPage } from "@/features/events/components/guest-page";
import { PrivacyLink } from "@/features/events/components/privacy-link";
import { privacyPath } from "@/features/events/ref";
import { UploadScreen } from "@/features/upload/components/upload-screen";

export const metadata: Metadata = { title: "Wysyłanie" };

export default function GuestUploadPage({
  params,
}: PageProps<"/e/[eventRef]/upload">) {
  return withOpenEvent(params, (_event, eventRef) => (
    <GuestPage>
      <div className="-ml-1 flex items-center gap-2">
        <BackLink href={`/e/${eventRef}`}>Wróć</BackLink>
      </div>
      <h1 className="-mt-3 font-display text-4xl">Wysyłanie</h1>
      <UploadScreen galleryPath={`/e/${eventRef}/gallery`} />
      <PrivacyLink href={privacyPath(eventRef)} />
    </GuestPage>
  ));
}
