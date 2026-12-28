import { defineConfig } from "vite";
import { fixtureVite } from "../../fixture-vite.mjs";

export default defineConfig({
  ...fixtureVite(),
  base: "/nested/",
  build: { rollupOptions: { input: { formatted: "index.html", literal: "labels.html" } } },
});
