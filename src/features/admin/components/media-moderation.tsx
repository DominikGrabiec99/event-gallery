"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MediaViewer } from "@/features/gallery/components/media-viewer";
import { SelectionToolbar } from "@/features/gallery/components/selection-toolbar";
import { VirtualGrid } from "@/features/gallery/components/virtual-grid";
import { useSelection } from "@/features/gallery/selection";
import { useViewerFallback } from "@/features/gallery/use-viewer-fallback";
import { chunk } from "@/lib/async/collections";
import { formatFileCount } from "@/lib/format/plural";
import { keepMediaUrls } from "@/lib/hooks/feed-state";
import { useStableUrls } from "@/lib/hooks/use-stable-urls";
import { ID_LIST_MAX } from "@/lib/validation/common";
import type { FeedPage } from "@/lib/validation/feed";
import type { GalleryItem } from "@/lib/validation/gallery";
import type {
  ModerationAction,
  ModerationStatus,
} from "@/lib/validation/moderation";
import { moderateMediaAction } from "../actions";
import { callAction } from "../call-action";
import { DONE_LABELS, moderationPath } from "../labels";
import { useModeration } from "../use-moderation";
import { ModerationBody } from "./moderation-body";
import { ModerationButtons } from "./moderation-buttons";

const confirmDelete = (count: number) => ({
  title: `Usunąć ${formatFileCount(count)}?`,
  description:
    "Pliki znikną z galerii i z dysku. Tego nie da się cofnąć. Jeśli chcesz je tylko schować przed gośćmi, użyj „Ukryj”.",
  label: `Usuń ${formatFileCount(count)}`,
});

export function MediaModeration({
  eventId,
  status,
  page,
}: {
  eventId: string;
  status: ModerationStatus;
  page: FeedPage<GalleryItem>;
}) {
  const router = useRouter();
  const items = useStableUrls(page, keepMediaUrls);
  const selection = useSelection();
  const selected = items.filter((item) => selection.ids.has(item.id));
  const [viewerId, setViewerId] = useState<string | null>(null);
  const viewerIndex = items.findIndex((item) => item.id === viewerId);
  const fallback = useViewerFallback(items, viewerId, setViewerId);
  const moderation = useModeration(selection.active || viewerIndex >= 0);

  async function moderate(mediaIds: string[], action: ModerationAction) {
    await moderation.act(
      async () => {
        for (const part of chunk(mediaIds, ID_LIST_MAX)) {
          await callAction(() =>
            moderateMediaAction({ eventId, mediaIds: part, action }),
          );
        }
      },
      `${DONE_LABELS[action]}: ${formatFileCount(mediaIds.length)}.`,
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {(items.length > 0 || selection.active) && (
        <SelectionToolbar
          active={selection.active}
          allSelected={selected.length === items.length}
          loadedCount={items.length}
          hasMore={page.nextCursor !== null}
          moreHint="Użyj „Pokaż starsze”, żeby wczytać więcej."
          onEnter={selection.enter}
          onExit={selection.exit}
          onSelectAll={() => selection.selectAll(items.map((item) => item.id))}
          onClear={selection.clear}
        />
      )}
      <ModerationBody
        status={status}
        notice={fallback.notice ?? moderation.done}
        isEmpty={items.length === 0}
        olderHref={
          page.nextCursor &&
          moderationPath(eventId, {
            type: "media",
            status,
            cursor: page.nextCursor,
          })
        }
      >
        <VirtualGrid
          items={items}
          selectedIds={selection.active ? selection.ids : undefined}
          onActivate={selection.active ? selection.toggle : setViewerId}
          onNearEnd={() => {}}
          showStatus={false}
        />
      </ModerationBody>
      {selection.active && (
        <div className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-2 border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:mx-0 sm:rounded-t-lg sm:border">
          <p className="text-center text-sm font-medium" aria-live="polite">
            Zaznaczono {selected.length}
          </p>
          <ModerationButtons
            status={status}
            placement="bar"
            disabled={selected.length === 0 || moderation.running}
            confirm={confirmDelete(selected.length)}
            onAction={async (action) => {
              await moderate(
                selected.map((item) => item.id),
                action,
              );
              selection.exit();
            }}
          />
        </div>
      )}
      {viewerIndex >= 0 && (
        <MediaViewer
          items={items}
          index={viewerIndex}
          hasMore={page.nextCursor !== null}
          onNavigate={(index) => setViewerId(items[index].id)}
          onClose={() => setViewerId(null)}
          onRetry={() => router.refresh()}
          notice={fallback.notice}
          renderActions={(item) => (
            <ModerationButtons
              key={item.id}
              status={status}
              placement="viewer"
              disabled={moderation.running}
              confirm={confirmDelete(1)}
              onAction={(action) =>
                fallback.expectRemoval(item.id, () =>
                  moderate([item.id], action),
                )
              }
            />
          )}
        />
      )}
    </div>
  );
}
