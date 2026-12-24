"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { FieldError, FormError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { Button } from "@/components/ui/button";
import { isPending } from "@/features/upload/queue";
import { useUploads } from "@/features/upload/upload-context";
import { ApiClientError, errorMessage } from "@/lib/api/client";
import { useClientValue } from "@/lib/hooks/use-client-value";
import type { EventRecord } from "@/lib/db/schema";
import { cn } from "@/lib/utils/cn";
import { accessRequestSchema } from "@/lib/validation/password";
import { requestEventAccess } from "../api-client";
import { guestGalleryLabel } from "../labels";
import { GuestPage } from "./guest-page";
import { PrivacyLink } from "./privacy-link";

type Problem = { message: string; atField?: boolean; offline?: boolean };

/** Ekran hasła w miejscu każdej strony gościa; adres zostaje bez zmian. */
export function PasswordGate({
  token,
  name,
  type,
  privacyHref,
}: {
  token: string;
  name: string;
  type: EventRecord["type"];
  privacyHref: string;
}) {
  const router = useRouter();
  const { items, unlock } = useUploads();
  // Niekontrolowane: tekst wpisany przed wczytaniem JS nie ginie.
  const input = useRef<HTMLInputElement>(null);
  const hydrated = useClientValue(() => true, false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = sending || refreshing;
  const fieldError = problem?.atField ? [problem.message] : undefined;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = accessRequestSchema.safeParse({
      password: input.current!.value,
    });
    if (!parsed.success) {
      setProblem({ message: parsed.error.issues[0].message, atField: true });
      return;
    }
    setSending(true);
    setProblem(null);
    try {
      await requestEventAccess(token, parsed.data.password);
      unlock();
      startRefresh(() => router.refresh());
    } catch (error) {
      const api = error instanceof ApiClientError ? error : null;
      // Link w międzyczasie się zmienił — serwer pokaże właściwy widok.
      if (api?.status === 404) startRefresh(() => router.refresh());
      setProblem({
        message: errorMessage(error, "Nie udało się sprawdzić hasła."),
        atField: api?.code === "WRONG_PASSWORD",
        offline: api?.status === 0,
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <GuestPage>
      <header className="flex flex-col gap-1.5">
        <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          {guestGalleryLabel(type)}
        </p>
        <h1 className="font-display text-[2.75rem] leading-[1.05] tracking-tight break-words">
          {name}
        </h1>
      </header>
      <p className="leading-relaxed text-foreground/85">
        To wydarzenie jest chronione hasłem. Wpisz hasło od organizatora.
      </p>

      {/*
        Przed wczytaniem JS formularz nie może wysłać hasła: przycisk jest
        nieaktywny (blokuje też Enter), pole nie ma `name`, a `method="post"`
        nie dopisuje niczego do adresu.
      */}
      <form
        method="post"
        onSubmit={submit}
        noValidate
        className="flex flex-1 flex-col gap-5"
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="event-password">Hasło</Label>
          <PasswordInput
            id="event-password"
            ref={input}
            autoComplete="current-password"
            aria-invalid={Boolean(fieldError)}
            aria-describedby={fieldError ? "event-password-error" : undefined}
          />
          <FieldError
            id="event-password-error"
            role="alert"
            errors={fieldError}
          />
        </div>
        <div className="mt-auto flex flex-col gap-3">
          {items.some(isPending) && (
            <p className="text-sm text-muted-foreground">
              Wybrane pliki czekają — wyślemy je po wpisaniu hasła.
            </p>
          )}
          <FormError>{!problem?.atField && problem?.message}</FormError>
          <noscript>
            <p className="text-sm text-destructive">
              Włącz obsługę JavaScriptu w przeglądarce, żeby wejść.
            </p>
          </noscript>
          <Button
            type="submit"
            size="lg"
            variant={hydrated ? "default" : "secondary"}
            className={cn(!hydrated && "disabled:opacity-100")}
            disabled={!hydrated || busy}
          >
            {(!hydrated && "Wczytywanie…") ||
              (busy && "Sprawdzanie…") ||
              (problem?.offline && "Spróbuj ponownie") ||
              "Wejdź"}
          </Button>
        </div>
      </form>
      <PrivacyLink href={privacyHref} />
    </GuestPage>
  );
}
