// getAllUrls and getAnalysis must save pending Redis clicks before they
// read Postgres, so the numbers they return are current.
import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

const order = [];
const flushMock = mock.fn(async () => order.push("flush"));
const prismaMock = {
  url: { findMany: mock.fn() },
  clicks: { findMany: mock.fn() },
};

mock.module("../src/services/flushPendingClicks.js", {
  namedExports: { flushPendingClicks: flushMock },
});
mock.module("../src/config/prisma.js", { defaultExport: prismaMock });

const { getAllUrls } = await import("../src/services/getAllUrls.js");
const { getAnalysis } = await import("../src/services/getAnalysis.js");

const ROWS = [
  {
    id: 1,
    url: "https://a.com",
    shortUrl: "aaa",
    dateTime: "2026-12-01",
    passwordHash: "secret-hash",
    expiresAt: null,
    click: [{ clicks: 2 }, { clicks: 3 }],
  },
  {
    id: 2,
    url: "https://b.com",
    shortUrl: "bbb",
    dateTime: "2026-12-02",
    passwordHash: null,
    expiresAt: null,
    click: [],
  },
];

beforeEach(() => {
  order.length = 0;
  for (const fn of [flushMock, prismaMock.url.findMany, prismaMock.clicks.findMany]) {
    fn.mock.resetCalls();
  }
});

describe("getAllUrls", () => {
  beforeEach(() => {
    prismaMock.url.findMany.mock.mockImplementation(async ({ select }) => {
      order.push(select ? "ids" : "urls");
      return select ? ROWS.map(({ id }) => ({ id })) : ROWS;
    });
  });

  it("flushes the user's links before reading their totals", async () => {
    await getAllUrls(9);
    assert.deepEqual(order, ["ids", "flush", "urls"]);
    assert.deepEqual(flushMock.mock.calls[0].arguments, [[1, 2]]);
    for (const call of prismaMock.url.findMany.mock.calls) {
      assert.deepEqual(call.arguments[0].where, { userId: 9 });
    }
  });

  it("sums daily clicks and returns only public fields", async () => {
    assert.deepEqual(await getAllUrls(9), [
      { id: 1, url: "https://a.com", shortUrl: "aaa", dateTime: "2026-12-01", totalClicks: 5 },
      { id: 2, url: "https://b.com", shortUrl: "bbb", dateTime: "2026-12-02", totalClicks: 0 },
    ]);
  });
});

describe("getAnalysis", () => {
  it("flushes the link, then returns its daily rows oldest first", async () => {
    const rows = [{ date: "2026-12-17", clicks: 4 }];
    prismaMock.clicks.findMany.mock.mockImplementation(async () => {
      order.push("rows");
      return rows;
    });

    assert.deepEqual(await getAnalysis(5), rows);
    assert.deepEqual(order, ["flush", "rows"]);
    assert.deepEqual(flushMock.mock.calls[0].arguments, [[5]]);
    assert.deepEqual(prismaMock.clicks.findMany.mock.calls[0].arguments[0], {
      where: { urlId: 5 },
      orderBy: { date: "asc" },
    });
  });
});
