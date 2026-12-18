import { mock } from "node:test";

// Minimal Express-like response that records what the handler did.
export const fakeRes = () => {
  const res = {
    statusCode: undefined,
    body: undefined,
    status: mock.fn((code) => {
      res.statusCode = code;
      return res;
    }),
    json: mock.fn((body) => {
      res.body = body;
      return res;
    }),
    cookie: mock.fn(() => res),
    clearCookie: mock.fn(() => res),
  };
  return res;
};

export const fakeReq = ({
  body = {},
  params = {},
  cookies = {},
  headers = {},
  user,
  ip = "1.2.3.4",
} = {}) => ({ body, params, cookies, headers, user, ip });
