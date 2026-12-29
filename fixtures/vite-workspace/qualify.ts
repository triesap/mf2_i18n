import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const fixture = fileURLToPath(new URL(".", import.meta.url));
const bundle = resolve(process.argv[2]);
const literalOnly = process.argv.includes("--literal-only");
const output = process.env.EXTBUILD_OUTPUT_DIR ?? process.argv[3];
if (!output) throw new Error("Supply a managed output directory");
const runRoot = await mkdtemp(join(output, "vite-workspace-"));
const logPath = join(runRoot, "qualification.log");
const workspace = join(runRoot, "workspace");
const second = join(runRoot, "second");
const cohort = join(runRoot, "cohort");
const compiler = join(bundle, "mf2_i18n_cli");
const archive = join(bundle, "mf2-i18n-cli-0.1.0.tgz");
const config = "mf2_i18n.toml";
const env = {
  ...process.env,
  PATH: [dirname(process.execPath), process.env.PATH].join(delimiter),
  npm_config_offline: "true",
  CARGO_NET_OFFLINE: "true",
  ASTRO_TELEMETRY_DISABLED: "1",
  MF2_FIXTURE_LITERAL_ONLY: literalOnly ? "1" : "0",
};
const packageManager = "pnpm@10.30.3";
const pnpm = spawnSync("which", ["pnpm"], { encoding: "utf8" });
if (pnpm.status !== 0) throw new Error("The pinned pnpm executable must be on PATH");
const pnpmBin = pnpm.stdout.trim();

function command(program: string, args: string[], cwd: string, expected?: RegExp, childEnv = env) {
  const executable = program === "pnpm" ? pnpmBin : program;
  const result = spawnSync(executable, args, { cwd, env: childEnv, encoding: "utf8" });
  if (result.error) throw result.error;
  appendFileSync(logPath, `> ${program} ${args.join(" ")}\n${result.stdout}${result.stderr}\nExit: ${result.status}\n\n`);
  if (expected) {
    assert.notEqual(result.status, 0, `${program} ${args.join(" ")} unexpectedly succeeded`);
    assert.match(result.stderr, expected);
  } else if (result.status !== 0) {
    throw new Error(`${program} ${args.join(" ")} exited ${result.status}\n${result.stdout}\n${result.stderr}`);
  } else if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  return result.stdout;
}

async function snapshot(directory) {
  const result: Record<string, string> = {};
  async function scan(relative: string) {
    const entries = await readdir(join(directory, relative), { withFileTypes: true });
    for (const entry of entries) {
      const member = join(relative, entry.name);
      if (entry.isDirectory()) await scan(member);
      else result[member] = createHash("sha256").update(await readFile(join(directory, member))).digest("hex");
    }
  }
  await scan("");
  return result;
}

const copySource = (dest: string) => cp(fixture, dest, {
  recursive: true,
  filter: (path) => !path.split("/").some((part) => part === "node_modules" || part === ".svelte-kit"),
});
console.log(`Fixture output: ${runRoot}`);
console.log(`Qualification log: ${logPath}`);
appendFileSync(logPath, `Node ${process.version}\nBundle: ${bundle}\n`);
for (const dir of [workspace, second]) {
  await copySource(dir);
  await cp(join(bundle, "runtime-artifact"), join(dir, "runtime-artifact"), { recursive: true });
  if (literalOnly) {
    const recipe = join(dir, config);
    await writeFile(recipe, (await readFile(recipe, "utf8"))
      .replace("[web.vite.site]", '[web.vite.site]\ndelivery = "literal-only"'));
    await rm(join(dir, "id_salt.txt"));
    await rm(join(dir, "micro-locales.toml"));
  }
}
const args = (verb: string, out: string) => [verb, "--target", "site", "--config", config, "--out", out];
const probe = join(runRoot, "installed-cli");
await mkdir(probe);
await writeFile(join(probe, "package.json"), JSON.stringify({
  name: "mf2-offline-probe", private: true, packageManager,
  devDependencies: { "@mf2-i18n/cli": `file:${archive}` },
}));
command("pnpm", ["install", "--offline", "--ignore-scripts",
  "--virtual-store-dir", join(probe, "node_modules/.pnpm")], probe);
const launcher = ["exec", "mf2-i18n", "build", "--target", "site", "--cwd", workspace,
  "--out", cohort, "--cli-bin", compiler];
command("pnpm", launcher, probe);
command("pnpm", launcher.map(arg => arg === "build" ? "check" : arg), probe);
const originalInputs = await snapshot(workspace);
const webManifestPath = join(cohort, "mf2-web-manifest.json");
const beforeCheck = await stat(webManifestPath, { bigint: true });
command(compiler, args("check", cohort), workspace);
assert.deepEqual(await snapshot(workspace), originalInputs);
assert.equal((await stat(webManifestPath, { bigint: true })).mtimeNs, beforeCheck.mtimeNs);
command(compiler, ["doctor", "--json", "--config", config], workspace);
for (const [app, preset] of [["astro", "astro"], ["kit", "sveltekit"]]) {
  const report = command(compiler, ["detect", "--json"], join(workspace, "apps", app));
  assert.ok(JSON.parse(report).detectedPresets.includes(preset));
}

const secondCohort = join(runRoot, "cohort-2");
function concurrentBuild() {
  return new Promise((resolveBuild, reject) => {
    const child = spawn(compiler, args("build-web", secondCohort), { cwd: second, env, stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (status) => status === 0 ? resolveBuild() : reject(new Error(`Build exited ${status}`)));
  });
}
await Promise.all([concurrentBuild(), concurrentBuild()]);
const original = await snapshot(cohort);
assert.deepEqual(await snapshot(secondCohort), original);
const damageCases: [string, string | null, RegExp][] = literalOnly ? [
  ["messages/en/demo.json", null, /missing:messages\/en\/demo\.json/],
  ["messages/fr/demo.json", "damaged", /changed:messages\/fr\/demo\.json/],
  ["foreign", "unexpected", /unexpected:foreign/],
] : [
  ["packs/en.mf2pack", null, /missing:packs\/en\.mf2pack/],
  ["packs/fr.mf2pack", "damaged", /changed:packs\/fr\.mf2pack/],
  ["foreign", "unexpected", /unexpected:foreign/],
];
for (const [member, contents, pattern] of damageCases) {
  const path = join(secondCohort, member);
  const before = await readFile(path).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (contents === null) await rm(path);
  else await writeFile(path, contents);
  const damaged = await snapshot(secondCohort);
  command(compiler, args("check", secondCohort), second, pattern);
  assert.deepEqual(await snapshot(secondCohort), damaged);
  if (before === undefined) await rm(path);
  else await writeFile(path, before);
}
const input = join(second, "locales/en/demo.json");
const source = await readFile(input, "utf8");
await writeFile(input, source.replace("Home", "Start"));
command(compiler, args("check", secondCohort), second, /changed:/);
command(compiler, args("build", secondCohort), second, /use a new --out directory/);
assert.deepEqual(await snapshot(secondCohort), original);
await writeFile(input, source);

const runtimeMember = literalOnly ? "runtime/messages.js" : "wasm/mf2_i18n_wasm_bg.wasm";
const memberPath = join(second, "runtime-artifact", runtimeMember);
await rename(memberPath, `${memberPath}.hold`);
command(compiler, args("check", secondCohort), second, /invalid MF2 runtime artifact/);
await rename(`${memberPath}.hold`, memberPath);
const artifactManifest = join(second, "runtime-artifact/runtime-artifact.json");
const manifest = JSON.parse(await readFile(artifactManifest, "utf8"));
const oldRevision = manifest.revision;
const oldKind = manifest.kind;
manifest.revision = "0".repeat(40);
await writeFile(artifactManifest, JSON.stringify(manifest));
command(compiler, args("check", secondCohort), second, /expected compiler version.*revision/);
manifest.revision = oldRevision;
manifest.kind = literalOnly ? "hybrid" : "literal-only";
await writeFile(artifactManifest, JSON.stringify(manifest));
command(compiler, args("check", secondCohort), second, /expected .* artifacts, found/);
manifest.kind = oldKind;
await writeFile(artifactManifest, `${JSON.stringify(manifest, null, 2)}\n`);
const extraHelper = join(second, "runtime-artifact/runtime/extra.js");
await writeFile(extraHelper, "unexpected artifact file");
command(compiler, args("check", secondCohort), second, /unexpected runtime artifact member/);
await rm(extraHelper);
const runtimeJs = join(second, "runtime-artifact/runtime/locales.js");
await writeFile(runtimeJs, "stale runtime");
command(compiler, args("check", secondCohort), second, /SHA-256 mismatch/);
await symlink(cohort, join(runRoot, "unexpected-link"), "dir");
command(compiler, args("build", join(runRoot, "unexpected-link")), workspace, /expected a real directory/);

if (literalOnly) {
  const configPath = join(workspace, config);
  const recipe = await readFile(configPath, "utf8");
  await writeFile(configPath, recipe.replace("literal-only", "unsupported"));
  command(compiler, args("check", cohort), workspace, /unknown variant.*unsupported/);
  await writeFile(configPath, recipe);
  const fr = join(workspace, "locales/fr/demo.json");
  const originalFr = await readFile(fr, "utf8");
  const reduced = JSON.parse(originalFr);
  delete reduced.nested;
  await writeFile(fr, JSON.stringify(reduced));
  command(compiler, args("check", cohort), workspace, /locale fr must match/);
  await writeFile(fr, originalFr);
  const en = join(workspace, "locales/en/demo.json");
  const originalEn = await readFile(en, "utf8");
  await writeFile(en, originalEn.replace("{ 1 :number }", "{ 1 :unknown }"));
  command(compiler, args("check", cohort), workspace, /unknown formatter/);
  await writeFile(en, originalEn);
  await writeFile(fr, originalFr);
  assert.ok(Object.keys(original).every(member =>
    !/^(?:wasm\/|packs\/|runtime\/(?:assets|prepare)\.|(?:server|browser)\.ts|(?:id-map|manifest|runtime-assets|hybrid-assets|platform-bundle)\.)/.test(member)));
}
assert.deepEqual(await snapshot(cohort), original);
console.log(`Matching cohorts with ${Object.keys(original).length} files; installed launcher and corruption checks passed`);
await symlink(cohort, join(workspace, "catalog-link/cohort"), "dir");

if (process.argv.includes("--compiler-only")) process.exit(0);
const dependencyEnv = process.argv.includes("--fetch-dependencies")
  ? { ...env, npm_config_offline: "false" }
  : env;
command("pnpm", ["install", "--frozen-lockfile",
  "--virtual-store-dir", join(workspace, "node_modules/.pnpm")], workspace, undefined, dependencyEnv);
const link = join(workspace, "catalog-link/cohort");
if (literalOnly) {
  const { qualifyLiteralApps } = await import("./literal-only/qualify-apps.ts");
  await qualifyLiteralApps({ workspace, cohort, link, command });
  await writeFile(join(runRoot, "cohort-sha256.json"), `${JSON.stringify(original, null, 2)}\n`);
  process.exit(0);
}
command("pnpm", ["exec", "tsc", "-p", "apps/browser/tsconfig.json"], workspace);
const isolatedCohort = join(runRoot, "literal-only-cohort");
await cp(cohort, isolatedCohort, {
  recursive: true,
  filter: path => !/\/(?:wasm|packs)(?:\/|$)|\/runtime\/(?:assets|prepare)\./.test(path),
});
await rm(link);
await symlink(isolatedCohort, link, "dir");
command("node", ["ssr-check.mjs", "--literal"], workspace);
await rm(link);
await symlink(cohort, link, "dir");
command("node", ["ssr-check.mjs"], workspace);
command("node", ["dev-check.mjs"], workspace);
for (const [app, builder] of [["astro", "astro"], ["kit", "vite"], ["browser", "vite"]]) {
  command("pnpm", ["exec", builder, "build"], join(workspace, "apps", app));
}
await rm(link);
command("node", ["framework-check.mjs", ...process.argv.filter(arg => arg === "--no-browser")], workspace);

const sparse = join(runRoot, "cohort-sparse");
const sparseConfig = join(workspace, config);
const sparseSource = join(workspace, "locales/fr-CA/demo.json");
const configBeforeSparse = await readFile(sparseConfig, "utf8");
const sourceBeforeSparse = await readFile(sparseSource);
try {
  await writeFile(sparseConfig, configBeforeSparse
    .replace("require_complete_catalogs = true", "require_complete_catalogs = false"));
  await writeFile(sparseSource, JSON.stringify({ constant: "{ 1 :number }" }));
  command(compiler, args("build", sparse), workspace);
} finally {
  await writeFile(sparseConfig, configBeforeSparse);
  await writeFile(sparseSource, sourceBeforeSparse);
}
await symlink(sparse, link, "dir");
command("node", ["ssr-check.mjs", "--sparse"], workspace);
await rm(link);
await symlink(cohort, link, "dir");
await writeFile(join(runRoot, "cohort-sha256.json"), `${JSON.stringify(original, null, 2)}\n`);
