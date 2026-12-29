import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const workspace = fileURLToPath(new URL(".", import.meta.url));

export function fixtureVite() {
  const cohort = realpathSync(new URL("catalog-link/cohort", import.meta.url));
  return {
    server: { fs: { allow: [workspace, cohort] } },
    ssr: { noExternal: ["@fixture/catalog"] },
    optimizeDeps: { exclude: ["@fixture/catalog"] },
    plugins: process.env.MF2_FIXTURE_LITERAL_ONLY === "1" ? [{
      name: "assert-literal-only-import-graph",
      enforce: "pre",
      resolveId(id) {
        if (/mf2_i18n_wasm|\.mf2pack|@fixture\/catalog\/(?:browser|server)|runtime\/(?:assets|prepare)\.js/.test(id)) {
          throw new Error(`Formatter import in literal-only fixture: ${id}`);
        }
      },
    }] : [],
  };
}
