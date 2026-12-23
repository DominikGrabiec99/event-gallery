import { inflateSync } from "node:zlib";

/** Operatory, które coś rysują: tekst albo obraz/formularz. */
const DRAWS = /\bT[jJ]\b|\bDo\b/;

export type PdfPage = {
  widthPt: number;
  heightPt: number;
  /** Strona bez tekstu i obrazów. */
  blank: boolean;
};

/**
 * Strony PDF-a z Chromium (słowniki obiektów bez kompresji, treść stron
 * skompresowana Flate). Tyle, ile trzeba testom wydruku.
 */
export function readPdfPages(data: Buffer): PdfPage[] {
  const objects = new Map(
    [
      ...data
        .toString("latin1")
        .matchAll(/(?<=^|\n)(\d+) 0 obj\b([\s\S]*?)\nendobj/g),
    ].map(([, id, body]) => [id, body]),
  );
  const content = (id: string) => {
    const stream = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(
      objects.get(id) ?? "",
    );
    if (!stream) throw new Error(`Brak strumienia ${id}`);
    const bytes = Buffer.from(stream[1], "latin1");
    return inflateSync(bytes).toString("latin1");
  };
  return [...objects.values()]
    .filter((body) => /\/Type\s*\/Page\b/.test(body))
    .map((body) => {
      const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(body);
      const contents = /\/Contents\s*(\d+) 0 R/.exec(body);
      return {
        widthPt: Number(box?.[1]),
        heightPt: Number(box?.[2]),
        blank: !contents || !DRAWS.test(content(contents[1])),
      };
    });
}
