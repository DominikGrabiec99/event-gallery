"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field-error";

type CopyState = "idle" | "copied" | "failed";

export function CopyLinkButton({ url }: { url: string }) {
  const [state, setState] = useState<CopyState>("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button type="button" onClick={copy}>
        {state === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
        {state === "copied" ? "Skopiowano" : "Kopiuj link"}
      </Button>
      <FormError>
        {state === "failed" &&
          "Nie udało się skopiować. Zaznacz link i skopiuj go ręcznie."}
      </FormError>
    </div>
  );
}
