import { describe, expect, it } from "vitest";
import {
  downloadJobReducer,
  INITIAL_JOB,
  summarizeJob,
  type DownloadJob,
  type DownloadJobAction,
} from "@/features/download/job";
import { downloadFile } from "../../helpers/download";

const limits = { maxFiles: 2, maxBytes: Infinity };
const listed: DownloadJobAction = {
  type: "listed",
  files: ["a", "b", "c"].map((id) => downloadFile(id)),
  missing: 0,
  limits,
};

const run = (...actions: DownloadJobAction[]): DownloadJob =>
  actions.reduce(downloadJobReducer, INITIAL_JOB);

describe("downloadJobReducer", () => {
  it("dzieli listę na paczki i przechodzi przez nie", () => {
    const first = run(listed);
    expect(first).toMatchObject({ stage: "idle", packs: [["a", "b"], ["c"]] });
    const second = downloadJobReducer(first, { type: "advance" });
    expect(second).toMatchObject({ stage: "idle", packIndex: 1 });
    expect(downloadJobReducer(second, { type: "advance" }).stage).toBe("done");
  });

  it("wszystkie pliki usunięte → błąd bez ponawiania, także po pauzie", () => {
    const job = run(
      listed,
      { type: "refreshed", files: [], missingIds: ["a", "b", "c"] },
      { type: "pause" },
    );
    expect(job).toMatchObject({
      stage: "error",
      error: "Zaznaczone pliki zostały usunięte.",
      retryable: false,
    });
    expect(run({ ...listed, files: [] }).stage).toBe("error");
  });

  it("odświeżenie podmienia linki i usuwa brakujące pliki", () => {
    const job = run(listed, {
      type: "refreshed",
      files: [downloadFile("a", { url: "/nowy" })],
      missingIds: ["c"],
    });
    expect(job.files.map((file) => file.url)).toEqual(["/nowy", "/files/b"]);
    expect(job).toMatchObject({ packs: [["a", "b"]], missing: 1 });
  });

  it("liczy stany i tworzy paczki tylko z nieudanych", () => {
    const job = run(
      listed,
      { type: "mark", ids: ["a"], state: "saved" },
      { type: "mark", ids: ["b"], state: "failed" },
    );
    expect(summarizeJob(job)).toMatchObject({
      total: 3,
      saved: 1,
      failedIds: ["b"],
      pack: { failedIds: ["b"], readyIds: [], finished: 2, sizeBytes: 6 },
    });
    const again = downloadJobReducer(job, {
      type: "requeue",
      ids: ["b"],
      limits,
    });
    expect(again.packs).toEqual([["b"]]);
    expect(again.states.b).toBe("pending");
  });

  it("po zniknięciu nieudanego pliku nie wraca do zapisanych", () => {
    const partly = run(
      listed,
      { type: "mark", ids: ["a"], state: "saved" },
      { type: "mark", ids: ["b"], state: "failed" },
      { type: "work" },
      { type: "refreshed", files: [], missingIds: ["b"] },
      { type: "pause" },
    );
    expect(partly).toMatchObject({ stage: "idle", packIndex: 1, missing: 1 });
    expect(summarizeJob(partly).pack.unsaved.map((file) => file.id)).toEqual([
      "c",
    ]);
  });

  it("zniknięcie całej ostatniej paczki kończy pobieranie", () => {
    const job = run(
      listed,
      { type: "mark", ids: ["a", "b"], state: "saved" },
      { type: "advance" },
      { type: "work" },
      { type: "refreshed", files: [], missingIds: ["c"] },
      { type: "pause" },
    );
    expect(job).toMatchObject({ stage: "done", packIndex: 0, missing: 1 });
  });
});
