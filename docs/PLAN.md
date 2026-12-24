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

| Parametr        | Wartość                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------- |
| Zdjęcia         | JPEG, PNG, HEIC/HEIF, WebP                                                                     |
| Filmy           | MP4, MOV                                                                                       |
| Miniatura       | JPEG (jakość 0.8), dłuższy bok 480 px, ~30–80 KB, generowana w przeglądarce                    |
| Upload          | presigned PUT do R2, max 3 równoległe, retry z backoffem (1s, 3s, 10s, 30s)                    |
| Galeria         | polling co 15 s, paginacja kursorowa po 60 elementów                                           |
| Pobieranie      | telefon: Web Share API w paczkach; komputer: ZIP w przeglądarce (`client-zip`, bez kompresji)  |
| Wpis w księdze  | max 1 załącznik (zdjęcie lub film, te same limity co w galerii); edycja/usunięcie do 15 min    |
| Linki do plików | w produkcji presigned GET, ważne co najmniej 1 h (do 90 min), z `response-content-disposition` |
| Koszt docelowy  | R2: 10 GB gratis, potem ~$0.015/GB-mies.; egress darmowy                                       |

---

## 3. Architektura

```
Telefon gościa ──(1) POST /api/e/:token/uploads ─────────► Worker (Next.js)
               ◄─ adresy PUT (oryginał + miniatura) ────────  │ D1: media(status=uploading)
               ──(2) PUT pliku ────────────────────────────► R2
               ──(3) POST /api/e/:token/uploads/:id/complete ► Worker: HEAD w R2, status=visible|pending
Galeria        ──    GET /api/e/:token/media?cursor= ───────► Worker: D1 + adresy GET
               ──    GET plików ────────────────────────────► R2 (bezpośrednio)
Admin          ──    /admin/* (Cloudflare Access) ──────────► Worker: D1 + R2
```

Lokalnie (do Fazy 8) kroki „do R2” obsługuje Worker przez `/api/dev-storage/*`.

- Worker nigdy nie przesyła bajtów plików w produkcji, tylko podpisuje URL-e.
- Dostęp do plików wyłącznie przez interfejs `StorageAdapter` (`src/lib/storage/types.ts`):
  ```ts
  interface StorageAdapter {
    createUploadTarget(
      key: string,
      opts: { mime: string; sizeBytes: number },
    ): Promise<{ url: string; headers: Record<string, string> }>;
    createDownloadUrl(
      key: string,
      opts?: { filename?: string },
    ): Promise<string>;
    head(key: string): Promise<{ sizeBytes: number } | null>;
    delete(keys: string[]): Promise<void>;
    listKeys(prefix: string, limit: number): Promise<string[]>;
  }
  ```
  `LocalStorageAdapter` (dev/test, lokalny binding R2 przez `/api/dev-storage/*`) i `R2PresignedStorageAdapter` (prod, presign przez `aws4fetch`). Wybór przez `STORAGE_DRIVER`.
- Do Fazy 8 wszystko działa lokalnie (Wrangler emuluje D1 i R2), bez konta Cloudflare.
- Bindings: `DB` (D1), `MEDIA` (R2). W Fazie 8: bucket prywatny, CORS na PUT/GET/HEAD z domeny aplikacji, sekrety S3 do presignu (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ACCOUNT_ID`) przez Wrangler secrets.
- Niewysłane pliki czekają w IndexedDB telefonu (Faza 7a).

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
| guestbook_enabled | integer      | bool, domyślnie 1                                      |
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
| uploader_hash    | text         | skrót adresu sieci, tylko do limitu wysyłek     |
| wish_id          | text null    | załącznik wpisu w księdze gości                 |
| created_at       | integer      | unix ms                                         |
| published_at     | integer null | wejście do galerii (kursor i odświeżanie listy) |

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

| kolumna      | typ     | uwagi                                             |
| ------------ | ------- | ------------------------------------------------- |
| id           | text PK | uuid                                              |
| event_id     | text FK | cascade; index (event_id, created_at)             |
| network_hash | text    | HMAC(sieć + id); index (network_hash, created_at) |
| created_at   | integer | unix ms; wpisy starsze niż 1 h są usuwane         |

Załącznik jest wskazywany od strony `media` (`media.wish_id`, bez osobnego `wishes.media_id`). Wpis z załącznikiem powstaje jako `draft`, a publikuje się, gdy upload załącznika się zakończy (albo gość wybierze „Opublikuj bez załącznika”). Załączniki wpisów idą tym samym flow uploadu, ale **nie pokazują się w galerii** (filtr `wish_id IS NULL`); widać je tylko w księdze.

Rotacja tokenu (nowy link) = update `events.token`; stare linki zwracają ekran „Link nieaktualny”.

---

## 5. API

### Gość (`/api/e/:token/...`)

| Metoda         | Ścieżka                              | Opis                                                                                                                                     |
| -------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| POST           | `/access`                            | `{ password }` → 204 + ciasteczko dostępu (bez hasła w wydarzeniu: 204 bez ciasteczka)                                                   |
| POST           | `/uploads`                           | `{ mime, sizeBytes, durationS?, width?, height?, thumbSizeBytes?, guestId, guestName?, wishId?, clientUploadId? }`, odpowiedź w Fazie 7a |
| POST           | `/uploads/:mediaId/complete`         | weryfikuje obiekt w storage (HEAD), ustawia status                                                                                       |
| GET            | `/media?filter&guestId&cursor&since` | lista z adresami miniatur i oryginałów                                                                                                   |
| DELETE         | `/media/:mediaId`                    | tylko gdy `guestId` się zgadza                                                                                                           |
| POST           | `/downloads`                         | `{ mediaIds (max 100) }` → linki `attachment` z nazwami + `missingIds`; 403 `DOWNLOAD_DISABLED`                                          |
| GET            | `/limits`                            | aktualne limity pliku i długość wpisu (`no-store`)                                                                                       |
| GET            | `/wishes?guestId&cursor&since`       | lista wpisów z adresami załączników                                                                                                      |
| POST           | `/wishes`                            | `{ guestId, guestName, body, withAttachment }`; z załącznikiem → `draft`, potem `/uploads` z `wishId`                                    |
| POST           | `/wishes/:wishId/publish`            | publikuje szkic bez załącznika (gdy upload się nie udał)                                                                                 |
| PATCH / DELETE | `/wishes/:wishId`                    | tylko autor (`guestId`), do 15 min od utworzenia                                                                                         |

Dane ekranów (nazwa, data, czy można dodawać) strony `/e/*` czytają na serwerze, bez osobnej trasy.

Gdy wydarzenie ma hasło, wszystkie trasy poza `/access` wymagają ciasteczka dostępu (inaczej 401 `PASSWORD_REQUIRED`); wymusza to `getApiEvent`. `/access` odpowiada też: 401 `WRONG_PASSWORD` (`field: password`), 429 `RATE_LIMITED`, 404 `EVENT_NOT_FOUND`, 400 `VALIDATION_ERROR`.

### Admin

Mutacje to **Server Actions** (`src/features/*/actions.ts`, każda z `requireAdmin()`), odczyty robią strony `/admin/*` na serwerze.

| Akcja                                         | Co robi                                      |
| --------------------------------------------- | -------------------------------------------- |
| `createEventAction`                           | nowe wydarzenie                              |
| `updateSettingsAction`, `activateEventAction` | ustawienia i status                          |
| `setPasswordAction`, `removePasswordAction`   | hasło wydarzenia                             |
| `rotateTokenAction`                           | nowy link                                    |
| `moderateMediaAction`, `moderateWishAction`   | pokaż / ukryj / usuń (z obiektami w storage) |
| `startEventDeletionAction`                    | `{ id, name }`, ustawia `deleting_at`        |
| `purgeEventStepAction`                        | jedna porcja usuwania → `{ done, removed }`  |
| `cleanupEventStepAction`                      | jedna porcja sprzątania                      |

Trasy REST istnieją tylko dla pobierania w przeglądarce (`/api/admin/events/:id/...`):

| Metoda | Ścieżka             | Opis                                                  |
| ------ | ------------------- | ----------------------------------------------------- |
| GET    | `/export/files`     | `?unpublished=1&cursor=` → id i rozmiary, skrót spisu |
| POST   | `/export/links`     | `{ mediaIds ≤100, includeUnpublished }`               |
| GET    | `/export/wishes`    | `?unpublished=1` → `wpisy.txt`                        |
| GET    | `/guestbook/photos` | świeże linki do zdjęć księgi do druku                 |

`GET /api/health` sprawdza bazę i storage.

Błędy: `{ error: { code, message, field? } }`. Kody m.in. `GUESTBOOK_DISABLED`, `EDIT_WINDOW_CLOSED`, `EVENT_NOT_FOUND`, `UPLOAD_CLOSED`, `FILE_TOO_LARGE`, `VIDEO_TOO_LONG`, `UNSUPPORTED_TYPE`, `RATE_LIMITED`, `PASSWORD_REQUIRED`, `WRONG_PASSWORD`.

---

## 6. Ekrany (zgodnie z designem)

| #   | Ekran                    | Ścieżka                                    | Kluczowe stany                                                         |
| --- | ------------------------ | ------------------------------------------ | ---------------------------------------------------------------------- |
| 1   | Start                    | `/e/[eventRef]`                            | link nieaktualny, upload zamknięty, hasło                              |
| 2   | Wysyłanie                | `/e/[eventRef]/upload`                     | kolejka, % per plik, „czeka na sieć”, błąd z akcją, film za długi      |
| 3   | Galeria                  | `/e/[eventRef]/gallery`                    | pusta galeria, ładowanie, tryb zaznaczania, pasek „Zapisz w telefonie” |
| 4   | Podgląd                  | dialog w galerii, `?m=<mediaId>`           | swipe, autor + godzina, zapis, udostępnij, usuń (własne)               |
| 5   | Galeria desktop          | ta sama ścieżka, layout responsywny        | filtry, autor, ZIP zaznaczonych, ZIP całości                           |
| 6   | Panel wydarzenia         | `/admin/events/[id]` (+ zakładki)          | statystyki, zajęte miejsce, ostatnio dodane, moderacja, ustawienia     |
| 7   | Wydarzenia + link/QR     | `/admin`, `/admin/events/new`, `.../share` | live podgląd linku i QR, rotacja tokenu, druk (`.../print`)            |
| 8   | Księga gości – lista     | `/e/[eventRef]/wishes`                     | pusta księga, ładowanie, odtwarzanie filmu w karcie                    |
| 9   | Księga gości – nowy wpis | `/e/[eventRef]/wishes/new`                 | walidacja, upload załącznika z postępem, edycja 15 min                 |
| 10  | Wpis z kodu QR           | `/e/[eventRef]/wishes/[wishId]`            | wpis niedostępny (404), hasło                                          |
| 11  | Księga do druku          | `/admin/events/[id]/guestbook/print`       | przygotowywanie zdjęć, błąd z ponowieniem, brak widocznych wpisów      |
| 12  | Twoje zdjęcia i dane     | `/e/[eventRef]/privacy`                    | przed hasłem bez kontaktu                                              |
| 13  | Usuwanie wydarzenia      | `/admin/events/[id]/delete`                | stan eksportu, postęp, przerwane, błąd z ponowieniem                   |
| 14  | Eksport                  | `/admin/events/[id]/export`                | paczki ZIP, anulowanie, brakujące pliki, rzeczy poza eksportem         |

Każda strona ma własny, stały tytuł karty (bez nazwy wydarzenia).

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
- [x] Rate limit: 300 plików/h na `guestId` i 3000/h na sieć (wspólne Wi-Fi sali); IP zapisywane tylko jako skrót z id wydarzenia (od Fazy 8a: HMAC)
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

Znane ograniczenie: hasło nie chroni samych, wcześniej wydanych adresów plików (lokalnie `/api/dev-storage/*`, w produkcji presigned URL ważny do 90 min).

Znane ograniczenie limitu prób: po 60 błędnych próbach z jednej sieci (np. Wi-Fi sali) przez 15 minut także dobre hasło jest tam odrzucane. Goście już wpuszczeni działają dalej.

Wpisy starsze niż 1 h znikają przy następnej próbie wpisania hasła i przy nocnym cronie.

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

Testy na prawdziwym iPhonie (tego nie pokryją testy automatyczne) są na liście Fazy 8.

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

- [x] Testy e2e głównych flow na profilach mobilnych: CI buduje Workera raz (smoke test, artefakt `.open-next`), potem trzy równoległe joby iPhone / Pixel / Desktop (`E2E_TARGET=prebuilt`); testy samego API (`@api`) tylko na desktopie
- [x] Audyt dostępności: axe (WCAG 2.0–2.2 A/AA, nagłówki, `main`) na ekranach gościa i panelu w głównych stanach i dialogach, Pixel 360 px; klawiatura, tekst 200% i ograniczony ruch (`tests/e2e/accessibility.spec.ts`, kontrast tokenów: `tests/unit/a11y/contrast.test.ts`)
- [x] Przegląd całego repo: `npm run knip` i `npm run dupes` czyste, usunięty martwy kod
- [x] Poprawki po 7a i 7b-1: komunikaty o zaległych plikach, szkic wpisu po powrocie, informacja o rzeczach poza eksportem, `/admin?page=` poza zakresem

**Zasady dostępności.** `--input` ma kontrast min. 3:1, fokus to obrys `--ring` (na ciemnym tle biały, `data-surface="dark"`). Przyciski mają wysokość minimalną i zawijają tekst. Teksty poza drukiem w `rem`.

Ograniczenie: przy tekście 200% przyklejony dolny pasek zajmuje dużą część ekranu (treść pod nim da się przewinąć).

### Faza 8 — Podpięcie Cloudflare i deploy

**Blokuje deploy** (bez tego nie wystawiamy aplikacji):

- [x] `requireAdmin()` weryfikuje JWT Cloudflare Access: podpis, `aud`, `iss`, `exp` (sam nagłówek da się podrobić, a panel usuwa pliki i wpisy)
- [x] `ADMIN_DEV_BYPASS` nieustawione w produkcji (nie ma go w `env.production`; i tak bez skutku przy `APP_ENV=production`)
- [x] Panelu nie da się otworzyć z pominięciem Access: `workers_dev` i `preview_urls` wyłączone (potwierdzić po deployu, `docs/DEPLOY.md` krok 13)
- [x] `getStorageDriver()` rzuca błąd przy nieznanej wartości; produkcja przyjmuje tylko `STORAGE_DRIVER=r2`, a `/api/dev-storage/*` zwraca tam 404 (zmienna zniknęła z `wrangler.jsonc`)
- [ ] Region UE dla bucketu R2 i bazy D1 (wybierany przy tworzeniu)
- [x] `R2PresignedStorageAdapter` (presign przez `aws4fetch`) + testy kontraktowe wspólne z LocalStorageAdapter; presigned PUT z krótką ważnością
- [ ] CORS bucketu (PUT/GET/HEAD z domeny aplikacji); GET jest potrzebny także do pobierania (`fetch` w Web Share, ZIP i eksporcie w panelu), z odsłoniętym `Content-Length`. Sprawdzić na prawdziwym buckecie paczkę z kilkuset plików i link starszy niż 1 h (R2 musi odpowiedzieć 403 z nagłówkami CORS, inaczej przeglądarka widzi błąd sieci)
- [x] Skrót IP do limitu wysyłek (`media.uploader_hash`) i limitu prób hasła (`password_attempts.network_hash`) jako HMAC z sekretem (`UPLOADER_HASH_SECRET`) zamiast samego SHA-256 (RODO)
- [x] Świeże linki do plików po wygaśnięciu presigned URL: galeria, podgląd, strona wpisu, ZIP, Web Share i eksport
- [x] Wygaśnięcie sesji Access w trakcie eksportu: wykrywane (`redirect: "manual"`), paczka przerwana bez strat, logowanie w nowej karcie (Faza 8a-B); sesja 24 h w instrukcji

**Pozostałe:**

- [ ] `wrangler login`, utworzenie D1 i bucketu R2, prawdziwe `database_id` w `wrangler.jsonc`, zmienna `APP_URL` z docelową domeną
- [ ] Token R2 (Object Read & Write, tylko ten bucket), sekrety przez `wrangler secret put`
- [x] Presigned GET z `response-content-disposition` (nazwa pliku z `createDownloadUrl`)
- [ ] Migracje zdalne D1, pierwszy deploy, test uploadu i pobierania z telefonu przez sieć komórkową
- [ ] Limity planu: zapytania D1 na jedno żądanie przy dużym wydarzeniu (np. 3000 wpisów i plików; operacje dzielone na porcje po 80 id przez `chunkIds`) i czas CPU sprawdzenia hasła (PBKDF2)
- [ ] Naprawa problemów specyficznych dla Workers/R2 (lista w trakcie)
- [ ] Domena, Cloudflare Access na `/admin*` i `/api/admin*`
- [ ] Alert budżetowy, logi Workers
- [x] Cron: stare niedokończone wysyłki i obiekty po usuniętych wydarzeniach (Faza 8a-B; `CRON_MODE=delete` włączyć po sprawdzeniu logów)
- [x] Strona prywatności: dostawca i region przechowywania (Faza 8a-B)
- [ ] Sprawdzić na domenie, że Cloudflare nie dokłada ciasteczek ani analityki
- [ ] Pilot na mniejszym wydarzeniu, lista poprawek
- [ ] Test zasięgu i Wi-Fi na sali przed weselem

#### Faza 8a, część A — dostęp, storage, linki (bez konta Cloudflare)

- [x] Jedno źródło konfiguracji `src/lib/cloudflare/config.ts`; `APP_ENV=local` tylko w `.dev.vars`, brak albo literówka zamyka dostęp; `/api/health` sprawdza komplet
- [x] Bypass panelu i `/api/dev-storage/*` tylko przy `APP_ENV=local` i adresie z tego komputera albo sieci domowej
- [x] Atrapa R2 (`tests/fake-r2`, `npm run test:e2e:r2`, osobny job CI na tym samym buildzie)

**Konfiguracja.** Lokalnie: `.dev.vars` według `.dev.vars.example`. Produkcja: `APP_ENV=production`, `STORAGE_DRIVER=r2`, `R2_S3_ENDPOINT` (bucket w UE: `https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com`), `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `UPLOADER_HASH_SECRET` (min. 32 znaki), `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `APP_URL` (https).

**Linki.** PUT ważny 15 min, z podpisanym typem i długością. GET podpisywany z czasem zaokrąglonym do 30 min i ważny 90 min, więc działa co najmniej 60 min; wiek linków w listach liczy zegar serwera (`FeedPage.issuedAt`).

**Adres sieci.** HMAC-SHA256 z `UPLOADER_HASH_SECRET`; IPv6 liczony do /64. Po wdrożeniu stare skróty nie pasują, więc liczniki limitów startują od zera.

Ograniczenie: nagłówek `host` ustala klient, więc w trybie lokalnym chroni bypass tylko przed wystawieniem pod publicznym adresem (np. tunel). Nie wystawiaj serwera deweloperskiego tunelem, który przepisuje `host` na `localhost`. Produkcję zamyka samo `APP_ENV=production`.

#### Faza 8a, część B — praca w produkcji

- [x] Wygaśnięcie sesji Access: wspólny fetch (`redirect: "manual"`), eksport przerywa paczkę, komunikat z linkiem do logowania
- [x] Cron (`src/worker.ts`): ratowanie i usuwanie starych wysyłek, obiekty usuniętych wydarzeń (`deleted_events`), próby hasła; `CRON_MODE=report` domyślnie
- [x] `wrangler.jsonc`: `env.production` (UE, sekrety, cron, logi bez adresów), `workers_dev` i `preview_urls` wyłączone, `r2-cors.json`
- [x] Nagłówki bezpieczeństwa (CSP z R2) w Workerze i `public/_headers`
- [x] `docs/DEPLOY.md`
- [x] Strona prywatności: Cloudflare, UE, niepełne wysyłki usuwane po 45 dniach

**Cron.** Raz na dobę: wysyłka `uploading` starsza niż 45 dni trafia do akceptacji (dotarła w całości) albo jest usuwana; obiekty wydarzeń z `deleted_events` (po 24 h) są kasowane, a id znika z listy po 7 dniach przy pustym prefiksie; próby hasła starsze niż godzina są usuwane. Jeden przebieg: 50 wysyłek, 20 wydarzeń, 1000 obiektów. Nie rusza plików `pending`, `visible`, `hidden`, `failed`, wpisów, wydarzeń w trakcie usuwania ani kluczy spoza listy. Kod bez `next/*` i `getEnv()` (test `tests/unit/cron/imports.test.ts`).

**Nagłówki.** Nowe źródło plików lub połączeń wymaga dopisania do CSP (`src/lib/http/security-headers.ts`); testy e2e nie przechodzą przy naruszeniu CSP w konsoli (na buildzie Workers).

**Sesja panelu.** Przeglądarka woła `/api/admin/*` tylko przez `apiFetch` i `fetchFile`.

#### [8b] Do sprawdzenia na prawdziwym koncie

- [ ] czy R2 egzekwuje podpisaną długość przy PUT (`complete` i tak porównuje rozmiar przez HEAD)
- [ ] `If-None-Match: *` przeciw podmianie przyjętego pliku starym adresem PUT (ważnym do 15 min)
- [ ] czy długa wysyłka rozpoczęta przed wygaśnięciem adresu PUT dochodzi do końca
- [x] odmowa 403 z R2 nie ma nagłówków CORS (dokumentacja): przeglądarka widzi błąd sieci i odnawia link starszy niż 30 min; atrapa i testy e2e to odwzorowują
- [ ] pobieranie z innej domeny w Safari na iOS (ukryta ramka zamiast `<a download>`)
- [ ] kilkanaście dużych filmów pobieranych „po kolei” na wolnym łączu (odmowa w ukrytej ramce jest niewidoczna)
- [ ] czas CPU logowania hasłem i podpisywania stron list; rozmiar paczki Workera na koncie (dry-run: ok. 1,7 MB po kompresji)
- [ ] czy ścieżki `admin` i `api/admin` w Access obejmują podstrony; jak Access odpowiada `fetch` po wygaśnięciu sesji
- [ ] pierwszy `opennextjs-cloudflare deploy --env production` i uruchomienie crona (logi)

**Na prawdziwych telefonach:**

- [ ] czy plik wybrany w przeglądarce zachowuje datę i lokalizację GPS (strona prywatności mówi „mogą”)
- [ ] film 200–500 MB i ubicie Safari w trakcie wysyłania
- [ ] 100 zdjęć HEIC naraz
- [ ] ponowny skan kodu QR, gdy stara karta została w tle
- [ ] blokada ekranu na kilka minut
- [ ] tryb prywatny i telefon z małą ilością miejsca
- [ ] kod QR otwarty z Aparatu i ze skanera kodów (osobna przeglądarka ma osobną pamięć)
- [ ] zapis zdjęć przez Web Share na iPhonie i Androidzie (Faza 4)
- [ ] film HEVC / `.mov` z iPhone’a otwarty z kodu QR na Androidzie: czy się odtwarza, a jeśli nie, czy „Otwórz plik” wystarcza
- [ ] VoiceOver i TalkBack: przejście przez wysyłanie, galerię i księgę

**Gotowe gdy:** gość z telefonu na LTE wrzuca zdjęcie i film, a drugi telefon zapisuje je do galerii.

---

## 8. Otwarte decyzje

- [ ] Kolor akcentu (obecnie `#2F4A3A`)
- [ ] Domena
- [x] Eksport całości: wariant (b), ZIP w przeglądarce (Faza 6b)
- [x] Jak długo trzymać pliki po wydarzeniu: ustawienie wydarzenia (domyślnie 6 miesięcy). To plan organizatora i przypomnienie w panelu; po eksporcie usuwa wydarzenie sam, bez automatu
- [ ] Księga gości: czy wpisy pokazywać też w pokazie slajdów (jeśli pokaz wejdzie do zakresu)
- [x] Filmy powyżej limitu: odrzucane przed wysłaniem z jasnym komunikatem (bez przycinania w przeglądarce)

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
| Utrata niewysłanych plików po zamknięciu karty           | kolejka w IndexedDB, plik znika z telefonu dopiero po potwierdzeniu                                      |
| Nieodwracalne usunięcie pamiątek                         | przepisanie nazwy, stan eksportu, świadome potwierdzenie, żadnego automatu                               |
| Obejście Cloudflare Access                               | weryfikacja JWT i zamknięte boczne adresy (Faza 8, blokują deploy)                                       |
