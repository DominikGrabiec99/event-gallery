"use client";

import { useEffect } from "react";
import { useUploads } from "../upload-context";

/**
 * Pojawia się razem z treścią, do której gość ma dostęp (np. po wpisaniu
 * hasła), i wznawia wstrzymane wysyłki. Nie działa w pętli: ponowne 401 nie
 * montuje go od nowa.
 */
export function ResumeUploads() {
  const { resume } = useUploads();
  useEffect(() => resume(), [resume]);
  return null;
}
