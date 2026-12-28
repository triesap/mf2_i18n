import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";
import { fixtureVite } from "../../fixture-vite.mjs";

export default defineConfig({ ...fixtureVite(), plugins: [sveltekit()] });
