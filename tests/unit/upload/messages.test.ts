import { describe, expect, it } from "vitest";
import { durabilityMessage, uploadNotices } from "@/features/upload/messages";
import type { UploadItem, UploadStatus } from "@/features/upload/queue";
import type { UploadPayload } from "@/features/upload/transport";
import type { SaveState } from "@/features/upload/vault";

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
  uploadNotices(list, saved, {
    elsewhere,
    resumed: new Set(resumed.map((item) => item.id)),
  }).map((notice) => notice.text);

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
      "Link się zmienił. Otwórz nowy link albo kod QR, a wyślemy 5 plików.",
      "1 plik wysyła się w innej karcie.",
    ]);
    expect(texts(items(2, "rejected", true))).toEqual([
      "2 plików nie zdążyliśmy zapisać. Dodaj je ponownie.",
    ]);
    expect(texts(items(3, "queued"))).toEqual([]);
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
