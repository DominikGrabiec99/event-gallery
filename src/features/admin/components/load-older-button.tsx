"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

export function LoadOlderButton({ href }: { href: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      className="self-center"
      disabled={pending}
      onClick={() =>
        startTransition(() => router.replace(href, { scroll: false }))
      }
    >
      {pending && <LoaderCircle aria-hidden className="animate-spin" />}
      {pending ? "Wczytywanie…" : "Pokaż starsze"}
    </Button>
  );
}
