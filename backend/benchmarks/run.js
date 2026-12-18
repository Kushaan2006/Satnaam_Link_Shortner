// Runs a k6 benchmark with its settings taken from backend/.env, so nothing
// secret goes on the command line.
//
//   node benchmarks/run.js <name> [extra k6 args]
//   e.g. npm run bench:latency -- -e BASE_URL=https://<deployment>/api
//
// Only the variables the benchmarks use are passed to k6, never the rest of
// .env (DATABASE_URL, JWT_SECRET, ...). Values already set in the shell win.

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import dotenv from "dotenv";

const BENCH_VARS = [
  "BASE_URL",
  "BENCH_EMAIL",
  "BENCH_PASSWORD",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
];

const here = dirname(fileURLToPath(import.meta.url));
const [name, ...k6Args] = process.argv.slice(2);
const script = join(here, `${name}.k6.js`);

if (!name || !existsSync(script)) {
  console.error(`Usage: node benchmarks/run.js <redirect-latency|click-accuracy> [k6 args]`);
  process.exit(1);
}

const envFile = join(here, "..", ".env");
const fromFile = existsSync(envFile) ? dotenv.parse(readFileSync(envFile)) : {};

const env = { ...process.env };
for (const key of BENCH_VARS) {
  if (env[key] === undefined && fromFile[key] !== undefined) {
    env[key] = fromFile[key];
  }
}

const k6 = spawn("k6", ["run", ...k6Args, script], { env, stdio: "inherit" });

k6.on("error", (error) => {
  console.error(
    error.code === "ENOENT"
      ? "k6 is not installed or not on PATH: https://grafana.com/docs/k6/latest/set-up/install-k6/"
      : `Could not start k6: ${error.message}`,
  );
  process.exit(1);
});
k6.on("exit", (code) => process.exit(code ?? 1));
