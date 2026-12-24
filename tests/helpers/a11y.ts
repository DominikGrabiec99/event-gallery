import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** Spoza WCAG, ale pilnują nawigacji czytnikiem. */
const EXTRA_RULES = [
  "heading-order",
  "page-has-heading-one",
  "landmark-one-main",
];

/**
 * Skan axe bieżącego stanu strony. `soft`: jeden przebieg pokazuje naruszenia
 * ze wszystkich ekranów naraz.
 */
export async function expectAccessible(
  page: Page,
  screen: string,
): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .options({
      runOnly: { type: "tag", values: TAGS },
      rules: Object.fromEntries(
        EXTRA_RULES.map((rule) => [rule, { enabled: true }]),
      ),
    })
    .analyze();
  expect
    .soft(
      violations.map(({ id, nodes }) => ({
        rule: id,
        nodes: nodes.slice(0, 4).map((node) => node.target.join(" ")),
      })),
      screen,
    )
    .toEqual([]);
}
