import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { fakeReq, fakeRes } from "./helpers/http.js";

process.env.JWT_SECRET = "test-secret";

const userSignUpMock = mock.fn();
const userLoginMock = mock.fn();
const createSessionMock = mock.fn();
const deleteSessionMock = mock.fn();

mock.module("../src/services/authService.js", {
  namedExports: { userSignUp: userSignUpMock, userLogin: userLoginMock },
});
mock.module("../src/services/sessionService.js", {
  namedExports: {
    createSession: createSessionMock,
    deleteSession: deleteSessionMock,
  },
});

const { signUpController, loginController, logoutController } = await import(
  "../src/controllers/authController.js"
);
const { refreshCookieOptions } = await import("../src/utils/cookieOptions.js");

const USER = { id: 3, name: "Ada", email: "ada@example.com" };

beforeEach(() => {
  for (const fn of [
    userSignUpMock,
    userLoginMock,
    createSessionMock,
    deleteSessionMock,
  ]) {
    fn.mock.resetCalls();
    fn.mock.restore();
  }
});

describe("signUpController", () => {
  for (const missing of ["name", "email", "password"]) {
    it(`returns 400 when ${missing} is missing`, async () => {
      const body = { name: "Ada", email: "ada@example.com", password: "pw" };
      delete body[missing];
      const res = fakeRes();
      await signUpController(fakeReq({ body }), res);
      assert.equal(res.statusCode, 400);
      assert.equal(userSignUpMock.mock.callCount(), 0);
    });
  }

  it("returns 201 with the created user", async () => {
    userSignUpMock.mock.mockImplementation(async () => ({ user: USER }));
    const res = fakeRes();
    await signUpController(
      fakeReq({ body: { name: "Ada", email: USER.email, password: "pw" } }),
      res,
    );
    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, { user: USER });
    assert.deepEqual(userSignUpMock.mock.calls[0].arguments, [
      "Ada",
      USER.email,
      "pw",
    ]);
  });

  it("returns 400 with the service's message when signup fails", async () => {
    userSignUpMock.mock.mockImplementation(async () => {
      throw new Error("User already exists");
    });
    const res = fakeRes();
    await signUpController(
      fakeReq({ body: { name: "Ada", email: USER.email, password: "pw" } }),
      res,
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "User already exists");
  });
});

describe("loginController", () => {
  it("returns 400 when email or password is missing", async () => {
    for (const body of [{ email: USER.email }, { password: "pw" }, {}]) {
      const res = fakeRes();
      await loginController(fakeReq({ body }), res);
      assert.equal(res.statusCode, 400);
    }
    assert.equal(userLoginMock.mock.callCount(), 0);
  });

  it("returns 400, sets no cookie and creates no session on a wrong password", async () => {
    userLoginMock.mock.mockImplementation(async () => {
      throw new Error("Wrong Password");
    });
    const res = fakeRes();
    await loginController(
      fakeReq({ body: { email: USER.email, password: "bad" } }),
      res,
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "Wrong Password");
    assert.equal(res.cookie.mock.callCount(), 0);
    assert.equal(createSessionMock.mock.callCount(), 0);
  });

  it("returns the user and an access token, and sets the refresh cookie", async () => {
    userLoginMock.mock.mockImplementation(async () => ({ user: USER }));
    createSessionMock.mock.mockImplementation(async () => "refresh-tok");
    const res = fakeRes();

    await loginController(
      fakeReq({ body: { email: USER.email, password: "pw" } }),
      res,
    );

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.user, USER);
    assert.equal(jwt.verify(res.body.accessToken, "test-secret").userId, 3);
    assert.deepEqual(createSessionMock.mock.calls[0].arguments, [3]);
    assert.deepEqual(res.cookie.mock.calls[0].arguments, [
      "refreshToken",
      "refresh-tok",
      refreshCookieOptions,
    ]);
    assert.equal(
      JSON.stringify(res.body).includes("refresh-tok"),
      false,
      "refresh token must only travel in the cookie",
    );
  });
});

describe("logoutController", () => {
  it("deletes the session and clears the cookie", async () => {
    deleteSessionMock.mock.mockImplementation(async () => {});
    const res = fakeRes();
    await logoutController(fakeReq({ cookies: { refreshToken: "tok" } }), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(deleteSessionMock.mock.calls[0].arguments, ["tok"]);
    assert.deepEqual(res.clearCookie.mock.calls[0].arguments, [
      "refreshToken",
      refreshCookieOptions,
    ]);
  });

  it("still succeeds and clears the cookie when there is no session cookie", async () => {
    const res = fakeRes();
    await logoutController(fakeReq(), res);
    assert.equal(res.statusCode, 200);
    assert.equal(deleteSessionMock.mock.callCount(), 0);
    assert.equal(res.clearCookie.mock.callCount(), 1);
  });

  it("returns 500 when deleting the session fails", async () => {
    deleteSessionMock.mock.mockImplementation(async () => {
      throw new Error("Redis down");
    });
    const res = fakeRes();
    await logoutController(fakeReq({ cookies: { refreshToken: "tok" } }), res);
    assert.equal(res.statusCode, 500);
  });
});
