import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, symlink } from "node:fs/promises";
import { join } from "node:path";

const output = process.env.EXTBUILD_OUTPUT_DIR;
if (!output || !process.argv[2]) throw new Error("Run with extbuild --scratch and supply a Node entry point");
const bin = await mkdtemp(join(output, "literal-tools-"));
await symlink(process.execPath, join(bin, "node"));
for (const tool of ["pnpm", "cargo", "rustc", "rustup"]) {
  const located = spawnSync("which", [tool], { encoding: "utf8" });
  assert.equal(located.status, 0, `Missing tool: ${tool}`);
  await symlink(located.stdout.trim(), join(bin, tool));
}

const env = { ...process.env, PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin` };
const unavailable = spawnSync("wasm-pack", ["--version"], { env });
assert.equal((unavailable.error as NodeJS.ErrnoException | undefined)?.code, "ENOENT");
console.log("wasm-pack is absent from the producer and consumer PATH");
const result = spawnSync(process.execPath, process.argv.slice(2), { env, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
