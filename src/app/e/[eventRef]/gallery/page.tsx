import type { Metadata } from "next";
import { withOpenEvent } from "@/features/events/components/open-event";
import { BackLink } from "@/components/ui/back-link";
import { GuestPage } from "@/features/events/components/guest-page";
import { isUploadOpen } from "@/features/events/guest";
import { GalleryScreen } from "@/features/gallery/components/gallery-screen";
import { listGallery } from "@/features/gallery/server";
import { UploadEntry } from "@/features/upload/components/upload-entry";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";

export const metadata: Metadata = { title: "Galeria" };

export default function GuestGalleryPage({
  params,
}: PageProps<"/e/[eventRef]/gallery">) {
  return withOpenEvent(params, async (event, eventRef) => {
    // Pierwsza strona z serwera, żeby siatka pojawiła się od razu (bez guestId — „moje” uzupełnia klient).
    const initialPage = await listGallery(getDb(), getStorage(), event, {
      filter: "all",
    });

    return (
      <GuestPage wide>
        <BackLink href={`/e/${eventRef}`}>Wróć</BackLink>
        <h1 className="-mt-3 font-display text-4xl">Galeria</h1>
        <GalleryScreen
          token={event.token}
          initialPage={initialPage}
          uploadPath={`/e/${eventRef}/upload`}
          eventSlug={event.slug}
          allowDownload={event.allowDownload}
          footer={
            isUploadOpen(event) && (
              <UploadEntry uploadPath={`/e/${eventRef}/upload`} />
            )
          }
        />
      </GuestPage>
    );
  });
}
