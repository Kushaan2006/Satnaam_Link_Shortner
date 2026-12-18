// getUrlsController, getAnalytics and getMeController: the read-only,
// logged-in endpoints.
import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { fakeReq, fakeRes } from "./helpers/http.js";

const prismaMock = {
  url: { findFirst: mock.fn() },
  user: { findUnique: mock.fn() },
};
const getAllUrlsMock = mock.fn();
const getAnalysisMock = mock.fn();

mock.module("../src/config/prisma.js", { defaultExport: prismaMock });
mock.module("../src/services/getAllUrls.js", {
  namedExports: { getAllUrls: getAllUrlsMock },
});
mock.module("../src/services/getAnalysis.js", {
  namedExports: { getAnalysis: getAnalysisMock },
});

const { getUrlsController } = await import(
  "../src/controllers/getUrlsController.js"
);
const { getAnalytics } = await import("../src/controllers/getAnalytics.js");
const { getMeController } = await import(
  "../src/controllers/getMeController.js"
);

const fail = async () => {
  throw new Error("db down");
};

beforeEach(() => {
  for (const fn of [
    prismaMock.url.findFirst,
    prismaMock.user.findUnique,
    getAllUrlsMock,
    getAnalysisMock,
  ]) {
    fn.mock.resetCalls();
    fn.mock.restore();
  }
});

describe("getUrlsController", () => {
  it("returns the logged-in user's links", async () => {
    const urls = [{ id: 1, shortUrl: "abc", totalClicks: 3 }];
    getAllUrlsMock.mock.mockImplementation(async () => urls);
    const res = fakeRes();
    await getUrlsController(fakeReq({ user: { id: 9 } }), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, urls);
    assert.deepEqual(getAllUrlsMock.mock.calls[0].arguments, [9]);
  });

  it("returns 500 when the lookup fails", async () => {
    getAllUrlsMock.mock.mockImplementation(fail);
    const res = fakeRes();
    await getUrlsController(fakeReq({ user: { id: 9 } }), res);
    assert.equal(res.statusCode, 500);
  });
});

describe("getAnalytics", () => {
  const req = () => fakeReq({ params: { id: "5" }, user: { id: 9 } });

  it("only looks up the link among the user's own links", async () => {
    prismaMock.url.findFirst.mock.mockImplementation(async () => null);
    await getAnalytics(req(), fakeRes());
    assert.deepEqual(prismaMock.url.findFirst.mock.calls[0].arguments[0], {
      where: { id: 5, userId: 9 },
    });
  });

  it("returns 403 and no data for someone else's link", async () => {
    prismaMock.url.findFirst.mock.mockImplementation(async () => null);
    const res = fakeRes();
    await getAnalytics(req(), res);
    assert.equal(res.statusCode, 403);
    assert.equal(getAnalysisMock.mock.callCount(), 0);
  });

  it("returns the daily click rows for the user's own link", async () => {
    const rows = [{ date: "2026-12-17", clicks: 4 }];
    prismaMock.url.findFirst.mock.mockImplementation(async () => ({ id: 5 }));
    getAnalysisMock.mock.mockImplementation(async () => rows);
    const res = fakeRes();
    await getAnalytics(req(), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, rows);
    assert.deepEqual(getAnalysisMock.mock.calls[0].arguments, [5]);
  });

  it("returns 500 when the database fails", async () => {
    prismaMock.url.findFirst.mock.mockImplementation(fail);
    const res = fakeRes();
    await getAnalytics(req(), res);
    assert.equal(res.statusCode, 500);
  });
});

describe("getMeController", () => {
  it("returns the user without selecting the password hash", async () => {
    const user = { id: 9, name: "Ada", email: "ada@example.com" };
    prismaMock.user.findUnique.mock.mockImplementation(async () => user);
    const res = fakeRes();
    await getMeController(fakeReq({ user: { id: 9 } }), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { user });
    const { where, select } = prismaMock.user.findUnique.mock.calls[0].arguments[0];
    assert.deepEqual(where, { id: 9 });
    assert.deepEqual(select, { id: true, name: true, email: true });
  });

  it("returns 404 when the user no longer exists", async () => {
    prismaMock.user.findUnique.mock.mockImplementation(async () => null);
    const res = fakeRes();
    await getMeController(fakeReq({ user: { id: 9 } }), res);
    assert.equal(res.statusCode, 404);
  });

  it("returns 500 when the database fails", async () => {
    prismaMock.user.findUnique.mock.mockImplementation(fail);
    const res = fakeRes();
    await getMeController(fakeReq({ user: { id: 9 } }), res);
    assert.equal(res.statusCode, 500);
  });
});
