import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(packageDir, "../..");
const args = process.argv.slice(2);
const literalOnly = args[0] === "--literal-only";
if (literalOnly) args.shift();
if (args.length > 1 || args[0]?.startsWith("--")) {
  throw new Error("Usage: node package-runtime.ts [--literal-only] [new bundle directory]");
}
const outputArg = args[0] ?? (process.env.EXTBUILD_OUTPUT_DIR
  ? join(process.env.EXTBUILD_OUTPUT_DIR, "bundle")
  : undefined);
if (!outputArg) throw new Error("Usage: node package-runtime.ts [--literal-only] [new bundle directory]");
const output = resolve(outputArg);

function run(command: string, args: string[], options: { capture?: boolean; env?: NodeJS.ProcessEnv } = {}) {
  const result = spawnSync(command, args, {
    cwd: root, encoding: "utf8", stdio: ["ignore", options.capture ? "pipe" : "inherit", "inherit"],
    env: options.env ?? process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}`);
  return result.stdout?.trim() ?? "";
}

const revision = run("git", ["rev-parse", "HEAD"], { capture: true });
if (run("git", ["status", "--porcelain", "--", "Cargo.toml", "Cargo.lock", "crates",
  "rust-toolchain.toml", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "packages"],
{ capture: true })) {
  throw new Error("Package from a clean source revision");
}
const { version } = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8"));
const stage = await mkdtemp(join(dirname(output), ".mf2-bundle-"));
const env = { ...process.env, MF2_I18N_WEB_REVISION: revision };
const artifact = join(stage, "runtime-artifact");
const runtimeDir = join(artifact, "runtime");
const wasmDir = join(artifact, "wasm");
const wasmStage = join(stage, "wasm-pack");
const executable = process.platform === "win32" ? "mf2_i18n_cli.exe" : "mf2_i18n_cli";

try {
  await mkdir(runtimeDir, { recursive: true });
  run("cargo", ["build", "--locked", "-p", "mf2_i18n_cli"], { env });
  const targetDir = env.CARGO_TARGET_DIR ?? JSON.parse(run("cargo", [
    "metadata", "--locked", "--no-deps", "--format-version", "1",
  ], { capture: true, env })).target_directory;
  await copyFile(join(targetDir, "debug", executable), join(stage, executable));
  await chmod(join(stage, executable), 0o755);
  run("pnpm", ["--filter", "@mf2-i18n/web", "exec", "tsc",
    "--project", literalOnly ? "tsconfig.literal.json" : "tsconfig.json", "--outDir", runtimeDir]);
  if (!literalOnly) {
    if (env.EXTBUILD_PROJECT_DIR && !env.WASM_PACK_CACHE) {
      env.WASM_PACK_CACHE = join(env.EXTBUILD_PROJECT_DIR, "caches", "wasm-pack");
      await mkdir(env.WASM_PACK_CACHE, { recursive: true });
    }
    await mkdir(wasmDir);
    run("wasm-pack", [
      "build", "crates/mf2_i18n_wasm", "--target", "web",
      "--no-opt", "--out-dir", wasmStage, "--locked",
    ], { env });
    for (const name of [
      "mf2_i18n_wasm.js", "mf2_i18n_wasm.d.ts", "mf2_i18n_wasm_bg.wasm",
      "mf2_i18n_wasm_bg.wasm.d.ts",
    ]) {
      await copyFile(join(wasmStage, name), join(wasmDir, name));
    }
    await rm(wasmStage, { recursive: true });
  }
  const files: Record<string, string> = {};
  for (const folder of literalOnly ? ["runtime"] : ["runtime", "wasm"]) {
    for (const name of (await readdir(join(artifact, folder))).sort()) {
      const path = `${folder}/${name}`;
      files[path] = `sha256:${createHash("sha256").update(await readFile(join(artifact, path))).digest("hex")}`;
    }
  }
  await writeFile(join(artifact, "runtime-artifact.json"),
    `${JSON.stringify({ abi: 1, version, revision, kind: literalOnly ? "literal-only" : "hybrid", files }, null, 2)}\n`,
    { flag: "wx" });
  run("pnpm", ["--dir", join(root, "packages/mf2-i18n-cli"), "pack", "--pack-destination", stage]);
  await rename(stage, output);
  console.log(`MF2 web bundle ${revision}: ${output}`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
