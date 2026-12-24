"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { uploadNotices } from "../messages";
import { useUploads } from "../upload-context";

/**
 * Pasek o zaległych plikach na każdej stronie wydarzenia. Region `status`
 * zostaje w DOM, żeby czytnik ogłosił nową treść.
 */
export function UploadNotices({ uploadPath }: { uploadPath: string }) {
  const { items, saveStates, restored, limits, unlock } = useUploads();
  const pathname = usePathname();
  const notices = uploadNotices(items, saveStates, restored, limits);

  return (
    <div role="status" aria-label="Zaległe pliki" className="empty:sr-only">
      {notices.length > 0 && (
        <div className="mx-auto flex w-full max-w-md flex-col gap-1 px-6 pt-3">
          <div className="flex flex-col gap-1 rounded-md bg-secondary px-4 py-2 text-sm font-medium">
            {notices.map((notice) => (
              <div key={notice.text}>
                <p className="py-1">{notice.text}</p>
                {notice.canReopen && (
                  <Button variant="outline" onClick={unlock}>
                    Sprawdź ponownie
                  </Button>
                )}
              </div>
            ))}
            {pathname !== uploadPath && items.length > 0 && (
              <Link
                href={uploadPath}
                className="flex min-h-11 items-center underline underline-offset-4"
              >
                Zobacz wysyłanie
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
