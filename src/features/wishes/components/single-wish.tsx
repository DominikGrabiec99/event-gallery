"use client";

import { useState } from "react";
import { FormError } from "@/components/ui/field-error";
import { StatusNotice } from "@/components/ui/status-notice";
import { ApiClientError } from "@/lib/api/client";
import { useAsyncAction } from "@/lib/hooks/use-async-action";
import { useVisibleInterval } from "@/lib/hooks/use-visible-interval";
import type { WishItem } from "@/lib/validation/wishes";
import { fetchWish } from "../api-client";
import { WishCard } from "./wish-card";

/** Po tym czasie bierzemy świeży wpis (presigned URL działa min. 1 h). */
const LINKS_MAX_AGE_MS = 45 * 60 * 1000;
/** Ukryty, usunięty albo księga wyłączona. */
const GONE_CODES = ["WISH_NOT_FOUND", "GUESTBOOK_DISABLED", "EVENT_NOT_FOUND"];

/**
 * Wpis pod własnym adresem. Świeże linki do załącznika bierze sam z API, bez
 * `router.refresh()`, który kasowałby kolejkę wysyłania.
 */
export function SingleWish({
  token,
  initialWish,
  timeLabel,
}: {
  token: string;
  initialWish: WishItem;
  timeLabel: string;
}) {
  const [held, setHeld] = useState(() => ({
    wish: initialWish as WishItem | null,
    loadedAt: Date.now(),
  }));
  const { busy, error, run } = useAsyncAction();

  async function refresh() {
    await run(async () => {
      try {
        const wish = await fetchWish(token, initialWish.id);
        setHeld({ wish, loadedAt: Date.now() });
      } catch (failure) {
        const gone =
          failure instanceof ApiClientError &&
          GONE_CODES.includes(failure.code ?? "");
        if (!gone) throw failure;
        setHeld({ wish: null, loadedAt: Date.now() });
      }
    });
  }

  // Po powrocie do karty (i w otwartej) po dłuższym czasie.
  useVisibleInterval(() => {
    const stale = Date.now() - held.loadedAt >= LINKS_MAX_AGE_MS;
    if (held.wish && stale && !busy) void refresh();
  });

  return (
    <>
      <StatusNotice>
        {!held.wish && "Ten wpis nie jest już dostępny"}
      </StatusNotice>
      {held.wish && (
        <WishCard
          wish={held.wish}
          timeLabel={timeLabel}
          onRetryAttachment={refresh}
        />
      )}
      {/* Ponawia przycisk w karcie, więc tu sam powód. */}
      <FormError>{!busy && error}</FormError>
    </>
  );
}
