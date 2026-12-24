# Wdrożenie na Cloudflare — krok po kroku

Instrukcja dla osoby, która pierwszy raz używa Cloudflare. Idź po kolei: **logowanie do panelu (krok 8) musi być ustawione przed pierwszym deployem (krok 12).**

Kroki z dopiskiem **[do sprawdzenia]** opisują coś, czego nie dało się potwierdzić bez prawdziwego konta: nazwa w panelu albo zachowanie może się różnić. Jeśli tak będzie, popraw ten plik.

Wszystkie polecenia uruchamiaj w katalogu projektu. Zamiast `galeria.example.com` wpisuj swoją domenę.

## Co będzie potrzebne

- Konto Cloudflare i karta płatnicza.
- Domena (krok 2).
- Node 22 i repozytorium po `npm ci`.
- Menedżer haseł na sekrety. **Nie wklejaj ich do plików w repozytorium, czatu ani e-maila.**

Wartości, które zbierzesz po drodze:

| Wartość                  | Skąd   | Gdzie trafia                                           |
| ------------------------ | ------ | ------------------------------------------------------ |
| domena                   | krok 2 | `wrangler.jsonc` (`routes`, `APP_URL`), `r2-cors.json` |
| `database_id`            | krok 4 | `wrangler.jsonc` → `env.production`                    |
| `ACCOUNT_ID`             | krok 6 | `wrangler.jsonc` → `R2_S3_ENDPOINT`                    |
| Access Key ID i Secret   | krok 6 | sekrety (krok 9)                                       |
| nazwa zespołu (`<TEAM>`) | krok 8 | `wrangler.jsonc` → `ACCESS_TEAM_DOMAIN`                |
| AUD aplikacji Access     | krok 8 | `wrangler.jsonc` → `ACCESS_AUD`                        |

`wrangler.jsonc` ma dwie części. **Główna (na górze) służy tylko do pracy na komputerze — nie zmieniaj jej.** Wszystko dla produkcji jest w `env.production`, a każde polecenie dla produkcji ma `--env production`.

## 1. Plan Workers Paid

- **Co zrobić:** w panelu [dash.cloudflare.com](https://dash.cloudflare.com) wejdź w Workers & Pages → Plans i włącz plan Workers Paid (ok. 5 USD miesięcznie) **[do sprawdzenia: cena i nazwa menu]**. Darmowy plan ma za mały limit czasu procesora i zapytań do bazy.
- **Udało się, gdy:** w sekcji planu widzisz „Paid”.

## 2. Domena

- **Co zrobić:** kup domenę w Cloudflare (Domain Registration) albo dodaj istniejącą (Add a domain) i ustaw u dotychczasowego sprzedawcy serwery nazw podane przez Cloudflare. Możesz użyć subdomeny, np. `galeria.twojadomena.pl` — nie twórz dla niej ręcznie rekordu DNS, zrobi to deploy.
- **Wyłącz dla tej domeny** (inaczej Cloudflare wstrzykuje skrypty lub zmienia stronę, a strona prywatności przestaje mówić prawdę): **Web Analytics**, **Rocket Loader**, **Email Address Obfuscation**, a także **Bot Fight Mode** (dokłada ciasteczko) **[do sprawdzenia: gdzie te przełączniki są w panelu]**.
- **Włącz dla tej domeny „Always Use HTTPS”** (SSL/TLS → Edge Certificates) **[do sprawdzenia: miejsce w panelu]**. Bez tego pierwsze wejście po `http://` szłoby bez szyfrowania.
- **Udało się, gdy:** domena ma w panelu status „Active”.

Kody QR drukuj dopiero z docelową domeną: zmiana domeny psuje wydrukowane kody.

## 3. Logowanie narzędzia Wrangler

```bash
npx wrangler login
npx wrangler whoami
```

- **Udało się, gdy:** `whoami` pokazuje Twój e-mail i konto.

## 4. Baza D1 w Unii Europejskiej

```bash
npx wrangler d1 create event-gallery --jurisdiction eu
```

- Jeśli Wrangler zapyta, czy dopisać bazę do konfiguracji, odpowiedz **nie**.
- **Skąd wartość:** polecenie wypisze `database_id`. Wklej go do `wrangler.jsonc` w **`env.production` → `d1_databases`** (nie na górze pliku).
- **Udało się, gdy:** `npx wrangler d1 list` pokazuje `event-gallery`.

Regionu nie da się zmienić po utworzeniu.

## 5. Bucket R2 w Unii Europejskiej

```bash
npx wrangler r2 bucket create event-gallery-media --jurisdiction eu
```

- Na pytanie o dopisanie do konfiguracji odpowiedz **nie**. Jeśli konto nie ma jeszcze R2, włącz je w panelu (R2 Object Storage).
- **Udało się, gdy:** `npx wrangler r2 bucket list --jurisdiction eu` pokazuje `event-gallery-media`.
- Bucket ma zostać prywatny: **nie włączaj** publicznego adresu `r2.dev` ani własnej domeny bucketu.

## 6. Token R2 tylko na ten jeden bucket

- **Co zrobić:** panel → R2 → Manage API Tokens → Create API Token **[do sprawdzenia: nazwy przycisków]**. Uprawnienie **Object Read & Write**, zakres: **tylko `event-gallery-media`**.
- **Skąd wartości:** po utworzeniu zobaczysz **Access Key ID** i **Secret Access Key** (Secret tylko raz — zapisz w menedżerze haseł) oraz adres `https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com`. `ACCOUNT_ID` pokazuje też `npx wrangler whoami`.
- **Udało się, gdy:** masz obie wartości zapisane, a token na liście ma zakres jednego bucketu.

## 7. Uzupełnij konfigurację

W `wrangler.jsonc`, tylko w `env.production`:

- `routes[0].pattern` → Twoja domena (bez `https://`),
- `APP_URL` → `https://` + ta sama domena,
- `R2_S3_ENDPOINT` → podstaw `ACCOUNT_ID`,
- `CRON_MODE` zostaw jako `report`.

W `r2-cors.json` w `origins` wpisz to samo co w `APP_URL` (bez ukośnika na końcu).

- **Udało się, gdy:** `npm run test -- deploy-config` przechodzi, a w `env.production` i `r2-cors.json` nie ma już `<ACCOUNT_ID>` ani `example.com` (`<TEAM>` i `<ACCESS_AUD>` uzupełnisz w kroku 8).

## 8. Cloudflare Access — logowanie do panelu (przed deployem!)

Panel usuwa zdjęcia i wpisy. Access sprawia, że wejdziesz do niego tylko Ty.

- **Co zrobić:** panel → **Zero Trust** (przy pierwszym wejściu wybierasz **nazwę zespołu** — to `<TEAM>`; plan darmowy wystarcza) → Access → Applications → Add an application → **Self-hosted**.
  - Adresy aplikacji (dwa wpisy, ta sama domena): ścieżka `admin` oraz ścieżka `api/admin`. **[do sprawdzenia: czy wpis obejmuje też podstrony; sprawdzisz to w kroku 13]**
  - **Session Duration: 24 godziny** (eksport dużego wydarzenia może trwać długo).
  - Polityka: Action **Allow**, Include → **Emails** → Twój e-mail (i ewentualnie drugiej osoby). Logowanie kodem na e-mail (One-time PIN) wystarczy.
- **Skąd wartości:** w ustawieniach aplikacji skopiuj **Application Audience (AUD) Tag**.
- Wpisz do `env.production`: `ACCESS_TEAM_DOMAIN` = `https://<TEAM>.cloudflareaccess.com`, `ACCESS_AUD` = skopiowany AUD.
- **Udało się, gdy:** aplikacja jest na liście z obiema ścieżkami.

Aplikacja dodatkowo sama sprawdza podpis z Access, więc przy błędzie w tym kroku panel odpowie 404 zamiast się otworzyć.

## 9. Sekrety

Trzy wartości, których nie ma w plikach. Sekret do skrótów adresów wygeneruj losowo (co najmniej 32 znaki) i zapisz w menedżerze haseł:

```bash
openssl rand -base64 48
```

```bash
npx wrangler secret put R2_ACCESS_KEY_ID --env production
npx wrangler secret put R2_SECRET_ACCESS_KEY --env production
npx wrangler secret put UPLOADER_HASH_SECRET --env production
```

Każde polecenie poprosi o wklejenie wartości. Przy pierwszym Wrangler zapyta, czy utworzyć Workera `event-gallery` — odpowiedz **tak** **[do sprawdzenia]**.

- **Udało się, gdy:** `npx wrangler secret list --env production` pokazuje trzy nazwy.

## 10. CORS bucketu

Pozwala stronie z Twojej domeny wysyłać i pobierać pliki prosto z R2.

```bash
npx wrangler r2 bucket cors set event-gallery-media --file r2-cors.json --jurisdiction eu
npx wrangler r2 bucket cors list event-gallery-media --jurisdiction eu
```

- **Udało się, gdy:** lista pokazuje Twoją domenę i metody `PUT, GET, HEAD`.

W panelu Cloudflare reguła CORS ma inny format (`AllowedOrigins` itd.) — plik `r2-cors.json` działa z poleceniem, nie z polem w panelu.

## 11. Tabele w bazie

```bash
npm run check
npx wrangler d1 migrations apply DB --env production --remote
```

- **Udało się, gdy:** wszystkie migracje mają ✅. Sprawdź też, że polecenie pisze o bazie zdalnej (`remote`).

## 12. Deploy

```bash
npx opennextjs-cloudflare build
npx opennextjs-cloudflare deploy --env production
```

- Nie pomijaj `--env production`: bez niego wyślesz konfigurację lokalną (aplikacja pod nią nikogo nie wpuści).
- Nie trzymaj sekretów w plikach `.env*` — budowanie mogłoby dołączyć je do paczki.
- **Udało się, gdy:** polecenie kończy się adresem Twojej domeny. Certyfikat dla nowej domeny może pojawić się po kilku minutach.

## 13. Lista kontrolna po wdrożeniu

- [ ] `https://galeria.example.com/api/health` pokazuje `{"ok":true,"storage":"r2"}`. Jeśli widzisz 503, uruchom `npx wrangler tail --env production`, odśwież adres i przeczytaj, której zmiennej brakuje. (`tail` pokazuje adresy z tokenami wydarzeń — nie wklejaj jego wyniku nigdzie.)
- [ ] W oknie prywatnym `/admin`, `/admin/events/new` i `/api/admin/session` prowadzą na logowanie `cloudflareaccess.com`.
- [ ] Po zalogowaniu panel działa; obcy adres e-mail nie dostaje się do środka.
- [ ] Adres `…workers.dev` i podglądy wersji nie działają (panel Workera → Settings → Domains & Routes: tylko Twoja domena).
- [ ] Utwórz wydarzenie testowe, zeskanuj kod QR telefonem **przez sieć komórkową**, wyślij zdjęcie i film.
- [ ] Na drugim telefonie zapisz je do galerii; na komputerze pobierz ZIP i paczkę w eksporcie.
- [ ] Księga gości: wpis ze zdjęciem, druk do PDF, kod QR z filmu.
- [ ] W konsoli przeglądarki (F12) nie ma błędów „Content Security Policy”.
- [ ] Zostaw otwartą galerię ponad godzinę: miniatury i pobieranie nadal działają.
- [ ] `http://galeria.example.com` samo przechodzi na `https://`.
- [ ] Workers → `event-gallery` → Logs: otwórz wpis z żądania gościa i sprawdź, że nigdzie (także w szczegółach) nie ma adresu z tokenem wydarzenia.
- [ ] Pozostałe punkty **[8b]** i testy na telefonach z `docs/PLAN.md`.

## 14. Jak cofnąć wersję

```bash
npx wrangler deployments list --env production
npx wrangler rollback --env production
```

- **Udało się, gdy:** strona działa jak przed ostatnim deployem.
- Cofnięcie dotyczy tylko kodu i konfiguracji Workera. **Nie cofa bazy ani plików.** Zanim cofniesz wersję, sprawdź w `drizzle/`, czy nowe migracje niczego nie usunęły (`DROP`): wtedy starszy kod może nie działać. Nie przywracaj bazy z kopii (D1 Time Travel) bez zastanowienia: stracisz to, co goście dodali później **[do sprawdzenia]**.

## 15. Włączenie kasowania przez cron

Raz na dobę (03:17 UTC) Worker sprząta. Na początku tylko liczy (`CRON_MODE=report`) i niczego nie rusza.

- **Co zrobić:** po kilku nocach zajrzyj w Workers → `event-gallery` → Logs i znajdź wpisy `cron {...}` **[do sprawdzenia: gdzie w panelu]**. Liczby mówią, co zostałoby zrobione:
  - `rescued` — kompletne, niepotwierdzone wysyłki starsze niż 45 dni, które trafią do akceptacji,
  - `removed` — niekompletne wysyłki starsze niż 45 dni do usunięcia,
  - `objects` — pliki po usuniętych wydarzeniach,
  - `attempts` — próby hasła starsze niż godzina,
  - `errors` — powinno być 0.
- Jeśli liczby mają sens (na nowej instalacji same zera), zmień `CRON_MODE` na `"delete"` w `env.production` i powtórz krok 12.
- **Udało się, gdy:** następny wpis ma `"mode":"delete"` i `"errors":0`.

Zrób to przed pierwszym prawdziwym wydarzeniem: strona prywatności mówi, że niepełne wysyłki usuwamy po 45 dniach.

Cron nigdy nie usuwa przyjętych zdjęć i filmów, wpisów ani wydarzeń.

## 16. Alert budżetowy

- **Co zrobić:** panel → Manage Account → Billing → Billing Notifications (albo Notifications → Add → Usage Based Billing) i ustaw powiadomienie na e-mail, np. od 10 USD **[do sprawdzenia: nazwy i dostępność]**. To tylko powiadomienie — nie zatrzymuje naliczania.
- **Udało się, gdy:** powiadomienie jest na liście i ma Twój e-mail.

## Kolejne wdrożenia

```bash
npm ci
npm run check
npx wrangler d1 migrations apply DB --env production --remote
npx opennextjs-cloudflare build
npx opennextjs-cloudflare deploy --env production
```

Nie wdrażaj w trakcie imprezy.
