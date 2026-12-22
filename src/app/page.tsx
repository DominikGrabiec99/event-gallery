export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6 py-12">
      <h1 className="font-display text-5xl leading-none font-normal">
        Galeria wydarzenia
      </h1>
      <p className="text-base leading-relaxed text-muted-foreground">
        Aby dodać zdjęcia, filmy lub życzenia, zeskanuj kod QR z zaproszenia
        albo ze stołu i otwórz link od organizatora.
      </p>
    </main>
  );
}
