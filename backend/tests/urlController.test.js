import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { fakeReq, fakeRes } from "./helpers/http.js";

const createShortUrlMock = mock.fn();
mock.module("../src/services/urlService.js", {
  namedExports: { createShortUrl: createShortUrlMock },
});

const { createUrl } = await import("../src/controllers/urlController.js");

const call = async (body) => {
  const res = fakeRes();
  await createUrl(fakeReq({ body, user: { id: 7 } }), res);
  return res;
};

describe("createUrl – input validation", () => {
  beforeEach(() => {
    createShortUrlMock.mock.resetCalls();
    createShortUrlMock.mock.mockImplementation(async (url, custom) => ({
      id: 1,
      url,
      shortUrl: custom ?? "abc1234",
    }));
  });

  it("rejects a javascript: URL with 400 and creates nothing", async () => {
    const res = await call({ url: "javascript:alert(document.cookie)" });
    assert.equal(res.statusCode, 400);
    assert.equal(createShortUrlMock.mock.callCount(), 0);
  });

  it("rejects a URL without a scheme", async () => {
    const res = await call({ url: "example.com" });
    assert.equal(res.statusCode, 400);
    assert.equal(createShortUrlMock.mock.callCount(), 0);
  });

  it("rejects a malformed custom slug", async () => {
    const res = await call({ url: "https://example.com", custom: "a/b" });
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /3-30 characters/);
    assert.equal(createShortUrlMock.mock.callCount(), 0);
  });

  it("rejects a slug that shadows a frontend route", async () => {
    const res = await call({ url: "https://example.com", custom: "Dashboard" });
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /reserved/);
    assert.equal(createShortUrlMock.mock.callCount(), 0);
  });

  it("creates a link with a trimmed URL and a valid custom slug", async () => {
    const res = await call({ url: "  https://example.com  ", custom: "my-link" });
    assert.equal(res.statusCode, 201);
    const [url, custom, userId] = createShortUrlMock.mock.calls[0].arguments;
    assert.equal(url, "https://example.com");
    assert.equal(custom, "my-link");
    assert.equal(userId, 7);
  });

  it("rejects an unparseable expiry date", async () => {
    const res = await call({ url: "https://example.com", expiry: "not a date" });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "Invalid expiry date");
    assert.equal(createShortUrlMock.mock.callCount(), 0);
  });

  it("rejects an expiry date in the past", async () => {
    const res = await call({
      url: "https://example.com",
      expiry: new Date(Date.now() - 60_000).toISOString(),
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "Please enter a date in future");
    assert.equal(createShortUrlMock.mock.callCount(), 0);
  });

  it("rejects hasPassword without a password", async () => {
    const res = await call({ url: "https://example.com", hasPassword: true });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "No password detected");
    assert.equal(createShortUrlMock.mock.callCount(), 0);
  });

  it("passes a future expiry as a Date, and the password, to the service", async () => {
    const expiry = new Date(Date.now() + 3_600_000).toISOString();
    const res = await call({
      url: "https://example.com",
      expiry,
      hasPassword: true,
      password: "pw",
    });
    assert.equal(res.statusCode, 201);
    const [, , , expiryArg, passwordArg] =
      createShortUrlMock.mock.calls[0].arguments;
    assert.ok(expiryArg instanceof Date);
    assert.equal(expiryArg.toISOString(), expiry);
    assert.equal(passwordArg, "pw");
  });

  it("passes a null expiry when none is given", async () => {
    await call({ url: "https://example.com" });
    assert.equal(createShortUrlMock.mock.calls[0].arguments[3], null);
  });

  it("creates a link with no custom slug", async () => {
    const res = await call({ url: "https://example.com", custom: "" });
    assert.equal(res.statusCode, 201);
    assert.equal(createShortUrlMock.mock.callCount(), 1);
  });
});
