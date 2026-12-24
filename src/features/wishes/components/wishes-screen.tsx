"use client";

import { BookHeart, LoaderCircle, PenLine } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { InlineLoadError, LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusNotice } from "@/components/ui/status-notice";
import { useUploads } from "@/features/upload/upload-context";
import { useNow } from "@/lib/hooks/use-now";
import type { WishesPage } from "@/lib/validation/wishes";
import { useViewedAttachment } from "../use-viewed-attachment";
import { useWishes } from "../use-wishes";
import { AttachmentViewer } from "./attachment-viewer";
import { DraftWishCard } from "./draft-wish-card";
import { WishCard } from "./wish-card";
import { WishOwnerActions } from "./wish-owner-actions";

export function WishesScreen({
  token,
  initialPage,
  newWishPath,
}: {
  token: string;
  initialPage: WishesPage;
  newWishPath: string;
}) {
  const wishes = useWishes(token, initialPage);
  const { refresh } = wishes;
  const { items: uploads, uploadOpen, discard } = useUploads();
  const now = useNow();
  const attachment = useViewedAttachment(wishes.items);

  const publishedIds = new Set(wishes.items.map((wish) => wish.id));
  const attachments = uploads.filter((upload) => upload.payload.wish);
  const drafts = attachments.filter(
    (upload) => !publishedIds.has(upload.payload.wish!.id),
  );
  // Opublikowany wpis nie przyjmie już pliku, który się nie udał: nie ma też
  // karty, na której gość mógłby go usunąć.
  const obsolete = attachments
    .filter(
      (upload) =>
        (upload.status === "rejected" || upload.status === "failed") &&
        publishedIds.has(upload.payload.wish!.id),
    )
    .map((upload) => upload.id)
    .join();
  useEffect(() => {
    if (obsolete) obsolete.split(",").forEach(discard);
  }, [obsolete, discard]);
  // Gdy załącznik dotrze, wpis jest już opublikowany — odświeżamy listę od razu.
  const finishedAttachments = attachments.filter(
    (upload) => upload.status === "done",
  ).length;
  useEffect(() => {
    if (finishedAttachments > 0) void refresh();
  }, [finishedAttachments, refresh]);
  const pendingDrafts = drafts.filter((upload) => upload.status !== "done");

  const writeButton = uploadOpen && (
    <Button asChild size="lg" className="w-full">
      <Link href={newWishPath}>
        <PenLine aria-hidden />
        Wpisz życzenia
      </Link>
    </Button>
  );

  let content: React.ReactNode;
  if (wishes.status === "loading") {
    content = (
      <div
        role="status"
        aria-busy="true"
        aria-label="Ładowanie księgi gości"
        className="flex flex-col gap-3"
      >
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-32 rounded-lg" />
        ))}
      </div>
    );
  } else if (wishes.status === "error") {
    content = (
      <LoadError
        title="Nie udało się wczytać księgi gości"
        message={wishes.error}
        onRetry={() => void wishes.retry()}
      />
    );
  } else if (wishes.items.length === 0 && pendingDrafts.length === 0) {
    content = (
      <Empty className="flex-none border border-dashed">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BookHeart aria-hidden />
          </EmptyMedia>
          <EmptyTitle>Nikt jeszcze nie wpisał życzeń</EmptyTitle>
          {uploadOpen && (
            <EmptyDescription>
              Bądź pierwszy — zostaw kilka słów dla gospodarzy.
            </EmptyDescription>
          )}
        </EmptyHeader>
      </Empty>
    );
  } else {
    content = (
      <div className="flex flex-col gap-3">
        {pendingDrafts.map((upload) => (
          <DraftWishCard
            key={upload.id}
            token={token}
            upload={upload}
            onResolved={refresh}
          />
        ))}
        <ul aria-label="Wpisy w księdze gości" className="flex flex-col gap-3">
          {wishes.items.map((wish) => (
            <li key={wish.id}>
              <WishCard
                wish={wish}
                onOpenAttachment={() => attachment.open(wish.id)}
              >
                <WishOwnerActions
                  wish={wish}
                  now={now}
                  onEdit={(body) => wishes.editWish(wish.id, body)}
                  onDelete={() => wishes.removeWish(wish.id)}
                />
              </WishCard>
            </li>
          ))}
        </ul>
        {wishes.nextCursor && (
          <Button
            variant="outline"
            onClick={() => void wishes.loadMore()}
            disabled={wishes.loadingMore}
          >
            {wishes.loadingMore && (
              <LoaderCircle aria-hidden className="animate-spin" />
            )}
            Pokaż starsze wpisy
          </Button>
        )}
        {wishes.error && !wishes.loadingMore && (
          <InlineLoadError
            message={wishes.error}
            onRetry={() => void wishes.retry()}
          />
        )}
      </div>
    );
  }

  return (
    <>
      <StatusNotice>{attachment.notice}</StatusNotice>
      {content}
      {writeButton && (
        <div className="sticky bottom-0 -mx-6 mt-auto border-t bg-background px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {writeButton}
        </div>
      )}
      {attachment.viewed && (
        <AttachmentViewer
          attachment={attachment.viewed}
          onClose={attachment.close}
          onRetry={refresh}
        />
      )}
    </>
  );
}
