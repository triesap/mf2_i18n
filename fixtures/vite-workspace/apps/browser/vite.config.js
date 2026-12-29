import { defineConfig } from "vite";
import { fixtureVite } from "../../fixture-vite.mjs";

export default defineConfig({
  ...fixtureVite(),
  base: "/nested/",
  build: { rollupOptions: { input: {
    literal: "labels.html",
    ...(process.env.MF2_FIXTURE_LITERAL_ONLY === "1" ? {} : { formatted: "index.html" }),
  } } },
});
