import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/back-link";
import { GuestPage } from "@/features/events/components/guest-page";
import { loadGuestEvent } from "@/features/events/guest";
import { WishesScreen } from "@/features/wishes/components/wishes-screen";
import { listWishes } from "@/features/wishes/server";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";

export default async function GuestWishesPage({
  params,
}: PageProps<"/e/[eventRef]/wishes">) {
  const { eventRef } = await params;
  const event = await loadGuestEvent(eventRef);
  if (!event) notFound();

  return (
    <GuestPage>
      <BackLink href={`/e/${eventRef}`}>Wróć</BackLink>
      <h1 className="-mt-3 font-display text-4xl">Księga gości</h1>
      {event.guestbookEnabled ? (
        <WishesScreen
          token={event.token}
          // Pierwsza strona z serwera (bez guestId — „moje” wpisy uzupełnia klient).
          initialPage={await listWishes(getDb(), getStorage(), event, {})}
          newWishPath={`/e/${eventRef}/wishes/new`}
        />
      ) : (
        <p className="leading-relaxed">
          Organizator wyłączył księgę gości dla tego wydarzenia.
        </p>
      )}
    </GuestPage>
  );
}
