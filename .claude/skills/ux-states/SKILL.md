---
name: ux-states
description: Checklist stanów UX dla każdego widoku i akcji w Event Gallery. Używaj przy implementacji i review każdego ekranu, formularza lub akcji asynchronicznej.
---

# UX states — checklist

## Każdy widok z danymi

- [ ] **Loading**: skeleton w kształcie docelowej treści (siatka miniatur, karty), nie sam spinner.
- [ ] **Empty**: tekst co tu będzie + główna akcja (np. „Nikt jeszcze nie dodał zdjęć” + „Dodaj pierwsze”).
- [ ] **Error**: zrozumiały komunikat po polsku + „Spróbuj ponownie”. Bez kodów technicznych dla gościa.
- [ ] **Success / dane**: plus aktualizacja bez przeładowania (polling).

## Każda akcja asynchroniczna (przycisk, formularz, upload)

- [ ] Przycisk zablokowany i z informacją podczas wykonywania („Wysyłanie…”).
- [ ] Brak możliwości podwójnego wysłania.
- [ ] Błąd przy polu (walidacja per pole z `field` z API) lub ogólny pod formularzem.
- [ ] Potwierdzenie sukcesu (zmiana stanu w UI, krótki toast).
- [ ] Akcje nieodwracalne (usuń, nowy link) z potwierdzeniem i jasnym opisem skutków.

## Upload (szczególnie)

- [ ] Postęp całości i każdego pliku.
- [ ] Stan „czeka na sieć” i automatyczne ponowienie.
- [ ] Konkretne komunikaty: za duży plik, film za długi, nieobsługiwany format, upload zamknięty.
- [ ] Ostrzeżenie przed zamknięciem strony z niewysłanymi plikami.

## Dostępność i dotyk

- [ ] Cele dotyku ≥ 44 px, główne przyciski 56 px, na dole ekranu na mobile.
- [ ] `<button>` / `<a href>` / `<label>`; `aria-label` na przyciskach z samą ikoną.
- [ ] Kontrast tekstu ≥ 4.5:1 (także szare podpisy).
- [ ] Fokus widoczny, obsługa klawiatury na desktopie (viewer: strzałki, Esc).
- [ ] Działa przy szerokości 360 px i przy powiększonej czcionce systemowej.
