import { LIMIT_NAMES, LIMITS } from "@/lib/validation/limits";
import { describe, expect, it } from "vitest";
import { expectRejectedField } from "../../helpers/schema";
import {
  createEventSchema,
  eventSettingsSchema,
} from "@/lib/validation/events";

const valid = {
  name: "Wesele Ani",
  type: "wedding",
  eventDate: "2028-06-17",
  intent: "active",
};

const defaultLimitFields = Object.fromEntries(
  LIMIT_NAMES.map((name) => [name, String(LIMITS[name].default)]),
);

describe("createEventSchema", () => {
  it("akceptuje poprawne dane i przycina nazwę", () => {
    const result = createEventSchema.parse({
      ...valid,
      name: "  Wesele Ani  ",
    });
    expect(result).toEqual({
      ...valid,
      name: "Wesele Ani",
      allowDownload: false,
    });
  });

  it("traktuje pustą datę jako brak daty", () => {
    expect(
      createEventSchema.parse({ ...valid, eventDate: "" }).eventDate,
    ).toBeUndefined();
  });

  it.each([
    [{ name: "A" }, "name"],
    [{ name: "x".repeat(81) }, "name"],
    [{ type: "party" }, "type"],
    [{ eventDate: "17.06.2028" }, "eventDate"],
    [{ intent: "closed" }, "intent"],
  ])("odrzuca %j (pole %s)", (override, field) => {
    expectRejectedField(createEventSchema, { ...valid, ...override }, field);
  });

  it("zwraca polski komunikat dla zbyt krótkiej nazwy", () => {
    const result = createEventSchema.safeParse({ ...valid, name: "A" });
    expect(result.error?.issues[0]?.message).toBe(
      "Nazwa musi mieć co najmniej 2 znaki.",
    );
  });

  it("czyta checkbox pobierania z formularza", () => {
    const parsed = createEventSchema.parse({ ...valid, allowDownload: "on" });
    expect(parsed.allowDownload).toBe(true);
  });
});

describe("eventSettingsSchema", () => {
  const valid = {
    id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    name: "Wesele",
    type: "wedding",
    eventDate: "",
    status: "active",
    uploadClosesAt: "",
    ...defaultLimitFields,
    showAuthor: "on",
  };

  it("zamienia pola formularza na wartości", () => {
    expect(eventSettingsSchema.parse(valid)).toMatchObject({
      uploadClosesAt: null,
      maxVideoSeconds: 60,
      showAuthor: true,
      allowDownload: false,
    });
    expect(
      eventSettingsSchema.parse({
        ...valid,
        uploadClosesAt: "2028-06-17T21:00",
      }).uploadClosesAt,
    ).toBe(Date.UTC(2028, 5, 17, 19));
  });

  it.each([
    ["maxVideoSeconds", "4"],
    ["maxVideoSeconds", "601"],
    ["maxVideoSeconds", "5.5"],
    ["maxVideoSeconds", ""],
    ["uploadClosesAt", "jutro"],
    ["uploadClosesAt", "2028-13-01T10:00"],
    ["status", "archived"],
    ["name", "A"],
    ["photoMb", "101"],
    ["videoMb", "501"],
    ["wishMaxChars", "99"],
    ["sharePackFiles", "0"],
    ["zipPackMb", ""],
  ])("odrzuca %s=%j", (field, value) => {
    expectRejectedField(
      eventSettingsSchema,
      { ...valid, [field]: value },
      field,
    );
  });
});

describe("limit sieci i gościa", () => {
  const base = {
    id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    name: "Wesele",
    type: "wedding",
    eventDate: "",
    status: "active",
    uploadClosesAt: "",
    ...defaultLimitFields,
  };
  const parse = (guest: string, network: string) =>
    eventSettingsSchema.safeParse({
      ...base,
      uploadsPerGuestHour: guest,
      uploadsPerNetworkHour: network,
    });

  it("sieć równa gościowi jest dozwolona", () => {
    expect(parse("500", "500").success).toBe(true);
  });

  it("niższy limit sieci to błąd przy polu sieci", () => {
    expect(parse("501", "500").error?.issues).toMatchObject([
      {
        path: ["uploadsPerNetworkHour"],
        message: "Limit sieci nie może być niższy niż limit na gościa.",
      },
    ]);
  });
});

describe("data zamknięcia z niepełnym rokiem", () => {
  it.each(["0002-06-17T21:00", "0202-06-17T21:00"])(
    "%s: komunikat zamiast wyjątku",
    (uploadClosesAt) => {
      const result =
        eventSettingsSchema.shape.uploadClosesAt.safeParse(uploadClosesAt);
      expect(result.error?.issues[0].message).toBe("Podaj datę i godzinę.");
    },
  );
});
