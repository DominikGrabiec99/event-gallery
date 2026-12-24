const rules = new Intl.PluralRules("pl-PL");

/** Polska odmiana: `pluralPl(3, ["plik", "pliki", "plików"])` → „pliki”. */
export function pluralPl(
  count: number,
  [one, few, many]: readonly [string, string, string],
): string {
  const rule = rules.select(count);
  if (rule === "one") return one;
  return rule === "few" ? few : many;
}

/** „1 plik”, „3 pliki”, „5 plików”. */
export function formatFileCount(count: number): string {
  return `${count} ${pluralPl(count, ["plik", "pliki", "plików"])}`;
}

/** „1 miesiąc”, „3 miesiące”, „6 miesięcy”. */
export function formatMonthCount(count: number): string {
  return `${count} ${pluralPl(count, ["miesiąc", "miesiące", "miesięcy"])}`;
}
