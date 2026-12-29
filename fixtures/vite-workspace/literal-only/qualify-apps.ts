import assert from "node:assert/strict";
import { cp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

type Command = (program: string, args: string[], cwd: string) => string;

export async function qualifyLiteralApps({ workspace, cohort, link, command }: {
  workspace: string; cohort: string; link: string; command: Command;
}) {
  const exportsPath = join(workspace, "catalog-link/package.json");
  const pkg = JSON.parse(await readFile(exportsPath, "utf8"));
  const generated = JSON.parse(await readFile(join(cohort, "package.json"), "utf8"));
  assert.deepEqual(Object.keys(generated.exports).sort(), [
    "./conformance", "./literals", "./locales", "./types",
  ]);
  pkg.exports = Object.fromEntries(Object.entries<string>(generated.exports)
    .map(([name, file]) => [name, `./cohort/${file.slice(2)}`]));
  await writeFile(exportsPath, JSON.stringify(pkg));

  const fixtures = join(workspace, "literal-only");
  const astro = join(workspace, "apps/astro");
  const kit = join(workspace, "apps/kit");
  const browser = join(workspace, "apps/browser");
  await cp(join(fixtures, "locale.astro"), join(astro, "src/pages/[locale].astro"));
  await rm(join(kit, "src/routes/+page.server.js"));
  await cp(join(fixtures, "kit.server.ts"), join(kit, "src/routes/+page.server.ts"));
  await cp(join(fixtures, "kit.svelte"), join(kit, "src/routes/+page.svelte"));
  await rm(join(browser, "format.ts"));
  await cp(join(fixtures, "typecheck.ts"), join(browser, "typecheck.ts"));
  await cp(join(fixtures, "labels.html"), join(browser, "labels.html"));
  await cp(join(fixtures, "browser.ts"), join(browser, "literal.ts"));
  command("pnpm", ["exec", "tsc", "-p", "apps/browser/tsconfig.json"], workspace);
  command("node", ["ssr-check.mjs", "--literal"], workspace);
  for (const [app, builder] of [[astro, "astro"], [kit, "vite"], [browser, "vite"]]) {
    command("pnpm", ["exec", builder, "build"], app);
  }
  for (const directory of [join(astro, "dist"), join(kit, "build"), join(browser, "dist")]) {
    const files = await readdir(directory, { recursive: true, withFileTypes: true });
    for (const file of files.filter(file => file.isFile())) {
      assert.ok(!/\.(?:wasm|mf2pack)$/.test(file.name), file.name);
      if (/\.m?js$/.test(file.name)) {
        assert.doesNotMatch(await readFile(join(file.parentPath, file.name), "utf8"),
          /mf2_i18n_wasm|\.mf2pack|fromLocaleParts/);
      }
    }
  }
  await rm(link);
  command("node", ["literal-only/framework-check.ts"], workspace);
  await symlink(cohort, link, "dir");
}
