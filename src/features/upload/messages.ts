/** Teksty o niewysłanych plikach (pasek i karta postępu), z odmianą liczebników. */
import { pluralPl } from "@/lib/format/plural";
import type { GuestLimits } from "@/lib/validation/limits";
import { checkMediaFile } from "@/lib/validation/media";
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

const LINK_GONE =
  "Ten link już nie działa. Organizator mógł zmienić link albo usunąć wydarzenie.";

export type Notice = { text: string; canReopen?: boolean };

/** Obiecujemy tylko pliki zapisane w telefonie (albo już wysłane). */
export function staleLinkMessage(safe: number, unsaved: number): string {
  // Nie wiemy, czy link zmieniono, czy wydarzenie usunięto.
  const open = `${LINK_GONE} Jeśli dostaniesz nowy link albo kod QR, otwórz go`;
  const promise = safe
    ? `${open}, a wyślemy ${count(safe, FILES)}.`
    : `${open}.`;
  if (!unsaved) return promise;
  return `${promise} ${count(unsaved, ["pliku", "plików", "plików"])} nie zapisaliśmy w telefonie. Dodaj ${unsaved === 1 ? "go" : "je"} tam ponownie.`;
}

/** Odrzucony przez limit, który organizator zdążył od tego czasu podnieść. */
export function fitsLimitsNow(
  item: UploadItem<UploadPayload>,
  limits: GuestLimits,
): boolean {
  const { limit, payload, sizeBytes } = item;
  return (
    limit !== undefined &&
    checkMediaFile(
      { mime: payload.mime, sizeBytes, durationS: limit.durationS },
      limits,
    ) === null
  );
}

/** Linie paska na stronach wydarzenia. */
export function uploadNotices(
  items: Items,
  states: States,
  restored: RestoreState,
  limits: GuestLimits,
): Notice[] {
  const notices: Notice[] = [];
  const gone = items.filter((item) => item.status === "gone");
  const closed = items.filter((item) => item.status === "closed");
  const resumed = items.filter((item) => restored.resumed.has(item.id));
  const active = resumed.filter(
    (item) =>
      isPending(item) && item.status !== "gone" && item.status !== "closed",
  );
  const offline =
    active.length > 0 && active.every((item) => item.status === "offline");
  // Liczba początkowa, żeby czytnik nie ogłaszał każdego pliku.
  const resuming = active.length && !offline ? resumed.length : 0;
  const sent = resumed.filter((item) => item.status === "done").length;
  const lost = items.filter(
    (item) => item.payload.unclaimed && item.status === "rejected",
  ).length;

  if (gone.length) {
    const safe = gone.filter(
      (item) => item.payload.sent || states.get(item.id) === "saved",
    ).length;
    notices.push({ text: staleLinkMessage(safe, gone.length - safe) });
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
  if (offline) {
    const n = active.length;
    const verb = pluralPl(n, ["czeka", "czekają", "czeka"]);
    notices.push({
      text: `Brak internetu. ${count(n, FILES)} ${verb} na połączenie.`,
    });
  } else if (resuming) {
    notices.push({
      text: `Wznowiono wysyłanie ${count(resuming, ["pliku", "plików", "plików"])}.`,
    });
  } else if (sent && !gone.length && !closed.length) {
    notices.push({
      text: `Wysłano ${count(sent, ["zaległy plik", "zaległe pliki", "zaległych plików"])}.`,
    });
  }
  // Te pliki same nie ruszą, więc pasek nie może o nich milczeć.
  // Także odrzucone przez limit, który organizator zdążył podnieść.
  const failed = items.filter(
    (item) => item.status === "failed" || fitsLimitsNow(item, limits),
  ).length;
  if (failed) {
    const verb = pluralPl(failed, ["czeka", "czekają", "czeka"]);
    notices.push({ text: `${count(failed, FILES)} ${verb} na „Ponów”.` });
  }
  const overLimit = items.filter(
    (item) => item.limit && !fitsLimitsNow(item, limits),
  ).length;
  if (overLimit) {
    const verb = pluralPl(overLimit, [
      "przekracza",
      "przekraczają",
      "przekracza",
    ]);
    notices.push({
      text: `${count(overLimit, FILES)} ${verb} limit wydarzenia.`,
    });
  }
  if (restored.elsewhere) {
    const n = restored.elsewhere;
    const verb = pluralPl(n, ["wysyła", "wysyłają", "wysyła"]);
    // Bez liczby, gdy maleje: nie obiecuje więcej, niż zostało, a czytnik
    // nie słyszy każdego pliku.
    notices.push({
      text: restored.elsewhereShrunk
        ? "Reszta plików wysyła się w innej karcie."
        : `${count(n, FILES)} ${verb} się w innej karcie.`,
    });
  }
  if (lost) {
    notices.push({
      text: `${count(lost, ["pliku", "plików", "plików"])} nie zdążyliśmy zapisać. Dodaj ${lost === 1 ? "go" : "je"} ponownie.`,
    });
  }
  return notices;
}
