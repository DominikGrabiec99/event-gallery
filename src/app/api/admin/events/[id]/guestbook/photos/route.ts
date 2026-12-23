import { readPrintBook } from "@/features/export/book";
import { bookAttachments } from "@/features/export/book-attachments";
import { exportRoute } from "@/features/export/server";
import { getDb } from "@/lib/db/client";
import { getStorage } from "@/lib/storage";

/** Świeże linki do zdjęć księgi (ponowienie na stronie druku). */
export const GET = exportRoute(async (event) => {
  const { entries, stamp } = await readPrintBook(getDb(), getStorage(), event);
  return Response.json({ photos: bookAttachments(entries), stamp });
});
