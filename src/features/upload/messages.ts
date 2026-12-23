/** Teksty o niewysłanych plikach (pasek i karta postępu), z odmianą liczebników. */
import { pluralPl } from "@/lib/format/plural";
import { isPending, isUnsent, type UploadItem } from "./queue";
import type { RestoreState } from "./restore";
import type { UploadPayload } from "./transport";
import type { SaveState } from "./vault";

type Items = readonly UploadItem<UploadPayload>[];
type States = ReadonlyMap<string, SaveState>;

const count = (n: number, forms: [string, string, string]) =>
  `${n} ${pluralPl(n, forms)}`;
const FILES: [string, string, string] = ["plik", "pliki", "plików"];

const KEEP_OPEN =
  "Nie zamykaj tej strony, dopóki wysyłanie się nie skończy. Przy słabym zasięgu ponowimy automatycznie.";
const SAVING = "Zapisujemy pliki w telefonie. Nie zamykaj jeszcze strony.";
const SAVED =
  "Jeśli zamkniesz stronę, wysyłanie stanie, a pliki poczekają w tym telefonie. Wróć tu, żeby dokończyć. Nie dotyczy trybu prywatnego.";

/** Co się stanie z niewysłanymi plikami po zamknięciu strony. */
export function durabilityMessage(items: Items, states: States): string {
  const unsent = items.filter(isUnsent);
  if (unsent.some((item) => states.get(item.id) === "saving")) return SAVING;
  const lost = unsent.filter((item) => states.get(item.id) !== "saved").length;
  if (lost === 0) return SAVED;
  const verb = pluralPl(lost, ["poczeka", "poczekają", "poczeka"]);
  return `${KEEP_OPEN} ${count(lost, FILES)} nie ${verb} w telefonie.`;
}

export type Notice = { text: string; canReopen?: boolean };

export function staleLinkMessage(files: number): string {
  return `Link się zmienił. Otwórz nowy link albo kod QR, a wyślemy ${count(files, FILES)}.`;
}

/** Linie paska na stronach wydarzenia. */
export function uploadNotices(
  items: Items,
  states: States,
  restored: RestoreState,
): Notice[] {
  const notices: Notice[] = [];
  const gone = items.filter((item) => item.status === "gone");
  const closed = items.filter((item) => item.status === "closed");
  const resumed = items.filter((item) => restored.resumed.has(item.id));
  const resuming = resumed.filter(
    (item) =>
      isPending(item) && item.status !== "gone" && item.status !== "closed",
  ).length;
  const sent = resumed.filter((item) => item.status === "done").length;
  const lost = items.filter(
    (item) => item.payload.unclaimed && item.status === "rejected",
  ).length;

  if (gone.length) {
    notices.push({ text: staleLinkMessage(gone.length) });
  }
  if (closed.length) {
    const n = closed.length;
    const verb = pluralPl(n, ["czeka", "czekają", "czeka"]);
    const where = closed.every((item) => states.get(item.id) === "saved")
      ? "w tym telefonie"
      : "na tej stronie";
    notices.push({
      text: `Dodawanie jest zamknięte. ${count(n, FILES)} ${verb} ${where}.`,
      canReopen: true,
    });
  }
  if (resuming) {
    notices.push({
      text: `Wznowiono wysyłanie ${count(resuming, ["pliku", "plików", "plików"])}.`,
    });
  } else if (sent && !gone.length && !closed.length) {
    notices.push({
      text: `Wysłano ${count(sent, ["zaległy plik", "zaległe pliki", "zaległych plików"])}.`,
    });
  }
  if (restored.elsewhere) {
    const n = restored.elsewhere;
    const verb = pluralPl(n, ["wysyła", "wysyłają", "wysyła"]);
    notices.push({ text: `${count(n, FILES)} ${verb} się w innej karcie.` });
  }
  if (lost) {
    notices.push({
      text: `${count(lost, ["pliku", "plików", "plików"])} nie zdążyliśmy zapisać. Dodaj ${lost === 1 ? "go" : "je"} ponownie.`,
    });
  }
  return notices;
}
