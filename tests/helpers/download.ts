import type { DownloadFile } from "@/lib/validation/download";

export function downloadFile(
  id: string,
  overrides: Partial<DownloadFile> = {},
): DownloadFile {
  return {
    id,
    filename: `${id}.jpg`,
    url: `/files/${id}`,
    mime: "image/jpeg",
    sizeBytes: 3,
    publishedAt: Date.UTC(2028, 5, 17, 19, 0, 0),
    ...overrides,
  };
}
