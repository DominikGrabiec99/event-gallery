"use client";

import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GalleryItem } from "@/lib/validation/gallery";
import { GalleryTile } from "./gallery-tile";

const GAP_PX = 3;
const MIN_TILE_DESKTOP_PX = 160;
const MOBILE_BREAKPOINT_PX = 640;
/** Ile wierszy przed końcem zaczynamy doczytywać następną stronę. */
const LOAD_MORE_ROWS_AHEAD = 8;

function columnsFor(width: number): number {
  if (width < MOBILE_BREAKPOINT_PX) return 3;
  return Math.max(
    3,
    Math.floor((width + GAP_PX) / (MIN_TILE_DESKTOP_PX + GAP_PX)),
  );
}

/**
 * Siatka renderująca tylko wiersze widoczne na ekranie (wirtualizacja okna),
 * żeby galeria z tysiącami plików przewijała się płynnie na słabszych telefonach.
 */
export function VirtualGrid({
  items,
  selectedIds,
  onActivate,
  onNearEnd,
  showStatus,
}: {
  items: GalleryItem[];
  /** undefined = poza trybem zaznaczania. */
  selectedIds?: ReadonlySet<string>;
  onActivate(mediaId: string): void;
  onNearEnd(): void;
  showStatus?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [scrollMargin, setScrollMargin] = useState(0);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => {
      setWidth(element.clientWidth);
      setScrollMargin(element.getBoundingClientRect().top + window.scrollY);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const columns = columnsFor(width);
  const tileSize = width ? (width - GAP_PX * (columns - 1)) / columns : 120;
  const rowCount = Math.ceil(items.length / columns);

  const virtualizer = useWindowVirtualizer({
    count: rowCount,
    estimateSize: () => tileSize + GAP_PX,
    overscan: 6,
    scrollMargin,
  });

  // Przy zmianie szerokości (obrót telefonu) wiersze mają nową wysokość.
  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, tileSize]);

  const virtualRows = virtualizer.getVirtualItems();
  const lastVisibleRow = virtualRows.at(-1)?.index ?? 0;
  useEffect(() => {
    if (rowCount > 0 && lastVisibleRow >= rowCount - LOAD_MORE_ROWS_AHEAD)
      onNearEnd();
  }, [lastVisibleRow, rowCount, onNearEnd]);

  return (
    <div
      ref={containerRef}
      role="list"
      aria-label="Zdjęcia i filmy"
      className="relative w-full"
      style={{ height: virtualizer.getTotalSize() }}
    >
      {virtualRows.map((row) => (
        <div
          key={row.key}
          className="absolute inset-x-0 top-0 grid"
          style={{
            transform: `translateY(${row.start - scrollMargin}px)`,
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            gridTemplateRows: `${tileSize}px`,
            columnGap: GAP_PX,
          }}
        >
          {items
            .slice(row.index * columns, row.index * columns + columns)
            .map((item) => (
              <div
                key={item.id}
                role="listitem"
                className="min-h-0 overflow-hidden"
              >
                <GalleryTile
                  item={item}
                  selected={selectedIds?.has(item.id)}
                  onActivate={onActivate}
                  showStatus={showStatus}
                />
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}
