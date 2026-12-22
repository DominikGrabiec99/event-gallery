import { apiFetch, apiPostJson } from "@/lib/api/client";
import { GUEST_ID_HEADER } from "@/lib/guest/identity";
import type { GalleryFilter, GalleryPage } from "@/lib/validation/gallery";

export function fetchGalleryPage(
  token: string,
  params: {
    filter: GalleryFilter;
    guestId: string;
    cursor?: string;
    since?: number;
  },
): Promise<GalleryPage> {
  const search = new URLSearchParams({ filter: params.filter });
  if (params.cursor) search.set("cursor", params.cursor);
  if (params.since !== undefined) search.set("since", String(params.since));
  // guestId w nagłówku, nie w adresie: nie trafia do logów i historii.
  return apiFetch(`/api/e/${token}/media?${search}`, {
    headers: { [GUEST_ID_HEADER]: params.guestId },
    fallbackMessage: "Nie udało się wczytać galerii.",
  });
}

export function deleteGalleryItem(
  token: string,
  mediaId: string,
  guestId: string,
) {
  return apiPostJson<void>(
    `/api/e/${token}/media/${mediaId}`,
    { guestId },
    {
      method: "DELETE",
      fallbackMessage: "Nie udało się usunąć pliku. Spróbuj ponownie.",
    },
  );
}
