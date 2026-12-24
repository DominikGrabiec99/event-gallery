# Event Gallery — CLAUDE.md

Aplikacja webowa do zbierania zdjęć i filmów od gości wydarzeń (pierwsze użycie: wesele, czerwiec 2028).
Gość skanuje kod QR → wrzuca zdjęcia/filmy bez logowania → wszyscy widzą je od razu w galerii i mogą je pobrać.
Goście mogą też zostawić wpis w księdze gości (tekst + opcjonalnie zdjęcie lub film).
Aplikacja jest wielokrotnego użytku: admin tworzy wiele wydarzeń, każde ma własny link z tokenem i kod QR.

Szczegółowy plan, model danych i fazy: `docs/PLAN.md`. Czytaj go przed każdą nową funkcjonalnością.

Wersja Next.js (16.5) jest nowsza niż dane treningowe modeli — zasady z `AGENTS.md` obowiązują: przed pisaniem kodu sprawdzaj dokumentację w `node_modules/next/dist/docs/`.

## Stack

- Next.js 16 (App Router) + TypeScript (strict) + React 19
- Cache Components wyłączone (zawieszają renderowanie na runtime Workers) — nie włączaj `cacheComponents` / `"use cache"`
- Hosting: Cloudflare Workers przez `@opennextjs/cloudflare`
- Pliki: Cloudflare R2 (upload bezpośrednio z przeglądarki przez presigned URL)
- Baza: Cloudflare D1 (SQLite) + Drizzle ORM, migracje w `drizzle/`
- Walidacja: Zod (współdzielone schematy klient/serwer)
- Style: Tailwind CSS z tokenami z `src/styles/tokens.css`
- Komponenty UI: shadcn/ui (styl new-york, Radix) w `src/components/ui`, ikony `lucide-react`, klasy łączone przez `cn()` z `src/lib/utils/cn.ts`
- Testy: Vitest (unit), Playwright (e2e, profile mobilne iPhone + Pixel)
- Jakość: Knip (nieużywane pliki, eksporty, typy i zależności), jscpd (duplikaty kodu)
- Admin chroniony przez Cloudflare Access (ścieżki `/admin*` i `/api/admin*`)

## Komendy

```bash
npm run dev            # next dev (bindings przez initOpenNextCloudflareForDev)
npm run preview        # opennextjs-cloudflare build + podgląd na lokalnym runtime Workers
npm run lint           # eslint
npm run typecheck      # tsc --noEmit
npm run test           # vitest
npm run test:e2e       # playwright
npm run test:e2e:r2    # e2e na atrapie R2 (najpierw npx opennextjs-cloudflare build)
npm run db:generate    # drizzle-kit generate
npm run db:migrate:local
npm run cf-typegen     # po zmianie wrangler.jsonc: regeneruje cloudflare-env.d.ts
npm run format         # prettier
npm run knip           # nieużywany kod i zależności
npm run dupes          # duplikaty kodu (jscpd)
npm run check          # lint + typecheck + test + knip + dupes
```

Zadanie jest skończone dopiero, gdy `npm run check` przechodzi bez błędów.

## Środowisko: najpierw lokalnie, Cloudflare na końcu

- Cała aplikacja powstaje i działa lokalnie, bez konta Cloudflare: D1 i R2 są emulowane przez Wranglera (`.wrangler/`), `database_id` w `wrangler.jsonc` to placeholder.
- Dostęp do plików wyłącznie przez `StorageAdapter` z `src/lib/storage`:
  - `LocalStorageAdapter` (dev/test): upload i download przez lokalne endpointy `/api/dev-storage/*` zapisujące do lokalnego bindingu R2,
  - `R2PresignedStorageAdapter` (prod): presigned PUT/GET do R2.
    Wybór adaptera po zmiennej `STORAGE_DRIVER` (`local` | `r2`). Żaden inny kod nie importuje R2 ani presignu bezpośrednio.
- Zmienne środowiska czytaj tylko przez `src/lib/cloudflare/config.ts`. Brak albo literówka zamyka dostęp, nigdy nie włącza trybu lokalnego. `APP_ENV=local` i `STORAGE_DRIVER=local` występują wyłącznie w `.dev.vars` (wzór: `.dev.vars.example`), nigdy w `wrangler.jsonc`.
- Endpointy `/api/dev-storage/*` działają tylko przy `APP_ENV=local`, `STORAGE_DRIVER=local` i lokalnym adresie.
- Admin lokalnie bez Cloudflare Access (`ADMIN_DEV_BYPASS=1`, tylko przy `APP_ENV=local` i lokalnym adresie); w produkcji `requireAdmin()` sprawdza podpis tokenu Access.
- Produkcja to wyłącznie `env.production` w `wrangler.jsonc` (`--env production`); główny poziom służy do pracy lokalnej. Wdrożenie: `docs/DEPLOY.md`.

## Struktura

```
src/
  app/
    e/[eventRef]/            # strony gościa (eventRef = "<slug>-<token>")
      page.tsx               # start
      upload/page.tsx
      gallery/page.tsx       # galeria; podgląd pliku jako dialog `?m=<mediaId>`
      wishes/page.tsx        # księga gości – lista
      wishes/new/page.tsx    # księga gości – nowy wpis
      wishes/[wishId]/page.tsx  # jeden wpis (cel kodów QR z księgi)
      privacy/page.tsx       # informacja o prywatności (dostępna przed hasłem)
    admin/                   # panel admina (Cloudflare Access)
      page.tsx               # lista wydarzeń
      events/new/page.tsx
      events/[id]/page.tsx           # przegląd + statystyki
      events/[id]/moderation/page.tsx
      events/[id]/share/page.tsx     # link, QR, druk
      events/[id]/print/page.tsx     # karteczki na stoły (@page A6)
      events/[id]/settings/page.tsx
      events/[id]/export/page.tsx    # pobranie całego wydarzenia
      events/[id]/delete/page.tsx    # trwałe usunięcie wydarzenia
      events/[id]/guestbook/print/page.tsx  # księga do druku / PDF (A5)
    api/
      e/[token]/...          # API gościa
      admin/...              # API admina
  features/
    upload/                  # kolejka (queue), wysyłka (transport), zapis w telefonie (store, vault), wznawianie (restore), miniatury
    gallery/                 # siatka, polling, zaznaczanie, viewer
    download/                # Web Share API, ZIP (client-zip)
    export/                  # eksport całego wydarzenia dla admina (paczki ZIP w przeglądarce, wpisy.txt) i księga do druku
    wishes/                  # księga gości: formularz, lista, edycja 15 min
    events/                  # tworzenie wydarzeń, tokeny, QR
    admin/                   # moderacja, statystyki, koszt; Server Actions panelu (components/: widoki)
    cron/                    # nocne sprzątanie (sweep.ts), wołane z worker.ts
  lib/
    db/                      # schema.ts, client.ts, queries/ (współdzielone zapytania; content.ts: usuwanie treści i podbijanie content_revision)
    storage/                 # StorageAdapter, LocalStorageAdapter, R2PresignedStorageAdapter, factory (wybór), klucze obiektów
    cloudflare/              # getEnv() — jedyny dostęp do bindingów; config.ts — jedyna interpretacja zmiennych środowiska
    api/                     # apiError() i wspólne helpery API
    validation/              # schematy Zod (feed.ts: wspólny kursor list galerii i księgi)
    guest/                   # guestId + guestName w localStorage
    hooks/                   # wspólne hooki (usePolledFeed + feed-state, useStableUrls, useVisibleInterval, useNow, useAsyncAction, useBeforeUnloadWarning, useEarlyInput, useReturnFocus)
    async/                   # retryWithBackoff, chunk, mapLimit
    browser/                 # triggerDownload, image.ts (wczytanie i zmniejszanie obrazu), idb.ts, local-store.ts
    format/                  # bajty, daty, slug, odmiana liczebników
  components/guest/          # wspólne komponenty ekranów gościa (GuestNameField)
  components/ui/             # komponenty shadcn/ui (button, input, card, alert-dialog…) + własne małe (field-error, confirm-dialog, status-notice)
  styles/tokens.css
  worker.ts                  # wejście Workera: OpenNext + nagłówki bezpieczeństwa + cron
drizzle/                     # migracje
docs/                        # PLAN.md, DEPLOY.md (wdrożenie krok po kroku)
tests/
  unit/                      # Vitest (*.test.ts)
  e2e/                       # Playwright (*.spec.ts)
  helpers/                   # wspólne fabryki i atrapy (MemoryBucket, db.ts: D1 w pamięci)
```

## Zasady kodu

- **Nie duplikuj kodu.** Zanim napiszesz nowy helper, hook, komponent, schemat Zod albo zapytanie do bazy, przeszukaj `src/lib`, `src/features/*` i `src/components/ui`. Reużywaj albo wydziel wspólną część; nie kopiuj z drobnymi zmianami.
- Gdy ten sam fragment pojawia się drugi raz, wydziel go od razu (do `src/lib` albo `src/components/ui`).
- **Nie zostawiaj nieużywanego kodu**: usuń nieużywane eksporty, pliki, typy i zależności. `npm run knip` musi być czysty.
- Nie wyłączaj reguł Knip/jscpd ani nie dodawaj ignorów, żeby ominąć błąd. Wyjątek tylko z komentarzem uzasadniającym, zaakceptowany przez użytkownika.
- Logika domenowa w `src/features/<obszar>`; `app/` zawiera tylko routing i składanie widoków.
- Server Components domyślnie, `"use client"` tylko tam, gdzie potrzebna interakcja.
- Każde wejście API walidowane schematem Zod z `src/lib/validation`; te same schematy na kliencie.
- Odpowiedzi błędów API: `{ error: { code: string, message: string, field?: string } }`; `message` po polsku i zrozumiały dla gościa.
- W produkcji pliki nie przechodzą przez Workera: upload i download idą bezpośrednio do/z R2 przez presigned URL (lokalnie obsługuje to `LocalStorageAdapter`).
- Klucze R2: `events/<eventId>/originals/<mediaId>.<ext>` i `events/<eventId>/thumbs/<mediaId>.jpg`.
- Załączniki księgi gości to zwykłe rekordy `media` z `wish_id`; używaj istniejącego modułu uploadu, nie twórz drugiego. Galeria zawsze filtruje `wish_id IS NULL`.
- Każda zmiana, przez którą treść znika lub zmienia się u gości (ukrycie, usunięcie, edycja), podbija `events.content_revision` w tym samym `db.batch`; inaczej otwarte galerie jej nie zauważą.
- Dostęp gościa (token i opcjonalne hasło wydarzenia) rozstrzyga wyłącznie `src/features/events/access.ts`: nowe strony `/e/*` przez `withOpenEvent` (jedyny wyjątek: `privacy`, przez `withEventNotice`, bez kontaktu i treści przed hasłem), nowe trasy `/api/e/*` przez `getApiEvent`. `password_hash` nie opuszcza tego modułu i zapisu hasła.
- Podpisane linki do plików wygasają: ich wiek licz z `issuedAt` serwera, a po błędzie pobierz świeże (galeria: odświeżenie listy, pobieranie i eksport: `createLinkSource`).
- Limity dodawania i pobierania (domyślne, zakresy) mają jedno źródło: `src/lib/validation/limits.ts`; wartości wydarzenia czytaj z `event.limits`, nie wpisuj ich na sztywno.
- Nie wołaj `router.refresh()` w tle, gdy gość może mieć niewysłane pliki: na zerwanym łączu przeładowuje stronę i kasuje kolejkę. Dane pobieraj przez `apiFetch`.
- Pola na stronach gościa działają przed wczytaniem skryptów (słabe Wi-Fi): kontrolowane pole i wybór pliku przejmują wczesną wartość przez `useEarlyInput`, a przycisk wysłania jest nieaktywny do hydratacji.
- Eksport to jedyna kopia pamiątek: panel nie może pokazać kompletu, gdy cokolwiek z zakresu nie trafiło do archiwum. Trasy `/api/admin/*` zaczynają się od `requireAdmin()`.
- Kody QR z wydrukowanej księgi prowadzą na `/e/<slug>-<token>/wishes/<wishId>`: nie zmieniaj tego adresu. W `@page` podawaj wymiary w mm dla formatów innych niż A3–A5 (Chrome nie zna A6).
- Plik gościa znika z telefonu (IndexedDB) dopiero po potwierdzonym `complete` albo decyzji gościa. Zapis w telefonie nie może opóźniać ani psuć wysyłki, a duplikaty wyklucza serwer przez `clientUploadId`.
- Treści wydarzenia nigdy nie kasuje automat, tylko organizator w panelu. Nocny cron (`src/features/cron/sweep.ts`) usuwa wyłącznie: wysyłki, które nie dotarły w całości i mają ponad 45 dni, obiekty wydarzeń z listy `deleted_events` oraz stare próby hasła; przy `CRON_MODE` innym niż `delete` tylko liczy. Usuwanie działa krokami i wyłącznie przy ustawionym `deleting_at`, zawsze w obrębie jednego `event_id`.
- Kod wywoływany z `src/worker.ts` (cron, nagłówki) nie importuje `next/*` ani `getEnv()`.
- Nowe źródło plików, skryptów albo połączeń wymaga dopisania do CSP w `src/lib/http/security-headers.ts`. Testy e2e importują `test` z `tests/helpers/test.ts`, który wywraca się przy naruszeniu CSP.
- `/api/admin/*` z przeglądarki wołaj tylko przez `apiFetch` albo `fetchFile`: rozpoznają wygasłą sesję Access. Wygasła sesja przerywa eksport i nigdy nie oznacza plików jako straconych.
- Zmiana tego, co zapisujemy o gościach, wymaga poprawienia tekstu na stronie prywatności.
- Bez `any`. Typy z Drizzle (`InferSelectModel`) i z Zod (`z.infer`).
- Teksty UI po polsku, kod i nazwy po angielsku.
- Bez nowych zależności bez uzasadnienia w opisie zadania.
- Komponenty shadcn: dodawaj przez `npx shadcn@latest add <nazwa>` (`components.json` jest skonfigurowany), a gdy CLI nie ma dostępu do sieci, kopiuj źródło z repo `shadcn-ui/ui` (`apps/v4/registry/new-york-v4/ui`). Po dodaniu: rozmiary min. 44 px (`h-11`). Nieużywane eksporty w `src/components/ui` są dozwolone (wyjątek w `knip.ts`, zaakceptowany) — nie przycinaj komponentów shadcn; nieużywane całe pliki nadal usuwamy.
- Admin: mutacje przez Server Actions w `src/features/<obszar>/actions.ts`; każda zaczyna się od `await requireAdmin()` i waliduje dane Zodem. API REST (`/api/e/*`) jest dla gościa.

## UX — obowiązkowe

Każdy widok i każda akcja asynchroniczna musi mieć stany: loading, empty, error (z akcją „Spróbuj ponownie”) i success. Checklist: skill `ux-states`.

- Mobile first: projektujemy dla 390 px, potem desktop.
- Cele dotyku min. 44 px, główne przyciski 56 px na dole ekranu.
- Jedna główna akcja na ekran.
- Kontrast tekstu min. 4.5:1; prawdziwe `<button>`, `<a>`, `<label>`; `aria-label` na przyciskach z samą ikoną.
- Słaby internet na sali to główne ryzyko: upload musi mieć kolejkę, retry z backoffem i czytelne statusy.

## Design tokens

- Tło `#FFFFFF`, powierzchnia `#F2F0EC`, ramki `#D6D3CC`, tekst `#161616`, tekst drugorzędny `#5F5D58`, błąd `#A3361F`
- Akcent: `--color-accent` = `#2F4A3A` (TODO: kolor do potwierdzenia, zmieniany tylko w `tokens.css`)
- Fonty: Inter (UI, klasa `font-sans`), Instrument Serif (tylko nazwy wydarzeń i tytuły, klasa `font-display`), self-hosted przez `@fontsource` (bez pobierania z Google przy buildzie)
- Tokeny mają nazwy shadcn: `primary` = kolor marki (zieleń), `secondary`/`accent` = powierzchnia `#F2F0EC`, `muted` = tło sekcji, `muted-foreground` = tekst drugorzędny, `destructive` = błąd, `border`, `input`, `ring`. Klasy: `bg-primary`, `text-muted-foreground`, `border-border` itd. — nie używaj surowych kolorów hex w komponentach
- Promienie: 10 / 14 / 16 px; przyciski 56 px wysokości na mobile

## Workflow agentów

1. Nowa funkcjonalność: `planner` → `implementer` → `test-writer` → `code-reviewer`.
2. Jeśli `code-reviewer` zwróci `CHANGES_REQUESTED` albo testy nie przechodzą, przekaż listę uwag do `implementer` i powtórz review. Maksymalnie 3 iteracje; potem zatrzymaj się i opisz problem użytkownikowi.
3. Drobne poprawki (literówka, jeden plik, bez logiki) rób bez agentów.
4. `test-writer` i `code-reviewer` zawsze uruchamiają `npm run knip` i `npm run dupes`. Nowe znaleziska w zmienionym kodzie to błąd blokujący.
5. Po zakończeniu fazy zaktualizuj checkboxy w `docs/PLAN.md`.

## Czego nie robić

- Nie uruchamiaj `wrangler login`, `wrangler deploy`, `git push`, migracji na zdalnej bazie ani nie usuwaj obiektów z R2 bez wyraźnej prośby.
- Nie czytaj ani nie commituj `.dev.vars` / `.env*`.
- Nie dodawaj logowania dla gości. Dostęp gościa = znajomość linku z tokenem.
- Nie zmieniaj formatu linku `/e/<slug>-<token>` (wydrukowane kody QR muszą działać).
