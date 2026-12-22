---
name: new-feature
description: Pełny pipeline nowej funkcjonalności lub fazy z docs/PLAN.md (planner → implementer → test-writer → code-reviewer z pętlą poprawek). Użyj, gdy użytkownik wpisze /new-feature <opis lub numer fazy>.
---

# New feature pipeline

Wejście: opis funkcjonalności albo numer fazy z `docs/PLAN.md` (np. „Faza 2”).

1. **Plan**: wywołaj agenta `planner` z opisem i odpowiednim fragmentem `docs/PLAN.md`. Pokaż plan użytkownikowi w skrócie. Jeśli planner zgłosił pytania, zadaj je i poczekaj na odpowiedź.
2. **Implementacja**: wywołaj `implementer` z pełnym planem.
3. **Testy**: wywołaj `test-writer` z listą zmienionych plików. Jeśli zgłosi błędy aplikacji, przekaż je do `implementer` i wróć do kroku 3.
4. **Review**: wywołaj `code-reviewer`.
   - `APPROVED` → krok 5.
   - `CHANGES_REQUESTED` → przekaż sekcję CRITICAL do `implementer`, potem ponownie krok 3 i 4.
   - Maksymalnie 3 iteracje kroków 3–4. Po trzeciej zatrzymaj się i opisz użytkownikowi, co zostało nierozwiązane.
5. **Zamknięcie**: uruchom `npm run check` (lint, typecheck, test, knip, dupes) — musi przejść bez błędów, zaznacz zrobione checkboxy w `docs/PLAN.md`, podsumuj zmiany w 3–5 punktach i zaproponuj treść commita (nie commituj bez prośby).
