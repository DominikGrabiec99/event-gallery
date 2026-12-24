"use client";

import { useRouter } from "next/navigation";
import { AttachmentViewer } from "@/features/wishes/components/attachment-viewer";
import { WishCard } from "@/features/wishes/components/wish-card";
import { keepWishUrls } from "@/features/wishes/keep-urls";
import { useViewedAttachment } from "@/features/wishes/use-viewed-attachment";
import { useStableUrls } from "@/lib/hooks/use-stable-urls";
import type { FeedPage } from "@/lib/validation/feed";
import type {
  ModerationAction,
  ModerationStatus,
} from "@/lib/validation/moderation";
import type { WishItem } from "@/lib/validation/wishes";
import { moderateWishAction } from "../actions";
import { callAction } from "../call-action";
import { DONE_LABELS, moderationPath } from "../labels";
import { useModeration } from "../use-moderation";
import { ModerationBody } from "./moderation-body";
import { ModerationButtons } from "./moderation-buttons";

export function WishModeration({
  eventId,
  status,
  page,
}: {
  eventId: string;
  status: ModerationStatus;
  page: FeedPage<WishItem>;
}) {
  const router = useRouter();
  const items = useStableUrls(page, keepWishUrls);
  const attachment = useViewedAttachment(items);
  const moderation = useModeration(attachment.viewed !== null);

  const moderate = (wishId: string, action: ModerationAction) =>
    moderation.act(async () => {
      await callAction(() => moderateWishAction({ eventId, wishId, action }));
    }, `${DONE_LABELS[action]} wpis.`);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
      <ModerationBody
        status={status}
        notice={attachment.notice ?? moderation.done}
        isEmpty={items.length === 0}
        olderHref={
          page.nextCursor &&
          moderationPath(eventId, {
            type: "wishes",
            status,
            cursor: page.nextCursor,
          })
        }
      >
        <ul aria-label="Wpisy do moderacji" className="flex flex-col gap-3">
          {items.map((wish) => (
            <li key={wish.id}>
              <WishCard
                className="border bg-background"
                wish={wish}
                onOpenAttachment={() => attachment.open(wish.id)}
              >
                <ModerationButtons
                  status={status}
                  disabled={moderation.running}
                  confirm={{
                    title: "Usunąć wpis?",
                    description: wish.attachment
                      ? "Wpis i jego załącznik (1 plik) znikną z księgi i z dysku. Tego nie da się cofnąć."
                      : "Wpis (bez załączników) zniknie z księgi. Tego nie da się cofnąć.",
                    label: "Usuń wpis",
                  }}
                  onAction={(action) => moderate(wish.id, action)}
                />
              </WishCard>
            </li>
          ))}
        </ul>
      </ModerationBody>
      {attachment.viewed && (
        <AttachmentViewer
          attachment={attachment.viewed}
          onClose={attachment.close}
          onRetry={() => router.refresh()}
        />
      )}
    </div>
  );
}
