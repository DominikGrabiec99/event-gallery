/** Wspólny układ stron gościa: wąska kolumna pod telefon. */
export function GuestPage({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-6 pt-7 pb-6">
      {children}
    </main>
  );
}

export function InvalidLinkView() {
  return (
    <GuestPage>
      <div className="my-auto flex flex-col gap-4">
        <h1 className="font-display text-4xl leading-tight">
          Ten link jest nieaktualny
        </h1>
        <p className="leading-relaxed text-muted-foreground">
          Możliwe, że organizator wygenerował nowy link. Poproś go o aktualny
          kod QR albo link do galerii.
        </p>
      </div>
    </GuestPage>
  );
}
