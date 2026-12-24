import { describe, expect, it, vi } from "vitest";
import { createServerDeletions } from "@/features/upload/deletions";
import { createUploadVault } from "@/features/upload/vault";
import { ApiClientError } from "@/lib/api/client";
import { createMemoryUploadStore } from "../../helpers/memory-upload-store";
import { newUpload, settle } from "../../helpers/uploads";

const DAY = 24 * 60 * 60 * 1000;
const FILE = { mediaId: "media", guestId: "gosc" };

async function setup(send = vi.fn().mockResolvedValue(undefined)) {
  const memory = createMemoryUploadStore();
  const vault = createUploadVault(memory.store);
  const upload = newUpload();
  vault.add([upload]);
  await settle();
  const deletions = createServerDeletions({
    eventId: "event",
    token: "nowytoken0",
    vault,
    send,
  });
  const pending = async () => (await vault.list())!.deletions;
  return { memory, vault, deletions, send, pending, id: upload.record.id };
}

const offline = () => new ApiClientError("Brak połączenia", 0);

describe("usunięcie niepotwierdzonego pliku", () => {
  it("usuwa z serwera od razu i nie zostawia zaległości", async () => {
    const { memory, deletions, send, pending, id } = await setup();
    deletions.remove(id, FILE);
    await settle();
    expect(send).toHaveBeenCalledWith("nowytoken0", "media", "gosc");
    expect(await pending()).toEqual([]);
    expect(memory.live()).toEqual([]);
  });

  it("bez identyfikatora z serwera niczego nie wysyła", async () => {
    const { deletions, send, pending, id } = await setup();
    deletions.remove(id);
    await settle();
    expect(send).not.toHaveBeenCalled();
    expect(await pending()).toEqual([]);
  });

  it.each([
    ["brak sieci", offline()],
    ["link nie działa", new ApiClientError("x", 404, "EVENT_NOT_FOUND")],
    ["hasło", new ApiClientError("x", 401, "PASSWORD_REQUIRED")],
    ["strona logowania Wi-Fi", new ApiClientError("x", 404)],
  ])("%s: czeka w telefonie i jest ponawiane", async (_name, error) => {
    const send = vi.fn().mockRejectedValueOnce(error);
    const { deletions, pending, id } = await setup(send);
    deletions.remove(id, FILE);
    await settle();
    expect(await pending()).toEqual([{ id, eventId: "event", ...FILE }]);

    send.mockResolvedValue(undefined);
    await deletions.flush();
    await settle();
    expect(send).toHaveBeenCalledTimes(2);
    expect(await pending()).toEqual([]);
  });

  it("pliku już nie ma (MEDIA_NOT_FOUND) = sukces", async () => {
    const gone = new ApiClientError("x", 404, "MEDIA_NOT_FOUND");
    const { deletions, pending, id } = await setup(
      vi.fn().mockRejectedValue(gone),
    );
    deletions.remove(id, FILE);
    await settle();
    expect(await pending()).toEqual([]);
  });

  it("ponowne usunięcie i sprzątanie nie gubią zaległości przed 30 dniami", async () => {
    const send = vi.fn().mockRejectedValue(offline());
    const { vault, deletions, pending, id } = await setup(send);
    deletions.remove(id, FILE);
    vault.remove([id]);
    vault.sweep(Date.now() - 30 * DAY);
    await settle();
    expect(await pending()).toHaveLength(1);

    vault.sweep(Date.now() + 1);
    await settle();
    expect(await pending()).toEqual([]);
  });

  it("zaległości innego wydarzenia czekają na jego stronę", async () => {
    const send = vi.fn().mockRejectedValue(offline());
    const { vault, deletions, id } = await setup(send);
    deletions.remove(id, FILE);
    await settle();
    await createServerDeletions({
      eventId: "inne",
      token: "innytoken0",
      vault,
      send,
    }).flush();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
