import type { Metadata } from "next";
import { withOpenEvent } from "@/features/events/components/open-event";
import { BackLink } from "@/components/ui/back-link";
import { GuestPage } from "@/features/events/components/guest-page";
import { PrivacyLink } from "@/features/events/components/privacy-link";
import { privacyPath } from "@/features/events/ref";
import { isUploadOpen } from "@/features/events/guest";
import { WishForm } from "@/features/wishes/components/wish-form";

export const metadata: Metadata = { title: "Twoje życzenia" };

export default function NewWishPage({
  params,
}: PageProps<"/e/[eventRef]/wishes/new">) {
  return withOpenEvent(params, (event, eventRef) => {
    const listPath = `/e/${eventRef}/wishes`;

    return (
      <GuestPage>
        <BackLink href={listPath}>Wróć</BackLink>
        <h1 className="-mt-3 font-display text-4xl">Twoje życzenia</h1>
        {event.guestbookEnabled && isUploadOpen(event) ? (
          <WishForm token={event.token} listPath={listPath} />
        ) : (
          <p className="leading-relaxed">
            Dodawanie wpisów do księgi gości jest zamknięte.
          </p>
        )}
        <PrivacyLink href={privacyPath(eventRef)} />
      </GuestPage>
    );
  });
}
