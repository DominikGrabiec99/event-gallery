import { cn } from "@/lib/utils/cn";

/** Wspólny układ stron gościa: wąska kolumna pod telefon. */
export function GuestPage({
  children,
  wide = false,
}: {
  children: React.ReactNode;
  /** Szerszy układ na komputerze (galeria). */
  wide?: boolean;
}) {
  return (
    <main
      className={cn(
        "mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-6 pt-7 pb-6",
        wide && "px-3 sm:max-w-6xl sm:px-8",
      )}
    >
      {children}
    </main>
  );
}

export function InvalidLinkView({ children }: { children?: React.ReactNode }) {
  return (
    <GuestPage>
      <div className="my-auto flex flex-col gap-4">
        <h1 className="font-display text-4xl leading-tight">
          Ten link jest nieaktualny
        </h1>
        <p className="leading-relaxed text-muted-foreground">
          Organizator mógł zmienić link albo usunąć wydarzenie. Jeśli zmienił
          link, poproś go o aktualny kod QR albo link do galerii.
        </p>
        {children}
      </div>
    </GuestPage>
  );
}
