import type { Metadata } from "next";
import { withOpenEvent } from "@/features/events/components/open-event";
import { BackLink } from "@/components/ui/back-link";
import { GuestPage } from "@/features/events/components/guest-page";
import { WishesScreen } from "@/features/wishes/components/wishes-screen";
import { listWishes } from "@/features/wishes/server";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";

export const metadata: Metadata = { title: "Księga gości" };

export default function GuestWishesPage({
  params,
}: PageProps<"/e/[eventRef]/wishes">) {
  return withOpenEvent(params, async (event, eventRef) => {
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
  });
}
