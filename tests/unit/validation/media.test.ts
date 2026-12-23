import { describe, expect, it } from "vitest";
import {
  checkMediaFile,
  createUploadSchema,
  mediaExtension,
  mediaKind,
  resolveMime,
} from "@/lib/validation/media";

const MB = 1024 * 1024;
const limits = { photoMb: 30, videoMb: 200, maxVideoSeconds: 60 };

describe("resolveMime", () => {
  it.each([
    [{ type: "image/jpeg", name: "a.jpg" }, "image/jpeg"],
    [{ type: "IMAGE/PNG", name: "a.png" }, "image/png"],
    [{ type: "", name: "IMG_1234.HEIC" }, "image/heic"],
    [{ type: "", name: "film.MOV" }, "video/quicktime"],
    [{ type: "application/octet-stream", name: "clip.mp4" }, "video/mp4"],
    [{ type: "text/plain", name: "notes.txt" }, null],
    [{ type: "image/gif", name: "a.gif" }, null],
  ])("%j → %s", (file, mime) => {
    expect(resolveMime(file)).toBe(mime);
  });
});

describe("mediaKind / mediaExtension", () => {
  it("rozpoznaje rodzaj i rozszerzenie", () => {
    expect(mediaKind("image/heic")).toBe("photo");
    expect(mediaKind("video/quicktime")).toBe("video");
    expect(mediaExtension("video/quicktime")).toBe("mov");
    expect(mediaExtension("image/jpeg")).toBe("jpg");
  });
});

describe("checkMediaFile", () => {
  it("akceptuje zdjęcie i film w limitach", () => {
    expect(
      checkMediaFile({ mime: "image/jpeg", sizeBytes: 5 * MB }, limits),
    ).toBeNull();
    expect(
      checkMediaFile(
        { mime: "video/mp4", sizeBytes: 150 * MB, durationS: 60.3 },
        limits,
      ),
    ).toBeNull();
  });

  it("odrzuca nieobsługiwany format", () => {
    expect(checkMediaFile({ mime: null, sizeBytes: 1 }, limits)?.code).toBe(
      "UNSUPPORTED_TYPE",
    );
  });

  it("odrzuca za duże pliki z limitem zależnym od rodzaju", () => {
    expect(
      checkMediaFile({ mime: "image/jpeg", sizeBytes: 31 * MB }, limits),
    ).toMatchObject({
      code: "FILE_TOO_LARGE",
      message: "Plik jest za duży (maks. 30 MB).",
    });
    expect(
      checkMediaFile({ mime: "video/mp4", sizeBytes: 201 * MB }, limits)
        ?.message,
    ).toBe("Plik jest za duży (maks. 200 MB).");
  });

  it("odrzuca za długi film według limitu wydarzenia", () => {
    expect(
      checkMediaFile(
        { mime: "video/mp4", sizeBytes: MB, durationS: 61 },
        limits,
      ),
    ).toMatchObject({
      code: "VIDEO_TOO_LONG",
      message: "Film jest za długi (maks. 60 s).",
    });
    expect(
      checkMediaFile(
        { mime: "video/mp4", sizeBytes: MB, durationS: 61 },
        { ...limits, maxVideoSeconds: 120 },
      ),
    ).toBeNull();
  });
});

describe("createUploadSchema", () => {
  const valid = {
    mime: "image/jpeg",
    sizeBytes: 1000,
    guestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    thumbSizeBytes: 40_000,
  };

  it("akceptuje minimalne dane", () => {
    expect(createUploadSchema.safeParse(valid).success).toBe(true);
  });

  it.each([
    { mime: "image/gif" },
    { sizeBytes: 0 },
    { sizeBytes: 1.5 },
    { guestId: "nie-uuid" },
    { guestName: "x".repeat(61) },
    { thumbSizeBytes: 0 },
  ])("odrzuca %j", (override) => {
    expect(
      createUploadSchema.safeParse({ ...valid, ...override }).success,
    ).toBe(false);
  });
});
