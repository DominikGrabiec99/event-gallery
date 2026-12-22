import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/back-link";
import { GuestPage } from "@/features/events/components/guest-page";
import { isUploadOpen, loadGuestEvent } from "@/features/events/guest";
import { WishForm } from "@/features/wishes/components/wish-form";

export default async function NewWishPage({
  params,
}: PageProps<"/e/[eventRef]/wishes/new">) {
  const { eventRef } = await params;
  const event = await loadGuestEvent(eventRef);
  if (!event) notFound();
  const listPath = `/e/${eventRef}/wishes`;

  return (
    <GuestPage>
      <BackLink href={listPath}>Wróć</BackLink>
      <h1 className="-mt-3 font-display text-4xl">Twoje życzenia</h1>
      {event.guestbookEnabled && isUploadOpen(event) ? (
        <WishForm
          token={event.token}
          listPath={listPath}
          maxVideoSeconds={event.maxVideoSeconds}
        />
      ) : (
        <p className="leading-relaxed">
          Dodawanie wpisów do księgi gości jest zamknięte.
        </p>
      )}
    </GuestPage>
  );
}
