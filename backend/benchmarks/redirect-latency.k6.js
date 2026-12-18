// Redirect latency: Redis cache hit vs cache miss.
//
// Each virtual user owns one link (bench-1 ... bench-N) and repeats:
//   1. delete the link's cache entry (url:<slug>) through Upstash's REST API  (not timed)
//   2. POST /urls/<slug>  -> cache MISS: Postgres lookup, then cached
//   3. POST /urls/<slug>  -> cache HIT:  served from Redis
// Miss and hit come from the same link, back to back, so network conditions
// are the same for both. The first WARMUP pairs per user are not recorded
// (Vercel cold starts).
//
// Runs against the deployed backend and the production database and Redis.
// It creates bench-1 ... bench-N on first run (they are reused afterwards)
// and adds clicks to them.
//
// Run (from backend/):  npm run bench:latency
//   Reads BENCH_EMAIL, BENCH_PASSWORD, UPSTASH_REDIS_REST_URL and
//   UPSTASH_REDIS_REST_TOKEN from backend/.env (see benchmarks/run.js).
//
// Options go after "--":
//   npm run bench:latency -- -e BASE_URL=https://<deployment>/api
//     (e.g. an older Vercel deployment's URL, to compare before/after)
//   npm run bench:latency -- -e VUS=10 -e PAIRS=30 -e WARMUP=3

import http from "k6/http";
import { check, sleep } from "k6";
import exec from "k6/execution";
import { Counter, Trend } from "k6/metrics";

const BASE_URL =
  __ENV.BASE_URL || "https://linklywinkly-backend.vercel.app/api";
const VUS = Number(__ENV.VUS || 10);
const PAIRS = Number(__ENV.PAIRS || 30);
const WARMUP = Number(__ENV.WARMUP || 3);

const UPSTASH_URL = __ENV.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = __ENV.UPSTASH_REDIS_REST_TOKEN;

const missTime = new Trend("redirect_miss", true);
const hitTime = new Trend("redirect_hit", true);
const failedRedirects = new Counter("failed_redirects");
const missingCacheEntries = new Counter("missing_cache_entries");

export const options = {
  scenarios: {
    pairs: {
      executor: "per-vu-iterations",
      vus: VUS,
      iterations: WARMUP + PAIRS,
      maxDuration: "10m",
    },
  },
  // Fail the run if any request or cache delete misbehaved: the numbers
  // would not mean what they claim.
  thresholds: { checks: ["rate==1"] },
  summaryTrendStats: ["med", "p(95)", "p(99)", "avg", "min", "max", "count"],
};

const JSON_HEADERS = { "Content-Type": "application/json" };

const slugFor = (vu) => `bench-${vu}`;

function login() {
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: __ENV.BENCH_EMAIL, password: __ENV.BENCH_PASSWORD }),
    { headers: JSON_HEADERS },
  );
  if (res.status !== 200) {
    exec.test.abort(`Login failed (${res.status}): ${res.body}`);
  }
  return res.json("accessToken");
}

// Creates the link, or accepts it if it already exists. Waits out the
// create-URL rate limit (5 per 30 s) when it is hit.
function ensureLink(token, slug) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = http.post(
      `${BASE_URL}/urls`,
      JSON.stringify({ url: `https://example.com/${slug}`, custom: slug }),
      { headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` } },
    );
    if (res.status === 201) return;
    if (res.status === 429) {
      console.log(`Rate limited creating ${slug}, waiting 31 s...`);
      sleep(31);
      continue;
    }
    if (String(res.body).includes("already exists")) return;
    exec.test.abort(`Could not create ${slug} (${res.status}): ${res.body}`);
  }
  exec.test.abort(`Gave up creating ${slug} after repeated rate limits`);
}

export function setup() {
  for (const name of [
    "BENCH_EMAIL",
    "BENCH_PASSWORD",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
  ]) {
    if (!__ENV[name]) exec.test.abort(`Missing ${name}: add it to backend/.env`);
  }
  const token = login();
  for (let vu = 1; vu <= VUS; vu++) ensureLink(token, slugFor(vu));
}

function clearCache(slug) {
  const res = http.post(UPSTASH_URL, JSON.stringify(["DEL", `url:${slug}`]), {
    headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
    tags: { name: "upstash-del" },
  });
  if (res.status !== 200) {
    exec.test.abort(`Upstash DEL failed (${res.status}): ${res.body}`);
  }
  return res.json("result"); // number of keys deleted
}

// Returns { ok, duration }. A failed redirect is logged and counted.
function redirect(slug, kind, iteration) {
  const res = http.post(`${BASE_URL}/urls/${slug}`, "{}", {
    headers: JSON_HEADERS,
    tags: { name: "redirect" },
  });
  const ok = check(res, {
    "redirect returns 200 with the URL": (r) => {
      try {
        return r.status === 200 && r.json("url") === `https://example.com/${slug}`;
      } catch {
        return false; // body was not JSON
      }
    },
  });
  if (!ok) {
    failedRedirects.add(1);
    console.log(
      `FAILED ${kind} | ${slug} iteration ${iteration} | status ${res.status}` +
        ` | ${res.timings.duration.toFixed(0)} ms | ${String(res.body).slice(0, 200)}` +
        (res.error ? ` | ${res.error}` : ""),
    );
  }
  return { ok, duration: res.timings.duration };
}

export default function () {
  const slug = slugFor(exec.vu.idInTest);
  const iteration = exec.vu.iterationInScenario;

  const deleted = clearCache(slug);
  // After the first iteration the previous hit must have cached the link,
  // so the delete has to remove exactly one key. If not, "misses" are not
  // really misses (or the previous pair failed and never cached it).
  if (iteration > 0) {
    const existed = check(deleted, {
      "cache entry existed and was deleted": (n) => n === 1,
    });
    if (!existed) {
      missingCacheEntries.add(1);
      console.log(
        `MISSING CACHE ENTRY | ${slug} iteration ${iteration} | DEL removed ${deleted} keys`,
      );
    }
  }

  const miss = redirect(slug, "miss", iteration);
  const hit = redirect(slug, "hit", iteration);

  // Only time pairs where both requests succeeded, so an error response's
  // timing can't skew the results.
  if (iteration >= WARMUP && miss.ok && hit.ok) {
    missTime.add(miss.duration);
    hitTime.add(hit.duration);
  }
}

const fmt = (ms) => `${ms.toFixed(1)} ms`.padStart(10);

export function handleSummary(data) {
  const miss = data.metrics.redirect_miss?.values;
  const hit = data.metrics.redirect_hit?.values;
  const failed = data.metrics.failed_redirects?.values.count ?? 0;
  const missing = data.metrics.missing_cache_entries?.values.count ?? 0;

  if (!miss || !hit) {
    return { stdout: "\nNo redirect timings recorded (see errors above).\n" };
  }

  const row = (label, stat) => {
    const drop = ((miss[stat] - hit[stat]) / miss[stat]) * 100;
    return `  ${label.padEnd(6)}${fmt(miss[stat])}${fmt(hit[stat])}${`${drop.toFixed(1)}%`.padStart(12)}`;
  };

  const lines = [
    "",
    "REDIRECT LATENCY: cache miss vs cache hit",
    `  target: ${BASE_URL}`,
    `  pairs:  ${miss.count} recorded of ${VUS * PAIRS} (${VUS} users x ${PAIRS}, after ${WARMUP} warm-up each; failed pairs are left out)`,
    "",
    `  ${"".padEnd(6)}${"miss".padStart(10)}${"hit".padStart(10)}${"hit faster".padStart(12)}`,
    row("median", "med"),
    row("p95", "p(95)"),
    row("p99", "p(99)"),
    "",
    `  failed redirects:                     ${failed}`,
    `  cache entries missing before delete:  ${missing}`,
    failed + missing > 0
      ? "  -> see the FAILED / MISSING lines above for details"
      : "  -> all checks passed",
    "",
  ];
  return { stdout: lines.join("\n") };
}
