// Click accuracy under concurrency: send CLICKS concurrent redirects to one
// link and check that its total click count rose by exactly CLICKS.
//
// The before/after totals come from GET /urls, the same endpoint the
// dashboard uses (it saves pending Redis clicks to Postgres first), so this
// checks what users actually see.
//
// Runs against the deployed backend and the production database and Redis.
// It creates the link bench-acc on first run (reused afterwards) and adds
// CLICKS clicks to it.
//
// Run (from backend/):  npm run bench:accuracy
//   Reads BENCH_EMAIL and BENCH_PASSWORD from backend/.env (see
//   benchmarks/run.js).
//
// Options go after "--":
//   npm run bench:accuracy -- -e BASE_URL=https://<deployment>/api -e CLICKS=200 -e VUS=20

import http from "k6/http";
import { check, sleep } from "k6";
import exec from "k6/execution";

const BASE_URL =
  __ENV.BASE_URL || "https://linklywinkly-backend.vercel.app/api";
const CLICKS = Number(__ENV.CLICKS || 200);
const VUS = Number(__ENV.VUS || 20);
const SLUG = "bench-acc";

export const options = {
  scenarios: {
    clicks: {
      executor: "shared-iterations",
      vus: VUS,
      iterations: CLICKS,
      maxDuration: "5m",
    },
  },
  // Exit with an error if any redirect failed or the count is off.
  thresholds: { checks: ["rate==1"] },
};

const JSON_HEADERS = { "Content-Type": "application/json" };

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

function ensureLink(token) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = http.post(
      `${BASE_URL}/urls`,
      JSON.stringify({ url: `https://example.com/${SLUG}`, custom: SLUG }),
      { headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` } },
    );
    if (res.status === 201) return;
    if (res.status === 429) {
      console.log("Rate limited creating the link, waiting 31 s...");
      sleep(31);
      continue;
    }
    if (String(res.body).includes("already exists")) return;
    exec.test.abort(`Could not create ${SLUG} (${res.status}): ${res.body}`);
  }
  exec.test.abort("Gave up creating the link after repeated rate limits");
}

function totalClicks(token) {
  const res = http.get(`${BASE_URL}/urls`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status !== 200) {
    exec.test.abort(`GET /urls failed (${res.status}): ${res.body}`);
  }
  const link = res.json().find((u) => u.shortUrl === SLUG);
  if (!link) exec.test.abort(`${SLUG} not found in GET /urls`);
  return link.totalClicks;
}

export function setup() {
  for (const name of ["BENCH_EMAIL", "BENCH_PASSWORD"]) {
    if (!__ENV[name]) exec.test.abort(`Missing ${name}: add it to backend/.env`);
  }
  const token = login();
  ensureLink(token);
  return { token, before: totalClicks(token) };
}

export default function () {
  const res = http.post(`${BASE_URL}/urls/${SLUG}`, "{}", {
    headers: JSON_HEADERS,
  });
  check(res, { "redirect returns 200": (r) => r.status === 200 });
}

export function teardown({ token, before }) {
  const after = totalClicks(token);
  const counted = after - before;
  console.log(
    `\nCLICK ACCURACY: sent ${CLICKS}, counted ${counted} (total ${before} -> ${after})`,
  );
  check(counted, { [`all ${CLICKS} clicks counted exactly once`]: (n) => n === CLICKS });
}
