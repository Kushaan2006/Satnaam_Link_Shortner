import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { fakeReq, fakeRes } from "./helpers/http.js";

const getOriginalUrlMock = mock.fn();
mock.module("../src/services/getOriginalUrl.js", {
  namedExports: { getOriginalUrl: getOriginalUrlMock },
});

const { redirectUrl } = await import(
  "../src/controllers/redirectUrlController.js"
);

const call = async ({ shortLink = "abc", body = {} } = {}) => {
  const res = fakeRes();
  await redirectUrl(fakeReq({ params: { shortLink }, body }), res);
  return res;
};

const throws = (message) => async () => {
  throw new Error(message);
};

describe("redirectUrl – status codes", () => {
  beforeEach(() => {
    getOriginalUrlMock.mock.resetCalls();
    getOriginalUrlMock.mock.restore();
  });

  it("returns 400 for a blank short link without a lookup", async () => {
    const res = await call({ shortLink: "   " });
    assert.equal(res.statusCode, 400);
    assert.equal(getOriginalUrlMock.mock.callCount(), 0);
  });

  it("passes the short link and password to the service", async () => {
    getOriginalUrlMock.mock.mockImplementation(async () => ({
      passwordProtected: false,
      url: "https://example.com",
    }));
    await call({ shortLink: "abc", body: { password: "pw" } });
    assert.deepEqual(getOriginalUrlMock.mock.calls[0].arguments, ["abc", "pw"]);
  });

  it("returns 404 for an unknown short link", async () => {
    getOriginalUrlMock.mock.mockImplementation(async () => null);
    assert.equal((await call()).statusCode, 404);
  });

  it('maps "Wrong Password" to 400', async () => {
    getOriginalUrlMock.mock.mockImplementation(throws("Wrong Password"));
    const res = await call({ body: { password: "nope" } });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "Wrong Password");
  });

  it('maps "URL Expired" to 410', async () => {
    getOriginalUrlMock.mock.mockImplementation(throws("URL Expired"));
    const res = await call();
    assert.equal(res.statusCode, 410);
    assert.equal(res.body.message, "URL Expired");
  });

  it("maps any other failure to 500", async () => {
    getOriginalUrlMock.mock.mockImplementation(throws("db down"));
    assert.equal((await call()).statusCode, 500);
  });
});

describe("redirectUrl – unsafe stored destinations", () => {
  beforeEach(() => getOriginalUrlMock.mock.resetCalls());

  it("refuses to return a javascript: URL stored before validation", async () => {
    getOriginalUrlMock.mock.mockImplementation(async () => ({
      passwordProtected: false,
      url: "javascript:alert(1)",
    }));
    const res = await call();
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.url, undefined);
  });

  it("returns an http(s) URL", async () => {
    getOriginalUrlMock.mock.mockImplementation(async () => ({
      passwordProtected: false,
      url: "https://example.com",
    }));
    const res = await call();
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.url, "https://example.com");
  });

  it("still asks for a password (no url in the response yet)", async () => {
    getOriginalUrlMock.mock.mockImplementation(async () => ({
      passwordProtected: true,
    }));
    const res = await call();
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { passwordProtected: true });
  });
});
