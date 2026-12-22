import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/back-link";
import { GuestPage } from "@/features/events/components/guest-page";
import { isUploadOpen, loadGuestEvent } from "@/features/events/guest";
import { GalleryScreen } from "@/features/gallery/components/gallery-screen";
import { listGallery } from "@/features/gallery/server";
import { UploadEntry } from "@/features/upload/components/upload-entry";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";

export default async function GuestGalleryPage({
  params,
}: PageProps<"/e/[eventRef]/gallery">) {
  const { eventRef } = await params;
  const event = await loadGuestEvent(eventRef);
  if (!event) notFound();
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
      />
      {isUploadOpen(event) && (
        <UploadEntry
          uploadPath={`/e/${eventRef}/upload`}
          className="sticky bottom-0 -mx-3 mt-auto border-t bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:static sm:mx-auto sm:w-full sm:max-w-sm sm:border-0"
        />
      )}
    </GuestPage>
  );
}
