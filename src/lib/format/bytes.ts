const units = ["B", "KB", "MB", "GB"] as const;
const number = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 });

/** 3_250_000 → „3,1 MB”. */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${number.format(value)} ${units[unit]}`;
}
