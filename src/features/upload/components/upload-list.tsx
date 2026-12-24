"use client";

import { Check, Film, Image as ImageIcon, RotateCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatBytes } from "@/lib/format/bytes";
import { mediaKind } from "@/lib/validation/media";
import { fitsLimitsNow } from "../messages";
import type { UploadItem, UploadStatus } from "../queue";
import type { UploadPayload } from "../transport";
import { useUploads } from "../upload-context";

const STATUS_TEXT: Partial<Record<UploadStatus, string>> = {
  queued: "W kolejce",
  preparing: "Przygotowywanie…",
  retrying: "Słaby zasięg — ponowimy za chwilę…",
  offline: "Czeka na internet…",
  locked: "Czeka na hasło…",
  closed: "Czeka — dodawanie zamknięte",
  gone: "Czeka — link nie działa",
};

function Thumbnail({ item }: { item: UploadItem<UploadPayload> }) {
  const isVideo =
    item.payload.mime !== null && mediaKind(item.payload.mime) === "video";
  return (
    <div className="relative flex size-13 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-secondary text-muted-foreground">
      {item.thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- lokalny blob URL miniatury
        <img src={item.thumbUrl} alt="" className="size-full object-cover" />
      ) : isVideo ? (
        <Film aria-hidden className="size-5" />
      ) : (
        <ImageIcon aria-hidden className="size-5" />
      )}
    </div>
  );
}

function StatusLine({ item }: { item: UploadItem<UploadPayload> }) {
  if (item.status === "uploading") {
    const percent = Math.round(item.progress * 100);
    return (
      <div className="flex items-center gap-3">
        <Progress
          value={percent}
          aria-label={`Wysyłanie ${item.name}`}
          className="h-1.5"
        />
        <span className="w-9 shrink-0 text-right text-xs text-muted-foreground">
          {percent}%
        </span>
      </div>
    );
  }
  if (item.status === "done") {
    return (
      <p className="text-sm text-muted-foreground">
        Wysłano · {formatBytes(item.sizeBytes)}
      </p>
    );
  }
  if (item.status === "failed" || item.status === "rejected") {
    return <p className="text-sm text-destructive">{item.message}</p>;
  }
  return (
    <p className="text-sm text-muted-foreground">{STATUS_TEXT[item.status]}</p>
  );
}

function Actions({ item }: { item: UploadItem<UploadPayload> }) {
  const { retry, remove, unlock, limits } = useUploads();
  if (item.status === "done") {
    return (
      <Check
        role="img"
        aria-label="Wysłano"
        className="size-5 shrink-0 text-primary"
      />
    );
  }
  if (item.status === "preparing" || item.status === "uploading") return null;
  return (
    <div className="flex shrink-0 items-center gap-1">
      {(item.status === "failed" ||
        item.status === "locked" ||
        fitsLimitsNow(item, limits)) && (
        <Button
          variant="outline"
          onClick={() => (item.status === "locked" ? unlock() : retry(item.id))}
        >
          <RotateCw aria-hidden />
          Ponów
        </Button>
      )}
      {/* Załącznik wpisu usuwa się na karcie wpisu w księdze. */}
      {!item.payload.wish && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={
            item.payload.mediaId
              ? `Usuń ${item.name} z listy i z galerii, jeśli już dotarł`
              : `Usuń ${item.name} z listy`
          }
          onClick={() => remove(item.id)}
        >
          <X aria-hidden />
        </Button>
      )}
    </div>
  );
}

export function UploadList() {
  const { items } = useUploads();
  return (
    <ul
      aria-label="Wysyłane pliki"
      className="flex flex-col divide-y divide-border/60"
    >
      {items.map((item) => (
        <li key={item.id} className="flex items-center gap-3.5 py-3">
          <Thumbnail item={item} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="truncate text-[0.9375rem] font-medium">{item.name}</p>
            <StatusLine item={item} />
          </div>
          <Actions item={item} />
        </li>
      ))}
    </ul>
  );
}
