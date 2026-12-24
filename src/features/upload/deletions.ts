/**
 * Usuwanie z serwera pliku, z którego gość zrezygnował, zanim wysyłka została
 * potwierdzona (oryginał mógł już dotrzeć). Gdy się nie uda, czeka w śladzie
 * w telefonie i jest ponawiane.
 */
import { deleteGalleryItem } from "@/features/gallery/api-client";
import { ApiClientError } from "@/lib/api/client";
import type { PendingDeletion } from "@/lib/validation/upload-record";
import type { UploadVault } from "./vault";

export function createServerDeletions({
  eventId,
  token,
  vault,
  send = deleteGalleryItem,
}: {
  eventId: string;
  /** Bieżący link: ten sprzed zmiany już by nie zadziałał. */
  token: string;
  vault: Pick<UploadVault, "list" | "remove" | "forgetDeletion">;
  send?: typeof deleteGalleryItem;
}) {
  async function execute(id: string, { mediaId, guestId }: PendingDeletion) {
    try {
      await send(token, mediaId, guestId);
    } catch (error) {
      // Tylko „nie ma takiego pliku” to sukces; inne 404 dotyczy linku.
      const gone =
        error instanceof ApiClientError && error.code === "MEDIA_NOT_FOUND";
      if (!gone) return;
    }
    vault.forgetDeletion(id);
  }

  return {
    /** Usuwa z telefonu; `file` = serwer mógł już dostać ten plik. */
    remove(id: string, file?: Omit<PendingDeletion, "eventId">): void {
      if (!file) return vault.remove([id]);
      const deletion = { eventId, ...file };
      vault.remove([id], { [id]: deletion });
      void execute(id, deletion);
    },
    /** Zaległe usunięcia tego wydarzenia. */
    async flush(): Promise<void> {
      const stored = await vault.list();
      for (const { id, ...deletion } of stored?.deletions ?? []) {
        if (deletion.eventId === eventId) await execute(id, deletion);
      }
    },
  };
}
