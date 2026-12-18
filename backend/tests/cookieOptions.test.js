import { describe, it } from "node:test";
import assert from "node:assert/strict";

// The options are computed once at import time from NODE_ENV, so each case
// imports a fresh copy of the module (a different query string = a new
// module instance).
const load = async (nodeEnv, tag) => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    return (await import(`../src/utils/cookieOptions.js?${tag}`))
      .refreshCookieOptions;
  } finally {
    process.env.NODE_ENV = previous;
  }
};

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

describe("refreshCookieOptions", () => {
  it("is HTTP-only, lax and not secure in development", async () => {
    assert.deepEqual(await load("development", "dev"), {
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      maxAge: THIRTY_DAYS_MS,
    });
  });

  it("is secure with sameSite none in production (cross-site deploy)", async () => {
    assert.deepEqual(await load("production", "prod"), {
      httpOnly: true,
      secure: true,
      sameSite: "none",
      maxAge: THIRTY_DAYS_MS,
    });
  });
});
