/** Minimalny czytnik centralnego katalogu ZIP (bez Zip64) — do testów. */
export function listZipEntries(data: Uint8Array) {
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
    const name = new TextDecoder().decode(
      data.subarray(offset + 46, offset + 46 + nameLength),
    );
    offset += 46 + nameLength + extraLength + commentLength;
    return { name, size };
  });
}
