import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { fakeReq, fakeRes } from "./helpers/http.js";

// In-memory stand-in for the parts of the Upstash client the limiters use.
// multi() queues commands and exec() runs them together, like MULTI/EXEC.
const store = new Map(); // key -> { count, ttl }
const commands = [];
let failNext = false;

const redisMock = {
  multi: () => {
    const queued = [];
    const tx = {
      incr: (key) => (queued.push(["incr", key]), tx),
      expire: (key, seconds, option) => (
        queued.push(["expire", key, seconds, option]), tx
      ),
      exec: async () => {
        if (failNext) throw new Error("Redis down");
        commands.push(queued);
        return queued.map(([cmd, key, seconds, option]) => {
          if (cmd === "incr") {
            const entry = store.get(key) ?? { count: 0, ttl: -1 };
            entry.count += 1;
            store.set(key, entry);
            return entry.count;
          }
          const entry = store.get(key);
          if (option === "NX" && entry.ttl !== -1) return 0;
          entry.ttl = seconds;
          return 1;
        });
      },
    };
    return tx;
  },
  ttl: async (key) => store.get(key)?.ttl ?? -2,
};

mock.module("../src/config/redis.js", { defaultExport: redisMock });

const { loginLimiter, signUpLimiter, refreshLimiter, createUrlLimiter } =
  await import("../src/middleware/rateLimiter.js");

const hit = async (limiter, req) => {
  const res = fakeRes();
  const next = mock.fn();
  await limiter(req, res, next);
  return { res, passed: next.mock.callCount() === 1 };
};

const LIMITERS = [
  ["loginLimiter", loginLimiter, "rateLimit:login:1.2.3.4", 600, fakeReq()],
  ["signUpLimiter", signUpLimiter, "rateLimit:signup:1.2.3.4", 3600, fakeReq()],
  ["refreshLimiter", refreshLimiter, "rateLimit:refresh:1.2.3.4", 5, fakeReq()],
  [
    "createUrlLimiter",
    createUrlLimiter,
    "rateLimit:createUrl:9",
    30,
    fakeReq({ user: { id: 9 } }),
  ],
];

for (const [name, limiter, key, window, req] of LIMITERS) {
  describe(name, () => {
    beforeEach(() => {
      store.clear();
      commands.length = 0;
      failNext = false;
    });

    it("sends INCR and EXPIRE NX together in one transaction", async () => {
      await hit(limiter, req);
      assert.deepEqual(commands, [
        [
          ["incr", key],
          ["expire", key, window, "NX"],
        ],
      ]);
    });

    it("allows 5 requests and blocks the 6th with 429", async () => {
      for (let i = 0; i < 5; i++) {
        assert.equal((await hit(limiter, req)).passed, true, `request ${i + 1}`);
      }
      const { res, passed } = await hit(limiter, req);
      assert.equal(passed, false);
      assert.equal(res.statusCode, 429);
    });

    it("gives a key stuck without a TTL its expiry back", async () => {
      // Simulates a key left behind by the old INCR-then-EXPIRE code.
      store.set(key, { count: 3, ttl: -1 });
      await hit(limiter, req);
      assert.equal(store.get(key).ttl, window);
    });

    it("lets the request through when Redis fails", async () => {
      failNext = true;
      assert.equal((await hit(limiter, req)).passed, true);
      assert.equal(store.has(key), false);
    });
  });
}
