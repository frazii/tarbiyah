// Runs the Prisma CLI using engine binaries bundled in prisma/engines/ when they
// match this machine, so `prisma generate` / `prisma db push` work without network
// access (Prisma otherwise downloads engines from binaries.prisma.sh). On machines
// with no bundled engine it behaves exactly like the plain `prisma` command.
//
// Bundled engines are for Prisma 6.19.3 (engines commit c2990dca...). If the
// prisma / @prisma/client version changes, re-download them for the new commit.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const enginesDir = join(root, "prisma", "engines");

const TARGETS = { "linux-x64": "debian-openssl-3.0.x" };
const target = TARGETS[`${process.platform}-${process.arch}`];

const env = { ...process.env, CHECKPOINT_DISABLE: "1" };
let queryEngine;
if (target) {
  queryEngine = join(enginesDir, `libquery_engine-${target}.so.node`);
  const schemaEngine = join(enginesDir, `schema-engine-${target}`);
  if (existsSync(queryEngine) && existsSync(schemaEngine)) {
    env.PRISMA_QUERY_ENGINE_LIBRARY = queryEngine;
    // Archive uploads can drop the executable bit.
    chmodSync(schemaEngine, 0o755);
    env.PRISMA_SCHEMA_ENGINE_BINARY = schemaEngine;
    env.PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING = "1";
  } else {
    queryEngine = undefined;
  }
}

const require = createRequire(import.meta.url);
const prismaCli = require.resolve("prisma/build/index.js");
const args = process.argv.slice(2);
const result = spawnSync(process.execPath, [prismaCli, ...args], { stdio: "inherit", env });
if (result.status !== 0) process.exit(result.status ?? 1);

// The generated client loads its engine from its own folder at runtime (seed
// script, next dev/build), so make sure the bundled one is there too.
if (queryEngine && args[0] === "generate") {
  const clientPkg = dirname(require.resolve("@prisma/client/package.json"));
  const generatedDir = join(clientPkg, "..", "..", ".prisma", "client");
  const dest = join(generatedDir, `libquery_engine-${target}.so.node`);
  if (!existsSync(dest)) {
    mkdirSync(generatedDir, { recursive: true });
    copyFileSync(queryEngine, dest);
  }
}
