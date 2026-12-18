import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { fakeReq, fakeRes } from "./helpers/http.js";

process.env.JWT_SECRET = "test-secret";

const { checkAuth } = await import("../src/middleware/authMiddleware.js");

const run = (authorization) => {
  const req = fakeReq({ headers: authorization ? { authorization } : {} });
  const res = fakeRes();
  const next = mock.fn();
  checkAuth(req, res, next);
  return { req, res, next };
};

const expectRejected = ({ res, next }, message) => {
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, message);
  assert.equal(next.mock.callCount(), 0);
};

describe("checkAuth", () => {
  it("rejects a request with no Authorization header", () => {
    expectRejected(run(), "Authorization token missing");
  });

  it("rejects a non-Bearer scheme", () => {
    expectRejected(run("Basic dXNlcjpwYXNz"), "Invalid authorization format");
  });

  it("rejects 'Bearer' with no token", () => {
    expectRejected(run("Bearer"), "Invalid authorization format");
  });

  it("rejects a token signed with a different secret", () => {
    const token = jwt.sign({ userId: 1 }, "someone-elses-secret");
    expectRejected(run(`Bearer ${token}`), "Invalid or expired token");
  });

  it("rejects an expired token", () => {
    const token = jwt.sign(
      { userId: 1, exp: Math.floor(Date.now() / 1000) - 10 },
      "test-secret",
    );
    expectRejected(run(`Bearer ${token}`), "Invalid or expired token");
  });

  it("rejects a garbage token", () => {
    expectRejected(run("Bearer not.a.jwt"), "Invalid or expired token");
  });

  it("sets req.user.id from a valid token and calls next", () => {
    const token = jwt.sign({ userId: 42 }, "test-secret", { expiresIn: "15m" });
    const { req, res, next } = run(`Bearer ${token}`);
    assert.equal(next.mock.callCount(), 1);
    assert.deepEqual(req.user, { id: 42 });
    assert.equal(res.statusCode, undefined);
  });
});
