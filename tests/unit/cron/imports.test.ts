/**
 * `scheduled` działa poza żądaniem Next: nic, co wciąga `src/worker.ts`, nie może
 * importować `next/*`, OpenNext ani `getEnv()`.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../../../src");
const FORBIDDEN = [/^next(\/|$)/, /^@opennextjs\//, /cloudflare\/env$/];

/** Moduły importowane w czasie działania (`import type` znika po kompilacji). */
function runtimeImports(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
  );
  return source.statements.flatMap((node) => {
    if (ts.isImportDeclaration(node)) {
      return node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
        ? []
        : [(node.moduleSpecifier as ts.StringLiteral).text];
    }
    if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
      const from = node.moduleSpecifier as ts.StringLiteral | undefined;
      return from ? [from.text] : [];
    }
    return [];
  });
}

function resolve(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/")
    ? path.join(SRC, specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(from), specifier)
      : null;
  if (!base) return null;
  const found = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
    existsSync,
  );
  if (!found) throw new Error(`Nie znaleziono ${specifier} (${from})`);
  return found;
}

it("kod Workera i crona nie zależy od Next ani kontekstu żądania", () => {
  const queue = [path.join(SRC, "worker.ts")];
  const seen = new Set(queue);
  const bad: string[] = [];
  for (const file of queue) {
    for (const specifier of runtimeImports(file)) {
      if (FORBIDDEN.some((pattern) => pattern.test(specifier))) {
        bad.push(`${path.relative(SRC, file)} → ${specifier}`);
      }
      const next = resolve(file, specifier);
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  expect(bad).toEqual([]);
  // Strażnik naprawdę przeszedł po kodzie crona.
  expect([...seen].map((file) => path.relative(SRC, file))).toEqual(
    expect.arrayContaining(["features/cron/sweep.ts", "lib/storage/r2.ts"]),
  );
});
