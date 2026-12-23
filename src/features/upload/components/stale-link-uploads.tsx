"use client";

import { useEffect, useState } from "react";
import { StatusNotice } from "@/components/ui/status-notice";
import { staleLinkMessage } from "../messages";
import { createIdbUploadStore } from "../store";
import { createUploadVault } from "../vault";

/** Na nieaktualnym linku: ile plików czeka, aż gość otworzy nowy. */
export function StaleLinkUploads({ token }: { token: string }) {
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    const vault = createUploadVault(createIdbUploadStore());
    void vault.list().then((records) => {
      setWaiting(
        records.filter(
          (record) =>
            record.token === token &&
            (record.state === "waiting" || record.state === "manual"),
        ).length,
      );
    });
  }, [token]);
  return (
    <StatusNotice>{waiting > 0 && staleLinkMessage(waiting)}</StatusNotice>
  );
}
