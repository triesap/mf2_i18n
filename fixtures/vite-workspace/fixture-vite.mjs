import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const workspace = fileURLToPath(new URL(".", import.meta.url));

export function fixtureVite() {
  const cohort = realpathSync(new URL("catalog-link/cohort", import.meta.url));
  return {
    server: { fs: { allow: [workspace, cohort] } },
    ssr: { noExternal: ["@fixture/catalog"] },
    optimizeDeps: { exclude: ["@fixture/catalog"] },
  };
}
