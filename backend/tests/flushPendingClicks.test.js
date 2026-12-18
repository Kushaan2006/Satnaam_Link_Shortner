import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { createFakeRedis } from "./helpers/fakeRedisHashes.js";

const redis = createFakeRedis();

// Fake Prisma: upsert() returns a description of the write, and
// $transaction() applies them all to `saved` (or fails as a whole).
const saved = new Map(); // "urlId|YYYY-MM-DD" -> clicks
let failTransaction = false;
let beforeTransaction = async () => {};

const prismaMock = {
  clicks: { upsert: mock.fn((args) => args) },
  $transaction: mock.fn(async (writes) => {
    await beforeTransaction();
    if (failTransaction) throw new Error("Postgres down");
    for (const { where, update } of writes) {
      const { urlId, date } = where.urlId_date;
      const id = `${urlId}|${date.toISOString().slice(0, 10)}`;
      saved.set(id, (saved.get(id) ?? 0) + update.clicks.increment);
    }
  }),
};

mock.module("../src/config/redis.js", { defaultExport: redis });
mock.module("../src/config/prisma.js", { defaultExport: prismaMock });

const { flushPendingClicks } = await import(
  "../src/services/flushPendingClicks.js"
);

const pending = (urlId) => redis.hashes.get(`clicks:pending:${urlId}`);

describe("flushPendingClicks", () => {
  beforeEach(() => {
    redis.hashes.clear();
    redis.failNextExec = false;
    saved.clear();
    failTransaction = false;
    beforeTransaction = async () => {};
    prismaMock.clicks.upsert.mock.resetCalls();
    prismaMock.$transaction.mock.resetCalls();
  });

  it("does nothing when there are no pending clicks", async () => {
    await flushPendingClicks([5]);
    assert.equal(prismaMock.$transaction.mock.callCount(), 0);
  });

  it("moves every pending day into Postgres and clears Redis", async () => {
    await redis.hincrby("clicks:pending:5", "2026-12-17", 3);
    await redis.hincrby("clicks:pending:5", "2026-12-18", 2);

    await flushPendingClicks([5]);

    assert.equal(saved.get("5|2026-12-17"), 3);
    assert.equal(saved.get("5|2026-12-18"), 2);
    assert.equal(pending(5), undefined);
  });

  it("upserts on the urlId_date key at UTC midnight, creating rows when missing", async () => {
    await redis.hincrby("clicks:pending:5", "2026-12-18", 4);
    await flushPendingClicks([5]);
    assert.deepEqual(prismaMock.clicks.upsert.mock.calls[0].arguments[0], {
      where: {
        urlId_date: { urlId: 5, date: new Date("2026-12-18T00:00:00.000Z") },
      },
      update: { clicks: { increment: 4 } },
      create: { urlId: 5, date: new Date("2026-12-18T00:00:00.000Z"), clicks: 4 },
    });
  });

  it("writes all of a link's days in one Postgres transaction", async () => {
    await redis.hincrby("clicks:pending:5", "2026-12-17", 1);
    await redis.hincrby("clicks:pending:5", "2026-12-18", 1);
    await flushPendingClicks([5]);
    assert.equal(prismaMock.$transaction.mock.callCount(), 1);
    assert.equal(prismaMock.$transaction.mock.calls[0].arguments[0].length, 2);
  });

  it("flushes several links", async () => {
    await redis.hincrby("clicks:pending:5", "2026-12-18", 1);
    await redis.hincrby("clicks:pending:6", "2026-12-18", 7);
    await flushPendingClicks([5, 6, 7]);
    assert.equal(saved.get("5|2026-12-18"), 1);
    assert.equal(saved.get("6|2026-12-18"), 7);
  });

  it("does not double count when two flushes run at once", async () => {
    await redis.hincrby("clicks:pending:5", "2026-12-18", 10);
    await Promise.all([flushPendingClicks([5]), flushPendingClicks([5])]);
    assert.equal(saved.get("5|2026-12-18"), 10);
  });

  it("keeps clicks that arrive while a flush is writing to Postgres", async () => {
    await redis.hincrby("clicks:pending:5", "2026-12-18", 10);
    beforeTransaction = () => redis.hincrby("clicks:pending:5", "2026-12-18", 1);

    await flushPendingClicks([5]);

    assert.equal(saved.get("5|2026-12-18"), 10);
    assert.deepEqual(pending(5), { "2026-12-18": 1 });
  });

  it("puts the counts back, without throwing, when Postgres fails", async () => {
    await redis.hincrby("clicks:pending:5", "2026-12-18", 10);
    failTransaction = true;
    beforeTransaction = () => redis.hincrby("clicks:pending:5", "2026-12-18", 1);

    await flushPendingClicks([5]);

    assert.equal(saved.size, 0);
    assert.deepEqual(pending(5), { "2026-12-18": 11 });

    // The next flush saves everything.
    failTransaction = false;
    beforeTransaction = async () => {};
    await flushPendingClicks([5]);
    assert.equal(saved.get("5|2026-12-18"), 11);
  });

  it("does not throw and keeps the counts when Redis fails", async () => {
    await redis.hincrby("clicks:pending:5", "2026-12-18", 10);
    redis.failNextExec = true;
    await flushPendingClicks([5]);
    assert.deepEqual(pending(5), { "2026-12-18": 10 });
    assert.equal(saved.size, 0);
  });

  it("still flushes the other links when one fails", async () => {
    await redis.hincrby("clicks:pending:5", "2026-12-18", 1);
    await redis.hincrby("clicks:pending:6", "2026-12-18", 1);
    redis.failNextExec = true; // the first link's take fails
    await flushPendingClicks([5, 6]);
    assert.equal(saved.get("6|2026-12-18"), 1);
    assert.deepEqual(pending(5), { "2026-12-18": 1 });
  });
});
