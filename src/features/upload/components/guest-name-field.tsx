"use client";

import { useState, useSyncExternalStore } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  GUEST_NAME_MAX_LENGTH,
  getGuestName,
  setGuestName,
} from "@/lib/guest/identity";

const noopSubscribe = () => () => {};

export function GuestNameField() {
  // Zapisane imię czytamy dopiero w przeglądarce (na serwerze: pusty napis).
  const storedName = useSyncExternalStore(
    noopSubscribe,
    getGuestName,
    () => "",
  );
  const [editedName, setEditedName] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="guest-name">
        Jak masz na imię?{" "}
        <span className="font-normal text-muted-foreground">(opcjonalnie)</span>
      </Label>
      <Input
        id="guest-name"
        value={editedName ?? storedName}
        maxLength={GUEST_NAME_MAX_LENGTH}
        autoComplete="given-name"
        placeholder="np. Ania"
        onChange={(event) => {
          setEditedName(event.target.value);
          setGuestName(event.target.value);
        }}
      />
    </div>
  );
}
