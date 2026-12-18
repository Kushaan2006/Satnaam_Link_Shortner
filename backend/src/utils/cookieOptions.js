const isProduction = process.env.NODE_ENV === "production";

// Shared by every place that sets or clears the refresh cookie: clearCookie
// only works when the options match the ones the cookie was set with.
export const refreshCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? "none" : "lax",
  maxAge: 30 * 24 * 60 * 60 * 1000,
};
