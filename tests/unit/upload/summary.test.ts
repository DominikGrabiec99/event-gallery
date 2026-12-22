import { describe, expect, it } from "vitest";
import type { UploadItem, UploadStatus } from "@/features/upload/queue";
import { summarizeUploads } from "@/features/upload/upload-context";

function item(status: UploadStatus, progress = 0): UploadItem {
  return {
    id: status,
    name: status,
    sizeBytes: 1,
    payload: null,
    status,
    progress,
    attempts: 0,
  };
}

describe("summarizeUploads", () => {
  it("liczy wysłane, oczekujące i problemy; pomija odrzucone w postępie", () => {
    expect(
      summarizeUploads([
        item("done"),
        item("uploading", 0.5),
        item("offline"),
        item("failed"),
        item("rejected"),
      ]),
    ).toEqual({ total: 4, done: 1, pending: 2, failed: 1, percent: 38 });
  });

  it("dla pustej listy zwraca zera", () => {
    expect(summarizeUploads([])).toEqual({
      total: 0,
      done: 0,
      pending: 0,
      failed: 0,
      percent: 0,
    });
  });
});
