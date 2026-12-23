/** Minimalny czytnik centralnego katalogu ZIP (bez Zip64) — do testów. */
function readDirectory(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("To nie jest plik ZIP.");

  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  return Array.from({ length: count }, () => {
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(
      data.subarray(offset + 46, offset + 46 + nameLength),
    );
    offset += 46 + nameLength + extraLength + commentLength;
    // Dane leżą za lokalnym nagłówkiem (pliki nie są kompresowane).
    const start =
      local +
      30 +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true);
    return { name, size, start };
  });
}

export function listZipEntries(data: Uint8Array) {
  return readDirectory(data).map(({ name, size }) => ({ name, size }));
}

export function readZipEntry(data: Uint8Array, name: string): Uint8Array {
  const entry = readDirectory(data).find((item) => item.name === name);
  if (!entry) throw new Error(`Brak pliku ${name} w archiwum.`);
  return data.subarray(entry.start, entry.start + entry.size);
}
