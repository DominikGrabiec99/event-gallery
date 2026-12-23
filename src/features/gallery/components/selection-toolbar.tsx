"use client";

import { SquareCheck } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/** Wejście w tryb zaznaczania i jego sterowanie; Esc wychodzi. */
export function SelectionToolbar({
  active,
  allSelected,
  loadedCount,
  hasMore,
  onEnter,
  onExit,
  onSelectAll,
  onClear,
  moreHint = "Przewiń niżej, żeby wczytać więcej.",
}: {
  active: boolean;
  allSelected: boolean;
  loadedCount: number;
  hasMore: boolean;
  onEnter(): void;
  onExit(): void;
  onSelectAll(): void;
  onClear(): void;
  /** Jak wczytać resztę, gdy `hasMore`. */
  moreHint?: string;
}) {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape zużyty przez otwarte okno (pobieranie) nie wychodzi z trybu.
      if (event.key === "Escape" && !event.defaultPrevented) onExit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, onExit]);

  if (!active) {
    return (
      <Button variant="outline" className="self-end" onClick={onEnter}>
        <SquareCheck aria-hidden />
        Zaznacz
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-between gap-2">
        <Button variant="ghost" onClick={onExit}>
          Anuluj
        </Button>
        <Button variant="outline" onClick={allSelected ? onClear : onSelectAll}>
          {allSelected
            ? "Odznacz wszystkie"
            : `Zaznacz wszystkie (${loadedCount})`}
        </Button>
      </div>
      {hasMore && (
        <p className="text-sm text-muted-foreground">
          Zaznaczysz tylko wczytane pliki. {moreHint}
        </p>
      )}
    </div>
  );
}
