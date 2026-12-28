import { defineConfig } from "astro/config";
import { fixtureVite } from "../../fixture-vite.mjs";

export default defineConfig({ output: "static", vite: fixtureVite() });
