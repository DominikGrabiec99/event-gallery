import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { GuestPage } from "@/features/events/components/guest-page";
import { withOpenEvent } from "@/features/events/components/open-event";
import { SingleWish } from "@/features/wishes/components/single-wish";
import { getVisibleWish } from "@/features/wishes/server";
import { getDb } from "@/lib/db/client";
import { formatDateTime } from "@/lib/format/date";
import { getStorage } from "@/lib/storage";

// Stały tytuł: metadane nie mogą zdradzać treści wpisu przed hasłem.
export const metadata: Metadata = { title: "Wpis z księgi gości" };

export default function GuestWishPage({
  params,
}: PageProps<"/e/[eventRef]/wishes/[wishId]">) {
  return withOpenEvent(params, async (event, eventRef) => {
    const { wishId } = await params;
    const wish = await getVisibleWish(getDb(), getStorage(), event, wishId);
    if (!wish) notFound();

    return (
      <GuestPage>
        <header className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold tracking-[0.14em] break-words text-muted-foreground uppercase">
            {event.name}
          </p>
          <h1 className="font-display text-4xl">Życzenia</h1>
        </header>
        <SingleWish
          token={event.token}
          initialWish={wish}
          timeLabel={formatDateTime(wish.addedAt)}
        />
        <Button asChild variant="outline" size="lg">
          <Link href={`/e/${eventRef}/wishes`}>Zobacz całą księgę</Link>
        </Button>
      </GuestPage>
    );
  });
}
