import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { createFakeRedis } from "./helpers/fakeRedisHashes.js";

const redis = createFakeRedis();
mock.module("../src/config/redis.js", { defaultExport: redis });

const { recordClick, pendingClicksKey } = await import(
  "../src/services/recordClick.js"
);

const at = (iso) => mock.timers.enable({ apis: ["Date"], now: Date.parse(iso) });

describe("recordClick", () => {
  afterEach(() => {
    mock.timers.reset();
    redis.hashes.clear();
  });

  it("counts the click in Redis under the link's pending hash", async () => {
    at("2026-12-18T10:00:00.000Z");
    await recordClick(5);
    await recordClick(5);
    assert.deepEqual(redis.hashes.get("clicks:pending:5"), { "2026-12-18": 2 });
  });

  it("keeps links separate", async () => {
    at("2026-12-18T10:00:00.000Z");
    await recordClick(5);
    await recordClick(6);
    assert.deepEqual(redis.hashes.get(pendingClicksKey(5)), { "2026-12-18": 1 });
    assert.deepEqual(redis.hashes.get(pendingClicksKey(6)), { "2026-12-18": 1 });
  });

  it("splits days at UTC midnight", async () => {
    at("2026-12-17T23:59:59.999Z");
    await recordClick(5);
    mock.timers.reset();
    at("2026-12-18T00:00:00.000Z");
    await recordClick(5);
    assert.deepEqual(redis.hashes.get("clicks:pending:5"), {
      "2026-12-17": 1,
      "2026-12-18": 1,
    });
  });

  it("propagates a Redis failure (the redirect fails, as before)", async () => {
    const original = redis.hincrby;
    redis.hincrby = async () => {
      throw new Error("Redis down");
    };
    try {
      await assert.rejects(recordClick(5), /Redis down/);
    } finally {
      redis.hincrby = original;
    }
  });
});
