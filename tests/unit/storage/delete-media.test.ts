import { describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import { deleteMediaRecords } from "@/lib/db/queries/media";
import type { MediaRecord } from "@/lib/db/schema";
import { LocalStorageAdapter } from "@/lib/storage/local";
import { MemoryBucket } from "../../helpers/memory-bucket";

const record = {
  id: "m1",
  originalKey: "o.jpg",
  thumbKey: "t.jpg",
} as MediaRecord;

async function setup() {
  const bucket = new MemoryBucket();
  await bucket.put("o.jpg", new ArrayBuffer(1));
  await bucket.put("t.jpg", new ArrayBuffer(1));
  const where = vi.fn();
  const db = { delete: () => ({ where }) } as unknown as Db;
  return { bucket, storage: new LocalStorageAdapter(bucket), db, where };
}

describe("deleteMediaRecords", () => {
  it("usuwa oryginał, miniaturę i rekordy", async () => {
    const { bucket, storage, db, where } = await setup();

    await expect(
      deleteMediaRecords(db, storage, [record], "Błąd"),
    ).resolves.toBeNull();
    expect(bucket.objects.size).toBe(0);
    expect(where).toHaveBeenCalledOnce();
  });

  it("przy błędzie storage zostawia rekordy i zwraca DELETE_FAILED", async () => {
    const { bucket, storage, db, where } = await setup();
    vi.spyOn(bucket, "delete").mockRejectedValue(new Error("R2"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await deleteMediaRecords(db, storage, [record], "Błąd");

    expect(response?.status).toBe(500);
    await expect(response?.json()).resolves.toEqual({
      error: { code: "DELETE_FAILED", message: "Błąd" },
    });
    expect(where).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
