"use client";

import { Download } from "lucide-react";
import QRCode from "qrcode";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field-error";
import { QR_OPTIONS } from "../qr";

const PNG_SIZE_PX = 1024;

export function DownloadQrButton({
  url,
  fileName,
}: {
  url: string;
  fileName: string;
}) {
  const [failed, setFailed] = useState(false);

  async function download() {
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        ...QR_OPTIONS,
        width: PNG_SIZE_PX,
      });
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = fileName;
      link.click();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant="outline" onClick={download}>
        <Download aria-hidden />
        Pobierz QR (PNG)
      </Button>
      <FormError>
        {failed && "Nie udało się wygenerować pliku. Spróbuj ponownie."}
      </FormError>
    </div>
  );
}
