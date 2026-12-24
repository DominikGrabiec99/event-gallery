# Event Gallery — plan projektu

Status: założenia zatwierdzone, design w Claude Design (9 ekranów). Termin produkcyjny: wesele, czerwiec 2028.
Kolejność: cała aplikacja lokalnie (Fazy 0–7), podpięcie Cloudflare i deploy na końcu (Faza 8). Świadomie akceptujemy, że część problemów (CORS, presign, limity Workers) wyjdzie dopiero w Fazie 8.
Pilot: mniejsze wydarzenie (np. urodziny) co najmniej 2 miesiące przed weselem, po Fazie 8.

---

## 1. Cele i zakres

### Must have (MVP)

- Admin tworzy wydarzenie → dostaje link `/e/<slug>-<token>` i kod QR (PNG + karteczki do druku).
- Gość bez logowania: opcjonalne imię → wybór wielu zdjęć/filmów → upload z postępem i retry.
- Galeria dostępna od razu: siatka miniatur, zakładki Wszystkie / Filmy / Moje, podgląd pełnoekranowy.
- Pobieranie: na telefonie przez Web Share API (zapis do Zdjęć/galerii), na komputerze ZIP zaznaczonych.
- Admin: statystyki, zajęte miejsce, moderacja (ukryj/usuń), ustawienia, zamknięcie uploadu.
- Księga gości: wpis tekstowy + opcjonalnie jedno zdjęcie lub film, lista wpisów, moderacja, eksport do PDF.

### Should have

- Akceptacja przed publikacją (opcjonalna per wydarzenie).
- Usuwanie własnych plików przez gościa.
- Paczka „całe wydarzenie” do pobrania.
- Hasło wydarzenia (opcjonalne, poza tokenem): bez niego nie da się niczego zobaczyć ani dodać.

### Out of scope (na teraz)

- Konta gości, komentarze, polubienia.
- Pokaz slajdów na żywo na sali.
- Edycja zdjęć, filtry.
- Transkodowanie wideo po stronie serwera.

---

## 2. Limity i założenia techniczne

### Limity ustawiane w panelu (osobno dla każdego wydarzenia)

Źródło: `src/lib/validation/limits.ts`. Zmiana działa od razu; istniejące pliki i wpisy zostają, a plik już przesłany przed zmianą zostaje potwierdzony.

| Pole                    | Co ogranicza                               | Domyślnie | Zakres    |
| ----------------------- | ------------------------------------------ | --------- | --------- |
| `photoMb`               | rozmiar zdjęcia (MB)                       | 30        | 1–100     |
| `videoMb`               | rozmiar filmu (MB)                         | 200       | 10–500    |
| `maxVideoSeconds`       | długość filmu (s)                          | 60        | 5–600     |
| `uploadsPerGuestHour`   | pliki od gościa na godzinę, w wydarzeniu   | 300       | 10–2000   |
| `uploadsPerNetworkHour` | pliki z jednej sieci na godzinę (≥ gościa) | 3000      | 100–10000 |
| `wishesPerGuestHour`    | wpisy od gościa na godzinę, w wydarzeniu   | 30        | 1–200     |
| `wishMaxChars`          | długość wpisu (starszy można edytować)     | 1000      | 100–2000  |
| `sharePackFiles`        | pliki w paczce „Zapisz w telefonie”        | 15        | 1–50      |
| `sharePackMb`           | rozmiar paczki „Zapisz w telefonie” (MB)   | 300       | 50–500    |
| `zipPackMb`             | rozmiar części ZIP na komputerze (MB)      | 2048      | 100–4000  |

### Stałe założenia

| Parametr        | Wartość                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------- |
| Zdjęcia         | JPEG, PNG, HEIC/HEIF, WebP                                                                    |
| Filmy           | MP4, MOV                                                                                      |
| Miniatura       | JPEG (jakość 0.8), dłuższy bok 480 px, ~30–80 KB, generowana w przeglądarce                   |
| Upload          | presigned PUT do R2, max 3 równoległe, retry z backoffem (1s, 3s, 10s, 30s)                   |
| Galeria         | polling co 15 s, paginacja kursorowa po 60 elementów                                          |
| Pobieranie      | telefon: Web Share API w paczkach; komputer: ZIP w przeglądarce (`client-zip`, bez kompresji) |
| Wpis w księdze  | max 1 załącznik (zdjęcie lub film, te same limity co w galerii); edycja/usunięcie do 15 min   |
| Linki do plików | presigned GET, ważne 1 h, z `response-content-disposition`                                    |
| Koszt docelowy  | R2: 10 GB gratis, potem ~$0.015/GB-mies.; egress darmowy                                      |

---

## 3. Architektura

```
Telefon gościa ──(1) POST /api/e/:token/uploads ─────────► Worker (Next.js)
               ◄─ presigned PUT (original + thumb) ─────────  │ D1: media(status=uploading)
               ──(2) PUT pliku ────────────────────────────► R2
               ──(3) POST /api/e/:token/uploads/:id/complete ► Worker: HEAD w R2, status=visible|pending
Galeria        ──    GET /api/e/:token/media?cursor= ───────► Worker: D1 + presigned GET
               ──    GET plików ────────────────────────────► R2 (bezpośrednio)
Admin          ──    /admin/* (Cloudflare Access) ──────────► Worker: D1 + R2
```

- Worker nigdy nie przesyła bajtów plików w produkcji, tylko podpisuje URL-e.
- Dostęp do plików wyłącznie przez interfejs `StorageAdapter` (`src/lib/storage`):
  ```ts
  interface StorageAdapter {
    createUploadTarget(
      key: string,
      opts: { mime: string; sizeBytes: number },
    ): Promise<{ url: string; headers: Record<string, string> }>;
    createDownloadUrl(
      key: string,
      opts?: { filename?: string; expiresIn?: number },
    ): Promise<string>;
    head(key: string): Promise<{ sizeBytes: number } | null>;
    delete(keys: string[]): Promise<void>;
    listKeys(prefix: string, limit: number): Promise<string[]>;
  }
  ```
  `LocalStorageAdapter` (dev/test, lokalny binding R2 przez `/api/dev-storage/*`) i `R2PresignedStorageAdapter` (prod). Wybór przez `STORAGE_DRIVER`.
- Do Fazy 8 wszystko działa lokalnie (Wrangler emuluje D1 i R2), bez konta Cloudflare.
- R2 bucket prywatny; CORS pozwala na PUT/GET/HEAD z domeny aplikacji.
- Bindings: `DB` (D1), `MEDIA` (R2); sekrety S3 do presignu (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ACCOUNT_ID`) w `.dev.vars` / Wrangler secrets.
- Presign: `aws4fetch` (lekki, działa w Workers).

---

## 4. Model danych (D1 / Drizzle)

### `events`

| kolumna           | typ          | uwagi                                                  |
| ----------------- | ------------ | ------------------------------------------------------ |
| id                | text PK      | uuid                                                   |
| slug              | text         | z nazwy, tylko kosmetyczny                             |
| token             | text unique  | 10 znaków base36, lookup po tokenie                    |
| name              | text         | wyświetlana gościom                                    |
| type              | text         | wedding / birthday / christening / corporate / other   |
| event_date        | text         | ISO date                                               |
| status            | text         | draft / active / closed                                |
| upload_closes_at  | integer null | unix ms; po tym czasie upload zablokowany              |
| allow_download    | integer      | bool, domyślnie 1                                      |
| require_approval  | integer      | bool, domyślnie 0                                      |
| show_author       | integer      | bool, domyślnie 1                                      |
| max_video_seconds | integer      | domyślnie 60                                           |
| limits            | text null    | JSON tylko z limitami różnymi od domyślnych (sekcja 2) |
| password_hash     | text null    | opcjonalne hasło wydarzenia (PBKDF2), patrz Faza 5b    |
| created_at        | integer      | unix ms                                                |
| content_revision  | integer      | rośnie, gdy z list gości coś znika lub się zmienia     |
| retention_months  | integer      | 1–36, domyślnie 6 (Faza 7b-1)                          |
| organizer_contact | text null    | e-mail albo telefon dla gości                          |
| deleting_at       | integer null | unix ms; trwa usuwanie, goście nie widzą wydarzenia    |

### `media`

| kolumna          | typ          | uwagi                                           |
| ---------------- | ------------ | ----------------------------------------------- |
| id               | text PK      | uuid                                            |
| event_id         | text FK      | index                                           |
| kind             | text         | photo / video                                   |
| status           | text         | uploading / pending / visible / hidden / failed |
| original_key     | text         | klucz R2                                        |
| thumb_key        | text null    | null gdy miniatura się nie udała                |
| mime             | text         |                                                 |
| size_bytes       | integer      |                                                 |
| width, height    | integer null |                                                 |
| duration_s       | real null    | filmy                                           |
| guest_id         | text         | uuid z localStorage gościa                      |
| guest_name       | text null    |                                                 |
| client_upload_id | text null    | unikalny z (event_id, guest_id), Faza 7a        |
| created_at       | integer      | index (event_id, created_at) do paginacji       |

### `wishes` (księga gości)

| kolumna                | typ          | uwagi                                                |
| ---------------------- | ------------ | ---------------------------------------------------- |
| id                     | text PK      | uuid                                                 |
| event_id               | text FK      | index (event_id, published_at)                       |
| guest_id               | text         | autor (uuid z localStorage)                          |
| guest_name             | text         | wymagane przy wpisie                                 |
| body                   | text         | czysty tekst (bez HTML), limit wydarzenia (max 2000) |
| status                 | text         | draft / pending / visible / hidden                   |
| created_at, updated_at | integer      |                                                      |
| published_at           | integer null | moment publikacji (kursor listy)                     |

### `password_attempts`

| kolumna      | typ     | uwagi                                              |
| ------------ | ------- | -------------------------------------------------- |
| id           | text PK | uuid                                               |
| event_id     | text FK | cascade; index (event_id, created_at)              |
| network_hash | text    | SHA-256(IP + id); index (network_hash, created_at) |
| created_at   | integer | unix ms; wpisy starsze niż 1 h są usuwane          |

Załącznik jest wskazywany od strony `media`: kolumna `media.wish_id text null` (bez osobnego `wishes.media_id`). Wpis z załącznikiem powstaje jako `draft`, a publikuje się, gdy upload załącznika się zakończy (albo gość wybierze „Opublikuj bez załącznika”). Załączniki wpisów idą tym samym flow uploadu, ale **nie pokazują się w galerii** (filtr `wish_id IS NULL`); widać je tylko w księdze. W `events` dochodzi `guestbook_enabled integer` (domyślnie 1).

Rotacja tokenu (nowy link) = update `events.token`; stare linki zwracają ekran „Link nieaktualny”.

---

## 5. API

### Gość (`/api/e/:token/...`)

| Metoda         | Ścieżka                   | Opis                                                                                                  |
| -------------- | ------------------------- | ----------------------------------------------------------------------------------------------------- |
| POST           | `/access`                 | `{ password }` → 204 + ciasteczko dostępu (bez hasła w wydarzeniu: 204 bez ciasteczka)                |
| GET            | `/`                       | dane wydarzenia do ekranu startowego (name, date, limity, uploadOpen)                                 |
| POST           | `/uploads`                | `{ mime, sizeBytes, durationS?, guestId, guestName?, clientUploadId? }`, odpowiedź w Fazie 7a         |
| POST           | `/uploads/:id/complete`   | weryfikuje obiekt w R2 (HEAD), ustawia status                                                         |
| GET            | `/media?cursor&kind&mine` | lista z presigned URL-ami miniatur i oryginałów                                                       |
| DELETE         | `/media/:id`              | tylko gdy `guestId` się zgadza                                                                        |
| POST           | `/downloads`              | `{ mediaIds (max 100) }` → linki `attachment` z nazwami + `missingIds`; 403 `DOWNLOAD_DISABLED`       |
| GET            | `/limits`                 | aktualne limity pliku i długość wpisu (`no-store`)                                                    |
| GET            | `/wishes?cursor`          | lista wpisów z presigned URL-ami załączników                                                          |
| POST           | `/wishes`                 | `{ guestId, guestName, body, withAttachment }`; z załącznikiem → `draft`, potem `/uploads` z `wishId` |
| POST           | `/wishes/:id/publish`     | publikuje szkic bez załącznika (gdy upload się nie udał)                                              |
| PATCH / DELETE | `/wishes/:id`             | tylko autor (`guestId`), do 15 min od utworzenia                                                      |

Gdy wydarzenie ma hasło, wszystkie trasy poza `/access` wymagają ciasteczka dostępu (inaczej 401 `PASSWORD_REQUIRED`); wymusza to `getApiEvent`. `/access` odpowiada też: 401 `WRONG_PASSWORD` (`field: password`), 429 `RATE_LIMITED`, 404 `EVENT_NOT_FOUND`, 400 `VALIDATION_ERROR`.

### Admin

Od Fazy 1 admin działa na **Server Actions** (`src/features/*/actions.ts`, każda z `requireAdmin()`), a nie na REST. Poniższa tabela opisuje operacje; trasy `/api/admin/*` powstaną tylko tam, gdzie będą potrzebne (np. eksport).

| Metoda         | Ścieżka                        | Opis                                        |
| -------------- | ------------------------------ | ------------------------------------------- |
| GET/POST       | `/events`                      | lista / utworzenie                          |
| GET/PATCH      | `/events/:id`                  | szczegóły + statystyki / ustawienia, status |
| POST           | `/events/:id/rotate-token`     | nowy link                                   |
| GET            | `/events/:id/media?status`     | lista do moderacji                          |
| PATCH          | `/media/:id`                   | `{ status: visible / hidden }`              |
| DELETE         | `/media/:id`                   | usuwa wiersz i oba obiekty z R2             |
| GET            | `/events/:id/wishes?status`    | wpisy do moderacji                          |
| PATCH / DELETE | `/wishes/:id`                  | ukryj / pokaż / usuń (z załącznikiem)       |
| GET            | `/events/:id/export/files`     | `?unpublished=1&cursor=` → id i rozmiary    |
| Action         | `startEventDeletionAction`     | `{ id, name }`, ustawia `deleting_at`       |
| Action         | `purgeEventStepAction`         | jedna porcja usuwania → `{ done, removed }` |
| Action         | `cleanupEventStepAction`       | jedna porcja sprzątania                     |
| POST           | `/events/:id/export/links`     | `{ mediaIds ≤100, includeUnpublished }`     |
| GET            | `/events/:id/export/wishes`    | `?unpublished=1` → `wpisy.txt`              |
| GET            | `/events/:id/guestbook/photos` | świeże linki do zdjęć księgi do druku       |
| GET            | `/events/:id/usage`            | suma bajtów, liczby, szacowany koszt        |

Błędy: `{ error: { code, message, field? } }`. Kody m.in. `GUESTBOOK_DISABLED`, `EDIT_WINDOW_CLOSED`, `EVENT_NOT_FOUND`, `UPLOAD_CLOSED`, `FILE_TOO_LARGE`, `VIDEO_TOO_LONG`, `UNSUPPORTED_TYPE`, `RATE_LIMITED`, `PASSWORD_REQUIRED`, `WRONG_PASSWORD`.

---

## 6. Ekrany (zgodnie z designem)

| #   | Ekran                    | Ścieżka                                 | Kluczowe stany                                                         |
| --- | ------------------------ | --------------------------------------- | ---------------------------------------------------------------------- |
| 1   | Start                    | `/e/[eventRef]`                         | link nieaktualny, upload zamknięty, hasło                              |
| 12  | Twoje zdjęcia i dane     | `/e/[eventRef]/privacy`                 | przed hasłem bez kontaktu                                              |
| 13  | Usuwanie wydarzenia      | `/admin/events/[id]/delete`             | stan eksportu, postęp, przerwane, błąd z ponowieniem                   |
| 2   | Wysyłanie                | `/e/[eventRef]/upload`                  | kolejka, % per plik, „czeka na sieć”, błąd z akcją, film za długi      |
| 3   | Galeria                  | `/e/[eventRef]/gallery`                 | pusta galeria, ładowanie, tryb zaznaczania, pasek „Zapisz w telefonie” |
| 4   | Podgląd                  | `/e/[eventRef]/m/[id]`                  | swipe, autor + godzina, zapis, udostępnij, usuń (własne)               |
| 5   | Galeria desktop          | ta sama ścieżka, layout responsywny     | filtry, autor, ZIP zaznaczonych, ZIP całości                           |
| 6   | Panel wydarzenia         | `/admin/events/[id]`                    | statystyki, R2 usage, ostatnio dodane, ustawienia                      |
| 8   | Księga gości – lista     | `/e/[eventRef]/wishes`                  | pusta księga, ładowanie, odtwarzanie filmu w karcie                    |
| 9   | Księga gości – nowy wpis | `/e/[eventRef]/wishes/new`              | walidacja, upload załącznika z postępem, edycja 15 min                 |
| 10  | Wpis z kodu QR           | `/e/[eventRef]/wishes/[wishId]`         | wpis niedostępny (404), hasło                                          |
| 11  | Księga do druku          | `/admin/events/[id]/guestbook/print`    | przygotowywanie zdjęć, błąd z ponowieniem, brak widocznych wpisów      |
| 7   | Wydarzenia + link/QR     | `/admin`, `/admin/events/new`, `/share` | live podgląd linku i QR, rotacja tokenu, druk                          |

---

## 7. Fazy realizacji

### Faza 0 — Setup (bez konta Cloudflare)

- [x] Next.js + TS strict + `@opennextjs/cloudflare`, `wrangler.jsonc` z bindingami `DB` i `MEDIA` (placeholder `database_id`, emulacja lokalna)
- [x] Tailwind + `tokens.css` + fonty (Inter, Instrument Serif przez `@fontsource`, self-hosted)
- [x] ESLint, Prettier, Vitest, Playwright (projekty: iPhone 14, Pixel 7, Desktop Chrome)
- [x] Drizzle: konfiguracja, klient, skrypty `db:*` (pierwsza migracja razem z tabelą `events` w Fazie 1)
- [x] Knip: `knip.ts` (entry: `src/app/**`, skrypty, configi; projekt: `src/**`), skrypt `npm run knip`
- [x] jscpd: `.jscpd.json` (ścieżka `src`, `minTokens: 50`, `threshold: 0`, ignorowane: `drizzle/**`, wygenerowane pliki), skrypt `npm run dupes`
- [x] Skrypt `npm run check` = lint + typecheck + test + knip + dupes
- [x] `StorageAdapter` + `LocalStorageAdapter` + endpointy `/api/dev-storage/*` (z testami) + `/api/health`
- [x] CI (GitHub Actions): format, `npm run check`, e2e, build Workers
- [ ] Komponenty bazowe `components/ui`: Button, Input, Tabs, Toggle, ProgressBar — przeniesione do Faz 1–2: każdy powstaje razem z pierwszym ekranem, który go używa (zasada „brak nieużywanego kodu”)
      **Gotowe gdy:** `npm run preview` pokazuje pustą stronę na lokalnym runtime Workers, `npm run check` i CI zielone.

### Faza 1 — Wydarzenia, link i QR (admin)

- [x] Schemat `events` (+ migracja `0000_create_events`), generowanie tokenu i sluga (polskie znaki → łacińskie)
- [x] `/admin` lista, `/admin/events/new` formularz z live podglądem linku
- [x] QR (biblioteka `qrcode`, SVG + PNG do pobrania), kopiowanie linku
- [x] `/print`: karteczki A6 z QR i nazwą, druk przez przeglądarkę
- [x] Rotacja tokenu z potwierdzeniem
- [x] Aktywacja szkicu; minimalna strona gościa `/e/[eventRef]` (nazwa, data, status, „link nieaktualny”)
- [x] Biblioteka komponentów: shadcn/ui (new-york, Radix) z tokenami projektu
- [x] `requireAdmin()` (layout admina + każda Server Action) gotowy pod Cloudflare Access, lokalnie `ADMIN_DEV_BYPASS=1`
      **Gotowe gdy:** da się stworzyć wydarzenie i zeskanować działający QR telefonem.

### Faza 2 — Upload gościa

- [x] Ekran startowy z danymi wydarzenia, imię w localStorage, `guestId` (uuid)
- [x] Wybór wielu plików (`accept="image/*,video/*"`), walidacja typu, rozmiaru, długości filmu przed wysłaniem
- [x] Miniatury w przeglądarce: zdjęcia przez `<img>` + canvas → JPEG; filmy: klatka z `<video>`; HEIC bez obsługi dekodowania → bez miniatury (placeholder), oryginał i tak idzie
- [x] Kolejka: max 3 równolegle, retry z backoffem, status „czeka na sieć” przy `navigator.onLine === false`
- [x] Upload przez `StorageAdapter.createUploadTarget` + `complete` (lokalnie LocalStorageAdapter); obsługa `UPLOAD_CLOSED`, `VIDEO_TOO_LONG` itd.
- [x] Ostrzeżenie przed zamknięciem strony (`beforeunload`) gdy kolejka niepusta
- [x] Rate limit: 300 plików/h na `guestId` i 3000/h na sieć (wspólne Wi-Fi sali); IP zapisywane tylko jako skrót SHA-256 z id wydarzenia
- [x] Tabela `media` (+ migracja `0001_create_media`), API `POST /api/e/:token/uploads` i `/uploads/:id/complete`
- [x] Kolejka wysyłek w layoucie wydarzenia (wysyłanie trwa przy przechodzeniu między ekranami)
      **Gotowe gdy:** 50 zdjęć + 3 filmy wysyłają się na throttlingu „Slow 3G” bez utraty plików. ✅ Sprawdzone: 53 pliki (17 MB) przy ~1,6 Mb/s i 300 ms opóźnienia, z dwoma 5-sekundowymi zanikami sieci — wszystkie wysłane z miniaturami, w 2 min.

### Faza 3 — Galeria i podgląd

- [x] Siatka 3 kolumny mobile / auto-fill desktop, lazy loading, paginacja kursorowa (60 na stronę), wirtualizacja wierszy (`@tanstack/react-virtual`)
- [x] Polling co 15 s (tylko gdy karta widoczna), nowe elementy na górze
- [x] Zakładki Wszystkie / Filmy / Moje
- [x] Viewer (pełnoekranowy dialog, adres `?m=<id>`, „wstecz” zamyka): swipe, strzałki, klawiatura na desktopie, autor + godzina
- [x] Usuwanie własnych plików
- [x] API: `GET /api/e/:token/media` (filtr, kursor, `since`) i `DELETE /api/e/:token/media/:id`
- [x] Puste stany i błędy wg `ux-states`

**Gotowe gdy:** galeria z 3000 elementów przewija się płynnie na średnim Androidzie. ✅ Sprawdzone na buildzie Workers, Pixel 7 z CPU spowolnionym 4×: 3000 plików, ~60 kl./s przy przewijaniu (60 kafelków w DOM).

### Faza 3b — Księga gości

- [x] Migracja: tabela `wishes`, `media.wish_id` (`events.guestbook_enabled` był od Fazy 1)
- [x] Ekran startowy: przyciski „Galeria” i „Księga gości” (gdy księga włączona)
- [x] Formularz: imię (z localStorage), treść z licznikiem znaków, opcjonalny załącznik (zdjęcie lub film) przez istniejący moduł uploadu
- [x] Wpis z załącznikiem publikuje się po udanym uploadzie; wpis bez załącznika od razu; przy błędzie uploadu: ponów / opublikuj bez załącznika / usuń
- [x] Lista wpisów: karty z imieniem, godziną, tekstem i miniaturą/odtwarzaczem, paginacja + polling (wspólny `usePolledFeed` z galerią)
- [x] Edycja/usunięcie własnego wpisu do 15 min
- [x] Galeria wyklucza załączniki wpisów
- [ ] Admin: moderacja wpisów, włącznik księgi, akceptacja przed publikacją → przeniesione do Fazy 5 (razem z moderacją galerii)
      **Gotowe gdy:** gość dodaje wpis z filmem na słabej sieci ✅; ukrywanie przez admina — Faza 5.

### Faza 4 — Pobieranie

- [x] Tryb zaznaczania (mobile i desktop), licznik
- [x] Mobile: `navigator.canShare({ files })` → dwa kroki „Przygotuj” → „Zapisz”, paczki po 15 (i max 300 MB)
- [x] Fallback `<a download>` gdy brak Web Share
- [x] Desktop: ZIP zaznaczonych (`client-zip`, streaming, pasek postępu, części po max 2 GB)
- [x] Respektuj `allow_download` (checkbox przy tworzeniu wydarzenia; edycja w ustawieniach — Faza 5)
- [ ] Test na prawdziwych urządzeniach (iPhone i Android) — do sprawdzenia ręcznie
      **Gotowe gdy:** zapis 10 zdjęć do aplikacji Zdjęcia na iPhonie i do galerii na Androidzie działa.

Uwaga: `allow_download = 0` wyłącza tylko ułatwione pobieranie (UI ukryte, endpoint zwraca 403). Nie chroni przed kopiowaniem: podgląd nadal dostaje linki do oryginałów.

### Faza 5 — Panel wydarzenia

- [x] Statystyki: zdjęcia, filmy, liczba gości, zajęte GB, szacowany koszt
- [x] Moderacja: ukryj / pokaż / usuń (R2 + D1), także zbiorczo
- [x] Ustawienia: status, pobieranie, akceptacja, podpisy autorów, księga gości, limit filmu, `upload_closes_at` (hasło: Faza 5b)
- [x] Kolejka akceptacji gdy `require_approval`
- [x] Księga gości: moderacja wpisów (ukryj / pokaż / usuń z załącznikiem), włącznik księgi, akceptacja wpisów
- [x] `events.content_revision`: goście przeładowują listy po ukryciu, usunięciu i edycji

**Gotowe gdy:** ukryty plik znika u gości przy następnym pollingu. ✅ Testy e2e (`tests/e2e/event-panel.spec.ts`).

### Faza 5b — Hasło wydarzenia

- [x] Ustawienie, zmiana i usunięcie hasła w ustawieniach (`events.password_hash`); przypomnienie na stronie udostępniania i karteczkach
- [x] Ekran hasła dla gościa i sprawdzanie dostępu w stronach oraz API (`features/events/access.ts`)
- [x] Limit nieudanych prób: 60 na 15 min na sieć i 500 na godzinę na wydarzenie
- [x] Włączenie hasła w trakcie imprezy: otwarte listy pokazują ekran hasła, a kolejka wysyłek czeka na hasło

**Gotowe gdy:** bez hasła nie da się zobaczyć ani dodać plików, także przez API. ✅ Testy e2e (`tests/e2e/event-password.spec.ts`) i test wszystkich tras (`tests/unit/events/guest-routes.test.ts`).

Jak to działa: PBKDF2-SHA256, 100 000 iteracji (limit runtime Workers), format `pbkdf2-sha256$100000$<sól>$<skrót>`; hasło po normalizacji NFKC i przycięciu spacji, 6–100 znaków. Ciasteczko `eg_access_<eventId>` = `<exp>.<HMAC-SHA256>` (klucz: skrót hasła), HttpOnly, SameSite=Lax, 30 dni; zmiana hasła unieważnia stare.

Znane ograniczenie: hasło nie chroni samych, wcześniej wydanych adresów plików (lokalnie `/api/dev-storage/*`, w produkcji presigned URL ważny do 1 h).

Znane ograniczenie limitu prób: po 60 błędnych próbach z jednej sieci (np. Wi-Fi sali) przez 15 minut także dobre hasło jest tam odrzucane. Goście już wpuszczeni działają dalej.

Stare próby nie są czyszczone w tle: wpisy starsze niż 1 h znikają dopiero przy następnej próbie wpisania hasła.

### Faza 6a — Limity w ustawieniach

- [x] `events.limits` (migracja `0006_events_limits`) i wspólne źródło limitów (`lib/validation/limits.ts`)
- [x] Ustawienia: zwijane sekcje „Limity dodawania” i „Limity pobierania”, opisy, ostrzeżenia, „Przywróć domyślne”
- [x] Serwer egzekwuje limity wydarzenia; limity godzinowe liczone w obrębie wydarzenia
- [x] Otwarta karta gościa: po odmowie przez limit pobiera aktualne wartości; paczki pobierania dostają je z `/downloads`

**Gotowe gdy:** zmiana limitu w panelu działa u gościa bez ręcznego odświeżania. ✅ Testy e2e (`tests/e2e/limits.spec.ts`).

Jak to działa: otwarta karta pobiera limity zwykłym `fetch` z `GET /api/e/:token/limits` (przed lokalną odmową, po odmowie serwera i przy wejściu na formularz wpisu). Nieudane pobranie zostawia stare wartości i nie przeładowuje strony.

Po obniżeniu limitu kończy się jeszcze plik już przesłany (brakuje tylko potwierdzenia). Ponowienie zerwanej wysyłki rejestruje plik od nowa i podlega nowemu limitowi.

Lokalnie: plik 500 MB przechodzi na `next dev` i na workerze; endpoint `/api/dev-storage` zapisuje duże pliki w częściach.

### Faza 6b — Eksport całego wydarzenia (ZIP w przeglądarce)

Decyzja: wariant (b), ZIP strumieniowany w przeglądarce partiami. Kod: `src/features/export`, strona `/admin/events/[id]/export`.

- [x] Zakładka „Eksport”: liczba plików, rozmiar i lista paczek; jedna paczka naraz, anulowanie i ponowienie
- [x] Foldery w ZIP: widoczne w głównym, `oczekujace/`, `ukryte/`; załączniki wpisów w `ksiega-gosci/` (o folderze decyduje status wpisu). Domyślnie tylko widoczne, opcja „Dołącz ukryte i oczekujące”
- [x] `ksiega-gosci/wpisy.txt` w paczce nr 1 i osobne pobranie samych wpisów (działa też na telefonie)
- [x] Pobrane paczki pamiętane w `localStorage`; nieudane pliki tworzą paczkę „brakujące”

**Gotowe gdy:** paczki całego wydarzenia pobierają się na komputerze. ✅ Testy e2e (`tests/e2e/export.spec.ts`).

Jak to działa: rozmiar paczki to `zipPackMb` wydarzenia, a bez okna „Zapisz jako” (Safari, Firefox) najwyżej 500 MB, bo cała paczka siedzi w pamięci. Każdy plik jest najpierw pobierany w całości, więc zerwane połączenie ponawia plik zamiast psuć archiwum. Linki są brane po 20 tuż przed użyciem i odnawiane po 30 min albo po 403. Plik o innym rozmiarze niż zapisany (ucięty, pusty, strona HTML) jest ponawiany, a potem trafia do brakujących; po trzech kolejnych błędach połączenia paczka jest przerywana. Zły rozmiar nie liczy się jako błąd połączenia. Po nieudanej próbie można „Pominąć nieudane i pobrać resztę”; plik, który nie udał się także jako brakujący, trafia na listę „Nie da się pobrać” (nazwa i autor) zamiast do kolejnej paczki.

Komplet jest ogłaszany dopiero po ponownym wczytaniu listy i tylko przy aktualnym spisie wpisów: `/export/files` zwraca skrót treści `wpisy.txt`, a przeglądarka pamięta skróty pobranych spisów. Ponowne pobranie paczki nie zawęża zakresu i mówi wprost, gdy nowe archiwum ma mniej plików. Druga karta widzi pobrane paczki.

Ograniczenia: bez okna zapisu przeglądarka nie potwierdza zapisu (status „Przekazano do pobrania”). Pamięć pobranych paczek dotyczy tylko tej przeglądarki. Przejście na inną stronę panelu przerywa pobieranie. Po anulowaniu w wybranym miejscu może zostać pusty plik.

### Faza 6c — Księga do druku

- [x] Strona `/admin/events/[id]/guestbook/print` (wejście z zakładki Eksport) z CSS print (A5) → „Zapisz jako PDF”: strona tytułowa (nazwa, data), widoczne wpisy od najstarszego, zdjęcia z załączników
- [x] Filmy jako klatka + kod QR do strony wpisu `/e/[eventRef]/wishes/[wishId]`

**Gotowe gdy:** księga zapisuje się do PDF na komputerze, a QR otwiera film. ✅ Testy e2e (`tests/e2e/guestbook-print.spec.ts`). Wydruk na papierze i skan telefonem — do sprawdzenia ręcznie po Fazie 8.

Jak to działa: zdjęcia są pobierane po dwa i pomniejszane w przeglądarce do rozmiaru w druku (do 124 × 65 mm przy 300 dpi, JPEG), więc dwa krótkie wpisy ze zdjęciem mieszczą się na stronie. Czego przeglądarka nie zdekoduje (np. HEIC w Chrome), to mała miniatura (oznaczona na ekranie, z autorem) albo ramka z informacją. Gdy ponowienie wykryje, że wpisy się zmieniły, druk jest zablokowany do odświeżenia strony. Przycisk druku działa dopiero po zdekodowaniu wszystkich obrazów; po błędzie można ponowić (ze świeżymi linkami z `/api/admin/events/:id/guestbook/photos`) albo świadomie wydrukować z ramkami. Strona wpisu pokazuje tylko widoczne wpisy (inaczej 404) i wymaga hasła wydarzenia.

Kody QR działają, dopóki wydarzenie jest w sieci; psuje je zmiana linku, ukrycie lub usunięcie wpisu i wyłączenie księgi. Drukować dopiero z docelową domeną (po Fazie 8).

### Faza 7a — Trwała kolejka wysyłania

- [x] Niewysłane pliki (IndexedDB) i niewysłany wpis (localStorage) przetrwają przeładowanie, zamknięcie i ubicie karty; po powrocie wysyłają się same, bez duplikatów
- [x] Serwer: `media.client_upload_id` i ponawialna rejestracja; wpis z identyfikatorem od przeglądarki
- [x] Przejęcie plików między kartami, pasek o zaległych plikach, wstrzymanie przy zamkniętym dodawaniu i zmienionym linku

**`client_upload_id`.** Przeglądarka nadaje każdemu plikowi UUID (`clientUploadId`), a `media` ma unikalny indeks `(event_id, guest_id, client_upload_id)`. Ponowiona rejestracja trafia w ten sam rekord, więc duplikaty wyklucza serwer, nie przeglądarka.

**Kontrakt API.**

- `POST /uploads` przyjmuje opcjonalne `clientUploadId`; odpowiedź to `{ mediaId, done: false, original, thumb }` albo `{ mediaId, done: true }`.
  - plik niedokończony: ten sam `mediaId`, nowe adresy, bez limitu godzinowego;
  - plik przyjęty (`visible` / `pending` / `hidden`): `done: true`, nigdy nowy adres wysyłki (także po obniżeniu limitów);
  - zastąpiony załącznik (`failed`): wraca do `uploading`, jeśli wpis go jeszcze przyjmie;
  - inny rozmiar albo typ pod tym samym identyfikatorem: 400 `UPLOAD_MISMATCH`.
- `POST /uploads/:id/complete` dla rekordu `failed`: 409 `UPLOAD_INCOMPLETE`.
- `POST /wishes` przyjmuje opcjonalne `wishId`: własny wpis z tą samą treścią jest zwracany (przed limitem godzinowym), z inną poprawiany (jak edycja, więc po 15 minutach 403), cudzy to 404.

**Karty.** Karta, która odpowiada przez `BroadcastChannel`, zachowuje swoje pliki. Wstrzymana (hasło, zamknięte dodawanie, stary link) ustępuje karcie, która może wysyłać. Pliki odrzucone i czekające na „Ponów” idą do karty, na którą gość patrzy. Plik odrzucony przez limit zostaje w telefonie i po podniesieniu limitu dostaje „Ponów”.

**Zmiany rekordu w przeglądarce tylko wstecz zgodne** (zasada przy schemacie w `src/lib/validation/upload-record.ts`): nieczytelnych rekordów nie kasujemy przed upływem 30 dni.

**Usuwanie i błędy odczytu.** Usunięty plik zostawia w IndexedDB ślad `{ id, removed, createdAt }` (30 dni); tylko on albo cudzy właściciel każe innej karcie porzucić plik, sam brak rekordu nie. Błąd odczytu zawartości nie zatrzymuje pliku od razu (WebKit przerywa odczyt przy zamykaniu strony): „czeka na Ponów” dopiero po 5 nieudanych odczytach z rzędu, a pasek o takich plikach mówi na każdej stronie.

**W przeglądarce.** Baza `event-gallery` (magazyny `uploads` i `files`), klucz wydarzenia to jego id, więc po zmianie linku pliki ruszają z nowego. Rekord znika po potwierdzeniu albo usunięciu przez gościa; po 30 dniach jest sprzątany. Gdy IndexedDB nie działa, wysyłka działa jak przedtem, a strona nie obiecuje trwałości.

**Do sprawdzenia na prawdziwym iPhonie** (nie da się tego pokryć testami):

- [ ] film 200–500 MB i ubicie Safari w trakcie wysyłania
- [ ] 100 zdjęć HEIC naraz
- [ ] ponowny skan kodu QR, gdy stara karta została w tle
- [ ] blokada ekranu na kilka minut
- [ ] tryb prywatny i telefon z małą ilością miejsca
- [ ] kod QR otwarty z Aparatu i ze skanera kodów (osobna przeglądarka ma osobną pamięć)

### Faza 7b-1 — Dane i prywatność

- [x] Informacja dla gości `/e/[eventRef]/privacy` (także przed hasłem, wtedy bez kontaktu)
- [x] Czas trzymania plików (1–36 mies., domyślnie 6) i kontakt organizatora w ustawieniach; przypomnienie po terminie
- [x] Usuwanie całego wydarzenia (`/admin/events/[id]/delete`): pliki, wpisy i rekordy, porcjami, z dokończeniem po przerwaniu
- [x] Sprzątanie osieroconych wysyłek i szkiców wpisów (karta w przeglądzie)

**Zasady.** Nic z treści wydarzenia nie kasuje się automatycznie. Usuwanie wymaga przepisania nazwy, pokazuje stan eksportu w tej przeglądarce (z ukrytymi i oczekującymi), a bez potwierdzonego kompletu także świadomego potwierdzenia; tuż przed startem stan jest sprawdzany jeszcze raz, a zmiana liczb unieważnia zaznaczone potwierdzenie. To, czego eksport nie obejmuje (szkice z załącznikami, `uploading`, `failed`, w każdym wieku), strona liczy osobno i wtedy nie ogłasza kompletu. „Odzyskaj do akceptacji” to sprzątanie w trybie ratunku: niczego nie kasuje, przenosi kompletne wysyłki (także świeże) i szkice starsze niż 1 h.

**Usuwanie.** `deleting_at` ukrywa wydarzenie przed gośćmi (strony i API jak przy nieznanym linku), eksport odpowiada 404, a panel prowadzi tylko do dokończenia. Każdy krok to jedna porcja: do 1000 obiektów spod `events/<id>/`, potem do 500 rekordów plików, potem wpisy, na końcu próby hasła i wydarzenie. Każdy krok zaczyna od listy obiektów, więc wydarzenie znika dopiero przy pustym prefiksie.

**Sprzątanie** (`cleanupEventStep`, bez `getEnv()`, do crona w Fazie 8). Wysyłki `uploading`/`failed` starsze niż 45 dni są kasowane; `uploading`, który dotarł w całości, zamiast tego trafia do akceptacji (przy widocznym wpisie: ukryty). Szkic z dosłanym załącznikiem publikuje się, a szkic bez załącznika starszy niż 45 dni czeka na akceptację. Krok to 20 plików i po 20 wpisów (limit zapytań na żądanie), a przegląd idzie kursorem po id.

**Rezygnacja gościa z niepotwierdzonego pliku.** Usunięcie z kolejki pliku, który ma już `mediaId`, woła `DELETE /api/e/[token]/media/[mediaId]` (także dla niedokończonego załącznika). Gdy się nie uda, usunięcie czeka w śladzie w IndexedDB i jest ponawiane przy wejściu na stronę wydarzenia i po powrocie sieci, najdłużej 30 dni. Automatyczne porzucenie pliku przez aplikację serwera nie rusza.

Lista `/admin` pokazuje po 50 wydarzeń (niedokończone usuwania najpierw).

Znane ograniczenie: plik wysyłany w chwili usuwania, który skończy się po ostatnim kroku, zostaje w storage bez rekordu (patrz Faza 8).

**Gotowe gdy:** po usunięciu nie ma obiektów ani rekordów wydarzenia, a inne są nietknięte. ✅ Testy (`tests/unit/events/delete.test.ts`, `tests/e2e/event-delete.spec.ts`).

### Faza 7b-2 — Dostępność, CI, porządki

- [ ] Testy e2e głównych flow na profilach mobilnych (CI: build raz, trzy równoległe joby)
- [ ] Audyt dostępności (axe w Playwright)
- [ ] Przegląd całego repo: `npm run knip` i `npm run dupes` czyste, usunięty martwy kod

### Faza 8 — Podpięcie Cloudflare i deploy

- [ ] **Blokuje deploy:** weryfikacja podpisu JWT Cloudflare Access w `requireAdmin()` (sama obecność nagłówka na `workers.dev` da się podrobić, a panel usuwa pliki i wpisy)
- [ ] `wrangler login`, utworzenie D1 i bucketu R2, prawdziwe `database_id` w `wrangler.jsonc`, zmienna `APP_URL` z docelową domeną
- [ ] Token R2 (Object Read & Write, tylko ten bucket), sekrety przez `wrangler secret put`
- [ ] Odświeżanie linków do plików w galerii po wygaśnięciu presigned URL (1 h) — np. ponowne pobranie strony przy błędzie ładowania obrazka
- [ ] `R2PresignedStorageAdapter` (presign przez `aws4fetch`) + testy kontraktowe wspólne z LocalStorageAdapter
- [ ] CORS bucketu (PUT/GET/HEAD z domeny aplikacji); GET jest potrzebny także do pobierania (`fetch` w Web Share, ZIP i eksporcie w panelu), z odsłoniętym `Content-Length`
- [ ] CORS dla eksportu z panelu: `fetch` z domeny aplikacji do presigned GET w R2 (bez ciasteczek); sprawdzić na prawdziwym buckecie paczkę z kilkuset plików i link starszy niż 1 h (R2 musi odpowiedzieć 403 z nagłówkami CORS, inaczej przeglądarka widzi błąd sieci zamiast 403)
- [ ] Wygaśnięcie sesji Cloudflare Access w trakcie eksportu: `fetch` do `/api/admin/*` dostaje przekierowanie na logowanie w innej domenie, więc dziś wygląda to jak brak sieci (nieudane pliki, „Spróbuj ponownie”). Wykryć to (`redirect: "manual"` → `opaqueredirect`) i pokazać „Sesja wygasła, odśwież stronę i zaloguj się”; pobrane paczki przetrwają odświeżenie. Ustawić długość sesji Access na co najmniej czas eksportu
- [ ] Strona wpisu `/e/[eventRef]/wishes/[wishId]` otwarta dłużej niż godzinę: link do filmu wygasa, a „Spróbuj ponownie” używa tego samego adresu. Pobierać świeży link (albo przeładować stronę)
- [ ] Film HEVC / `.mov` z iPhone’a otwarty z kodu QR na Androidzie: czy się odtwarza, a jeśli nie, czy „Otwórz plik” wystarcza
- [ ] Presigned GET z `response-content-disposition` (nazwa pliku z `createDownloadUrl`)
- [ ] Migracje zdalne D1, `STORAGE_DRIVER=r2` (w `wrangler.jsonc` domyślnie jest `local`: przed pierwszym deployem upewnić się, że `/api/dev-storage/*` zwraca 404 — inaczej byłby to otwarty zapis plików)
- [ ] Pierwszy deploy na `workers.dev`, test uploadu i pobierania z telefonu przez sieć komórkową
- [ ] Sprawdzić limit zapytań D1 na jedno żądanie na docelowym planie przy dużym wydarzeniu (np. 3000 wpisów i plików): spis wpisów w eksporcie to jedno zapytanie, ale operacje dzielone na porcje po 80 id (`chunkIds`: moderacja i usuwanie zbiorcze, załączniki list) robią ich tym więcej, im więcej rekordów
- [ ] Naprawa problemów specyficznych dla Workers/R2 (lista w trakcie)
- [ ] Skrót IP do limitu wysyłek (`media.uploader_hash`) i do limitu prób hasła (`password_attempts.network_hash`) jako HMAC z sekretem (`UPLOADER_HASH_SECRET`) zamiast samego SHA-256 (RODO)
- [ ] Zmierzyć czas CPU sprawdzenia hasła (PBKDF2) na docelowym planie Workers — darmowy plan ma mały limit CPU
- [ ] Domena, Cloudflare Access na `/admin*` i `/api/admin*`
- [ ] Alert budżetowy, logi Workers
- [ ] Cron: sprzątanie (`cleanupEventStep`) i usuwanie obiektów spod `events/<id>/`, gdy wydarzenia już nie ma (spóźniona wysyłka po usunięciu)
- [ ] Strona prywatności: dopisać dostawcę i region przechowywania; sprawdzić, że Cloudflare nie dokłada ciasteczek ani analityki
- [ ] Na telefonach sprawdzić, czy plik wybrany w przeglądarce zachowuje datę i lokalizację (strona prywatności mówi „mogą”)
- [ ] Pilot na mniejszym wydarzeniu, lista poprawek
- [ ] Test zasięgu i Wi-Fi na sali przed weselem
      **Gotowe gdy:** gość z telefonu na LTE wrzuca zdjęcie i film, a drugi telefon zapisuje je do galerii.

---

## 8. Otwarte decyzje

- [ ] Kolor akcentu (obecnie `#2F4A3A`)
- [ ] Domena
- [x] Eksport całości: wariant (b), ZIP w przeglądarce (Faza 6b)
- [x] Jak długo trzymać pliki po wydarzeniu: ustawienie wydarzenia (domyślnie 6 miesięcy). To plan organizatora i przypomnienie w panelu; po eksporcie usuwa wydarzenie sam, bez automatu
- [ ] Księga gości: czy wpisy pokazywać też w pokazie slajdów (jeśli pokaz wejdzie do zakresu)
- [ ] Czy filmy powyżej limitu odrzucać, czy pozwolić przyciąć w przeglądarce (trudne, raczej odrzucać z jasnym komunikatem)

## 9. Ryzyka

| Ryzyko                                                   | Mitigacja                                                                                                |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Problemy integracji z Cloudflare wychodzą późno (Faza 8) | `StorageAdapter` z testami kontraktowymi, kod od początku pod runtime Workers, zapas czasu przed pilotem |
| Słaby internet na sali                                   | kolejka + retry, małe miniatury, test na miejscu, ew. Wi-Fi dla gości                                    |
| HEIC na Androidzie/Chrome                                | brak miniatury → placeholder; oryginał zawsze zapisany                                                   |
| Duże filmy 4K                                            | limit długości i rozmiaru (domyślnie 60 s / 200 MB) walidowany przed wysłaniem                           |
| Koszty                                                   | limity + alert budżetowy, przypomnienie i usuwanie wydarzenia po terminie                                |
| Wyciek linku                                             | token w linku, rotacja, opcjonalne hasło                                                                 |
| Limity Web Share na iOS                                  | paczki po 15, dwa kroki z gestem użytkownika                                                             |
