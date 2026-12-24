"use client";

import { useEffect, useState } from "react";
import { StatusNotice } from "@/components/ui/status-notice";
import { staleLinkMessage } from "../messages";
import { MAX_AGE_MS } from "../restore";
import { createIdbUploadStore } from "../store";
import { createUploadVault } from "../vault";

/** Na nieaktualnym linku: ile plików czeka, aż gość otworzy nowy. */
export function StaleLinkUploads({ token }: { token: string }) {
  const [waiting, setWaiting] = useState({ safe: 0, unsaved: 0 });
  useEffect(() => {
    const vault = createUploadVault(createIdbUploadStore());
    void (async () => {
      // Tu nie działa kolejka, która sprząta przy starcie (usunięte wydarzenie
      // nie ma innej strony). Starszych plików nie obiecujemy wysłać.
      const cutoff = Date.now() - MAX_AGE_MS;
      vault.sweep(cutoff);
      const records = (await vault.list())?.records.filter(
        (record) =>
          record.token === token &&
          record.state === "waiting" &&
          record.createdAt >= cutoff,
      );
      if (!records) return;
      const safe = await Promise.all(
        records.map(
          async (record) => !!record.sent || (await vault.isStored(record)),
        ),
      );
      const count = safe.filter(Boolean).length;
      setWaiting({ safe: count, unsaved: records.length - count });
    })();
  }, [token]);
  return (
    <StatusNotice>
      {waiting.safe + waiting.unsaved > 0 &&
        staleLinkMessage(waiting.safe, waiting.unsaved)}
    </StatusNotice>
  );
}
