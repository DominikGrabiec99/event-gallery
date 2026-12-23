import { apiFetch, apiPostJson } from "@/lib/api/client";
import { GUEST_ID_HEADER } from "@/lib/guest/identity";
import type { WishesPage, WishItem } from "@/lib/validation/wishes";

const base = (token: string) => `/api/e/${token}/wishes`;

export function fetchWishesPage(
  token: string,
  params: { guestId: string; cursor?: string; since?: number },
): Promise<WishesPage> {
  const search = new URLSearchParams();
  if (params.cursor) search.set("cursor", params.cursor);
  if (params.since !== undefined) search.set("since", String(params.since));
  return apiFetch(`${base(token)}?${search}`, {
    headers: { [GUEST_ID_HEADER]: params.guestId },
    fallbackMessage: "Nie udało się wczytać księgi gości.",
  });
}

export function createWish(
  token: string,
  input: {
    guestId: string;
    guestName: string;
    body: string;
    withAttachment: boolean;
  },
) {
  return apiPostJson<{ wishId: string; status: string }>(base(token), input, {
    fallbackMessage: "Nie udało się dodać wpisu. Spróbuj ponownie.",
  });
}

export function updateWish(
  token: string,
  wishId: string,
  guestId: string,
  body: string,
) {
  return apiPostJson<{ status: WishItem["status"] }>(
    `${base(token)}/${wishId}`,
    { guestId, body },
    {
      method: "PATCH",
      fallbackMessage: "Nie udało się zapisać zmian. Spróbuj ponownie.",
    },
  );
}

export function deleteWish(token: string, wishId: string, guestId: string) {
  return apiPostJson<void>(
    `${base(token)}/${wishId}`,
    { guestId },
    {
      method: "DELETE",
      fallbackMessage: "Nie udało się usunąć wpisu. Spróbuj ponownie.",
    },
  );
}

export function publishWishWithoutAttachment(
  token: string,
  wishId: string,
  guestId: string,
) {
  return apiPostJson<void>(
    `${base(token)}/${wishId}/publish`,
    { guestId },
    { fallbackMessage: "Nie udało się opublikować wpisu. Spróbuj ponownie." },
  );
}
