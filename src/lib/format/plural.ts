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
