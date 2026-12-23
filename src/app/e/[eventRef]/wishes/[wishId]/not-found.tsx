"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { GuestPage } from "@/features/events/components/guest-page";

export default function WishNotFound() {
  const { eventRef } = useParams<{ eventRef: string }>();
  return (
    <GuestPage>
      <div className="my-auto flex flex-col gap-4">
        <h1 className="font-display text-4xl leading-tight">
          Nie ma tego wpisu
        </h1>
        <p className="leading-relaxed text-muted-foreground">
          Mógł zostać ukryty albo usunięty, albo księga gości jest wyłączona.
        </p>
        <Button asChild size="lg">
          <Link href={`/e/${eventRef}/wishes`}>Zobacz księgę gości</Link>
        </Button>
        <Button asChild variant="outline" size="lg">
          <Link href={`/e/${eventRef}`}>Strona wydarzenia</Link>
        </Button>
      </div>
    </GuestPage>
  );
}
