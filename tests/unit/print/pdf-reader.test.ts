import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readPdfPages } from "../../helpers/pdf";

/** Strumień Flate, którego ostatni bajt to 0x0D (jak koniec wiersza). */
function endingWithReturn(): Buffer {
  for (let index = 0; ; index++) {
    const stream = deflateSync(`BT (${index}) Tj ET`);
    if (stream.at(-1) === 0x0d) return stream;
  }
}

describe("readPdfPages", () => {
  it("czyta strumień po długości, także zakończony bajtem 0x0D", () => {
    const stream = endingWithReturn();
    const pdf = Buffer.concat([
      Buffer.from(
        "1 0 obj\n<</Type /Page\n/MediaBox [0 0 420 595]\n/Contents 2 0 R>>\nendobj\n" +
          `2 0 obj\n<</Filter /FlateDecode\n/Length ${stream.length}>> stream\n`,
      ),
      stream,
      Buffer.from("\nendstream\nendobj\n"),
    ]);
    expect(readPdfPages(pdf)).toEqual([
      { widthPt: 420, heightPt: 595, blank: false },
    ]);
  });
});
