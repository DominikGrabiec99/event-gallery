"use client";

import { Suspense, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUploads } from "@/features/upload/upload-context";
import {
  GALLERY_FILTERS,
  type GalleryFilter,
  type GalleryPage,
} from "@/lib/validation/gallery";
import { GalleryGrid } from "./gallery-grid";

const FILTER_LABELS: Record<GalleryFilter, string> = {
  all: "Wszystkie",
  video: "Filmy",
  mine: "Moje",
};

export function GalleryScreen({
  token,
  initialPage,
  uploadPath,
  eventSlug,
  allowDownload,
  footer,
}: {
  token: string;
  initialPage: GalleryPage;
  uploadPath: string;
  eventSlug: string;
  allowDownload: boolean;
  /** Dół ekranu (dodawanie plików); w trybie zaznaczania zastępuje go pasek pobierania. */
  footer?: React.ReactNode;
}) {
  const [filter, setFilter] = useState<GalleryFilter>("all");
  // Strona z serwera tylko przy pierwszym wejściu; po zmianie zakładki byłaby już nieaktualna.
  const [serverPage, setServerPage] = useState<GalleryPage | null>(initialPage);
  const { items } = useUploads();
  // Liczba plików wysłanych w tej sesji — gdy rośnie, galeria odświeża się od razu.
  const uploadedCount = items.filter((item) => item.status === "done").length;

  return (
    <div className="flex flex-1 flex-col">
      <Tabs
        className="flex-1 gap-4"
        value={filter}
        onValueChange={(value) => {
          setServerPage(null);
          setFilter(value as GalleryFilter);
        }}
      >
        <TabsList className="w-full bg-secondary sm:max-w-md">
          {GALLERY_FILTERS.map((value) => (
            <TabsTrigger key={value} value={value}>
              {FILTER_LABELS[value]}
            </TabsTrigger>
          ))}
        </TabsList>
        {/* Panel wybranej zakładki: na niego wskazuje `aria-controls`. */}
        <TabsContent value={filter} className="flex flex-col gap-4">
          <Suspense>
            <GalleryGrid
              key={filter}
              token={token}
              filter={filter}
              initialPage={filter === "all" ? serverPage : null}
              uploadPath={uploadPath}
              refreshSignal={uploadedCount}
              eventSlug={eventSlug}
              allowDownload={allowDownload}
              footer={footer}
            />
          </Suspense>
        </TabsContent>
      </Tabs>
    </div>
  );
}
