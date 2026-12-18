// Tests for commit 5548239 ("Improved analytics accuracy"):
// getOriginalUrl must now *await* recordClick, so the click is persisted
// before the redirect URL is returned, and failures are no longer swallowed.
//
// Run with: npm test

import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";

const redisMock = { get: mock.fn(), set: mock.fn() };
const prismaMock = { url: { findUnique: mock.fn() } };
const recordClickMock = mock.fn();

mock.module("../src/config/redis.js", { defaultExport: redisMock });
mock.module("../src/config/prisma.js", { defaultExport: prismaMock });
mock.module("../src/services/recordClick.js", {
  namedExports: { recordClick: recordClickMock },
});

const { getOriginalUrl } = await import("../src/services/getOriginalUrl.js");

// A promise that is resolved/rejected manually from the test.
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

// Lets pending microtasks/promise callbacks run.
const flush = () => new Promise((r) => setImmediate(r));

const DB_ROW = {
  id: 42,
  url: "https://example.com/target",
  shortUrl: "abc123",
  passwordHash: null,
  expiresAt: null,
};

const CACHED = { id: 7, url: "https://example.com/cached", passwordHash: null };

beforeEach(() => {
  for (const fn of [
    redisMock.get,
    redisMock.set,
    prismaMock.url.findUnique,
    recordClickMock,
  ]) {
    fn.mock.resetCalls();
    fn.mock.restore();
  }
  redisMock.set.mock.mockImplementation(async () => "OK");
  recordClickMock.mock.mockImplementation(async () => {});
});

for (const [label, setup, expectedId, expectedUrl] of [
  [
    "cache hit",
    () => redisMock.get.mock.mockImplementation(async () => CACHED),
    CACHED.id,
    CACHED.url,
  ],
  [
    "cache miss (DB lookup)",
    () => {
      redisMock.get.mock.mockImplementation(async () => null);
      prismaMock.url.findUnique.mock.mockImplementation(async () => DB_ROW);
    },
    DB_ROW.id,
    DB_ROW.url,
  ],
]) {
  describe(`getOriginalUrl – ${label}`, () => {
    it("does not resolve until recordClick has finished", async () => {
      setup();
      const click = deferred();
      recordClickMock.mock.mockImplementation(() => click.promise);

      let settled = false;
      const pending = getOriginalUrl("abc123").then((r) => {
        settled = true;
        return r;
      });

      await flush();
      assert.equal(recordClickMock.mock.callCount(), 1);
      assert.deepEqual(recordClickMock.mock.calls[0].arguments, [expectedId]);
      assert.equal(
        settled,
        false,
        "getOriginalUrl returned before the click was recorded",
      );

      click.resolve();
      assert.deepEqual(await pending, {
        passwordProtected: false,
        url: expectedUrl,
      });
    });

    it("propagates a recordClick failure instead of swallowing it", async () => {
      setup();
      recordClickMock.mock.mockImplementation(async () => {
        throw new Error("db down");
      });

      await assert.rejects(getOriginalUrl("abc123"), /db down/);
    });
  });
}

describe("getOriginalUrl – password protected links", () => {
  const passwordHash = bcrypt.hashSync("secret", 4);

  beforeEach(() => {
    redisMock.get.mock.mockImplementation(async () => ({
      ...CACHED,
      passwordHash,
    }));
  });

  it("does not record a click when no password is supplied", async () => {
    assert.deepEqual(await getOriginalUrl("abc123"), {
      passwordProtected: true,
    });
    assert.equal(recordClickMock.mock.callCount(), 0);
  });

  it("does not record a click for a wrong password", async () => {
    await assert.rejects(getOriginalUrl("abc123", "nope"), /Wrong Password/);
    assert.equal(recordClickMock.mock.callCount(), 0);
  });

  it("records the click exactly once for the correct password", async () => {
    const result = await getOriginalUrl("abc123", "  secret  ");
    assert.deepEqual(result, { passwordProtected: false, url: CACHED.url });
    assert.equal(recordClickMock.mock.callCount(), 1);
  });
});

describe("getOriginalUrl – unknown or expired links", () => {
  beforeEach(() => redisMock.get.mock.mockImplementation(async () => null));

  it("returns null and records nothing for an unknown short link", async () => {
    prismaMock.url.findUnique.mock.mockImplementation(async () => null);
    assert.equal(await getOriginalUrl("missing"), null);
    assert.equal(recordClickMock.mock.callCount(), 0);
  });

  it("throws and records nothing for an expired link", async () => {
    prismaMock.url.findUnique.mock.mockImplementation(async () => ({
      ...DB_ROW,
      expiresAt: new Date(Date.now() - 1000),
    }));
    await assert.rejects(getOriginalUrl("abc123"), /URL Expired/);
    assert.equal(recordClickMock.mock.callCount(), 0);
  });
});
