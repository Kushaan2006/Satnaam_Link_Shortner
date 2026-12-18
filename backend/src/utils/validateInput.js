// Input rules for creating short links. Each validator returns an error
// message for the client, or null when the input is fine.

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

// Short links are served from the frontend root (/:url), so a slug must not
// shadow a frontend route or the /api proxy (see frontend/vercel.json).
// React Router matches paths case-insensitively, so compare in lower case.
const RESERVED_SLUGS = new Set(["api", "dashboard", "analytics"]);

const SLUG_PATTERN = /^[A-Za-z0-9_-]{3,30}$/;

// True only for absolute http(s) URLs. The frontend sends the browser to the
// stored URL with window.location.href, so anything else (javascript:,
// data:, ...) would run in our origin.
export const isSafeRedirectUrl = (value) => {
  if (typeof value !== "string") return false;
  try {
    return ALLOWED_PROTOCOLS.has(new URL(value).protocol);
  } catch {
    return false;
  }
};

export const validateUrl = (url) => {
  if (typeof url !== "string" || !url.trim()) return "URL is missing";
  if (!isSafeRedirectUrl(url.trim())) {
    return "Please enter a valid http:// or https:// URL";
  }
  return null;
};

// `custom` is optional: empty or missing means "generate a code".
export const validateCustomSlug = (custom) => {
  if (custom === undefined || custom === null) return null;
  if (typeof custom !== "string") return "Invalid custom link";

  const slug = custom.trim();
  if (!slug) return null;

  if (!SLUG_PATTERN.test(slug)) {
    return "Custom links must be 3-30 characters: letters, numbers, - or _";
  }
  if (RESERVED_SLUGS.has(slug.toLowerCase())) {
    return "That custom link is reserved, please choose another";
  }
  return null;
};
