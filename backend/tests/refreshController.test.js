import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { fakeReq, fakeRes } from "./helpers/http.js";

process.env.JWT_SECRET = "test-secret";

const getSessionMock = mock.fn();
const deleteSessionMock = mock.fn(async () => {});
const prismaMock = { user: { findUnique: mock.fn() } };

mock.module("../src/services/sessionService.js", {
  namedExports: { getSession: getSessionMock, deleteSession: deleteSessionMock },
});
mock.module("../src/config/prisma.js", { defaultExport: prismaMock });

const { refreshController } = await import(
  "../src/controllers/refreshController.js"
);

const call = async (cookies = { refreshToken: "tok" }) => {
  const res = fakeRes();
  await refreshController(fakeReq({ cookies }), res);
  return res;
};

describe("refreshController", () => {
  beforeEach(() => {
    getSessionMock.mock.resetCalls();
    deleteSessionMock.mock.resetCalls();
    prismaMock.user.findUnique.mock.resetCalls();
  });

  it("returns 401 when there is no refresh cookie", async () => {
    const res = await call({});
    assert.equal(res.statusCode, 401);
  });

  it("returns 401 when the session is unknown or expired", async () => {
    getSessionMock.mock.mockImplementation(async () => null);
    const res = await call();
    assert.equal(res.statusCode, 401);
  });

  it("returns 401 (not 500) and drops the session when the user was deleted", async () => {
    getSessionMock.mock.mockImplementation(async () => 5);
    prismaMock.user.findUnique.mock.mockImplementation(async () => null);

    const res = await call();

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.accessToken, undefined);
    assert.equal(deleteSessionMock.mock.callCount(), 1);
    assert.equal(deleteSessionMock.mock.calls[0].arguments[0], "tok");
    assert.equal(res.clearCookie.mock.callCount(), 1);
    assert.equal(res.clearCookie.mock.calls[0].arguments[0], "refreshToken");
  });

  it("issues a new access token for an existing user", async () => {
    const user = { id: 5, name: "A", email: "a@example.com" };
    getSessionMock.mock.mockImplementation(async () => 5);
    prismaMock.user.findUnique.mock.mockImplementation(async () => user);

    const res = await call();

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.user, user);
    assert.equal(jwt.verify(res.body.accessToken, "test-secret").userId, 5);
    assert.equal(deleteSessionMock.mock.callCount(), 0);
  });
});
