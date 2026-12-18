import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isSafeRedirectUrl,
  validateCustomSlug,
  validateUrl,
} from "../src/utils/validateInput.js";

describe("isSafeRedirectUrl", () => {
  for (const url of [
    "https://example.com",
    "http://example.com/path?q=1#x",
    "HTTPS://EXAMPLE.COM",
  ]) {
    it(`accepts ${url}`, () => assert.equal(isSafeRedirectUrl(url), true));
  }

  for (const url of [
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.com",
    "example.com",
    "//example.com",
    "",
  ]) {
    it(`rejects ${JSON.stringify(url)}`, () =>
      assert.equal(isSafeRedirectUrl(url), false));
  }

  it("rejects non-strings", () => {
    assert.equal(isSafeRedirectUrl(undefined), false);
    assert.equal(isSafeRedirectUrl(null), false);
    assert.equal(isSafeRedirectUrl({ href: "https://x.com" }), false);
  });
});

describe("validateUrl", () => {
  it("reports a missing or blank URL", () => {
    assert.equal(validateUrl(undefined), "URL is missing");
    assert.equal(validateUrl("   "), "URL is missing");
  });

  it("rejects javascript: URLs, even with surrounding spaces", () => {
    assert.match(validateUrl("  javascript:alert(1)  "), /http/);
  });

  it("accepts an http(s) URL with surrounding spaces", () => {
    assert.equal(validateUrl("  https://example.com  "), null);
  });
});

describe("validateCustomSlug", () => {
  it("treats missing or blank as 'generate one'", () => {
    assert.equal(validateCustomSlug(undefined), null);
    assert.equal(validateCustomSlug(null), null);
    assert.equal(validateCustomSlug(""), null);
    assert.equal(validateCustomSlug("   "), null);
  });

  for (const slug of ["abc", "my-link", "My_Link_2", "a".repeat(30), " abc "]) {
    it(`accepts ${JSON.stringify(slug)}`, () =>
      assert.equal(validateCustomSlug(slug), null));
  }

  for (const slug of [
    "ab",
    "a".repeat(31),
    "has space",
    "a/b",
    "../x",
    "q?x=1",
    "frag#x",
    "dot.ted",
    "émoji",
  ]) {
    it(`rejects malformed ${JSON.stringify(slug)}`, () =>
      assert.match(validateCustomSlug(slug), /3-30 characters/));
  }

  for (const slug of ["dashboard", "Dashboard", "ANALYTICS", "api"]) {
    it(`rejects reserved ${slug}`, () =>
      assert.match(validateCustomSlug(slug), /reserved/));
  }

  it("rejects non-strings", () => {
    assert.equal(validateCustomSlug(123), "Invalid custom link");
  });
});
