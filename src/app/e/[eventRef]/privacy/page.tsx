import type { Metadata } from "next";
import { withEventNotice } from "@/features/events/components/open-event";
import { PrivacyView } from "@/features/events/components/privacy-view";

export const metadata: Metadata = { title: "Twoje zdjęcia i dane" };

// Jedyna strona gościa bez blokady hasłem: pokazuje tylko `EventNotice`.
export default function GuestPrivacyPage({
  params,
}: PageProps<"/e/[eventRef]/privacy">) {
  return withEventNotice(params, (notice, eventRef) => (
    <PrivacyView notice={notice} backHref={`/e/${eventRef}`} />
  ));
}
