import { describe, expect, it } from "vitest";
import { durabilityMessage, uploadNotices } from "@/features/upload/messages";
import type { UploadItem, UploadStatus } from "@/features/upload/queue";
import type { UploadPayload } from "@/features/upload/transport";
import type { SaveState } from "@/features/upload/vault";
import { parseEventLimits, guestLimits, MB } from "@/lib/validation/limits";

const LIMITS_NOW = guestLimits({
  limits: parseEventLimits(null),
  maxVideoSeconds: 60,
});

const items = (count: number, status: UploadStatus, unclaimed = false) =>
  Array.from(
    { length: count },
    (_, index) =>
      ({
        id: `${status}-${index}`,
        status,
        payload: { unclaimed },
      }) as UploadItem<UploadPayload>,
  );

const states = (list: UploadItem[], state: SaveState) =>
  new Map(list.map((item) => [item.id, state]));

const texts = (
  list: UploadItem<UploadPayload>[],
  resumed: UploadItem[] = [],
  elsewhere = 0,
  saved = states(list, "saved"),
) =>
  uploadNotices(
    list,
    saved,
    {
      elsewhere,
      elsewhereShrunk: false,
      resumed: new Set(resumed.map((item) => item.id)),
    },
    LIMITS_NOW,
  ).map((notice) => notice.text);

const GONE =
  "Ten link już nie działa. Organizator mógł zmienić link albo usunąć wydarzenie. Jeśli dostaniesz nowy link albo kod QR, otwórz go";

describe("uploadNotices", () => {
  it.each([
    [1, "Wznowiono wysyłanie 1 pliku.", "Wysłano 1 zaległy plik."],
    [2, "Wznowiono wysyłanie 2 plików.", "Wysłano 2 zaległe pliki."],
    [5, "Wznowiono wysyłanie 5 plików.", "Wysłano 5 zaległych plików."],
  ])("wznowione (%i)", (count, running, finished) => {
    const queued = items(count, "queued");
    expect(texts(queued, queued)).toEqual([running]);
    const done = items(count, "done");
    expect(texts(done, done)).toEqual([finished]);
  });

  it("zamknięte, zmieniony link, inna karta i utracone", () => {
    const closed = items(2, "closed");
    expect(texts(closed, closed)).toEqual([
      "Dodawanie jest zamknięte. 2 pliki czekają w tym telefonie.",
    ]);
    expect(texts(closed, [], 0, states(closed, "unsaved"))).toEqual([
      "Dodawanie jest zamknięte. 2 pliki czekają na tej stronie.",
    ]);
    expect(texts(items(5, "gone"), [], 1)).toEqual([
      `${GONE}, a wyślemy 5 plików.`,
      "1 plik wysyła się w innej karcie.",
    ]);
    expect(texts(items(2, "rejected", true))).toEqual([
      "2 plików nie zdążyliśmy zapisać. Dodaj je ponownie.",
    ]);
    expect(texts(items(3, "queued"))).toEqual([]);
  });

  it("nieudane i ponad limit nie są przemilczane", () => {
    expect(texts(items(1, "failed"))).toEqual(["1 plik czeka na „Ponów”."]);
    const refused = items(2, "rejected").map((item) => ({
      ...item,
      limit: {},
      sizeBytes: 40 * MB,
      payload: { mime: "image/jpeg" as const } as UploadPayload,
    }));
    expect(texts(refused)).toEqual(["2 pliki przekraczają limit wydarzenia."]);
    // Po podniesieniu limitu ten, który się mieści, czeka na „Ponów”.
    refused[0].sizeBytes = 20 * MB;
    expect(texts(refused)).toEqual([
      "1 plik czeka na „Ponów”.",
      "1 plik przekracza limit wydarzenia.",
    ]);
  });

  it("malejąca liczba plików w innej karcie: bez liczby", () => {
    const notices = uploadNotices(
      [],
      new Map(),
      { elsewhere: 1, elsewhereShrunk: true, resumed: new Set() },
      LIMITS_NOW,
    );
    expect(notices).toEqual([
      { text: "Reszta plików wysyła się w innej karcie." },
    ]);
  });

  it("przy zmienionym linku obiecuje tylko zapisane", () => {
    const gone = items(3, "gone");
    expect(texts(gone, [], 0, new Map([["gone-0", "saved"]]))).toEqual([
      `${GONE}, a wyślemy 1 plik. 2 plików nie zapisaliśmy w telefonie. Dodaj je tam ponownie.`,
    ]);
    expect(texts(items(1, "gone"), [], 0, new Map())).toEqual([
      `${GONE}. 1 pliku nie zapisaliśmy w telefonie. Dodaj go tam ponownie.`,
    ]);
  });

  it.each([
    [1, "Brak internetu. 1 plik czeka na połączenie."],
    [2, "Brak internetu. 2 pliki czekają na połączenie."],
    [5, "Brak internetu. 5 plików czeka na połączenie."],
  ])("odtworzone bez sieci (%i)", (count, text) => {
    const offline = items(count, "offline");
    expect(texts(offline, offline)).toEqual([text]);
  });

  it("liczba wznowionych nie zmienia się z każdym plikiem", () => {
    const list = [...items(4, "done"), ...items(1, "uploading")];
    expect(texts(list, list)).toEqual(["Wznowiono wysyłanie 5 plików."]);
  });
});

describe("durabilityMessage", () => {
  const queued = items(2, "queued");

  it("obiecuje trwałość tylko po zapisie wszystkich niewysłanych", () => {
    expect(durabilityMessage(queued, states(queued, "saving"))).toMatch(
      /Nie zamykaj jeszcze strony/,
    );
    expect(durabilityMessage(queued, states(queued, "saved"))).toMatch(
      /pliki poczekają w tym telefonie.*trybu prywatnego/,
    );
    expect(durabilityMessage(queued, new Map())).toBe(
      "Nie zamykaj tej strony, dopóki wysyłanie się nie skończy. Przy słabym zasięgu ponowimy automatycznie. 2 pliki nie poczekają w telefonie.",
    );
  });
});
