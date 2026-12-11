import { expect, test } from "bun:test";

import { DEFAULT_API_BASE, apiBaseUrl, apiHostPermissions } from "./config";

test("without configuration the local server stays the default", () => {
  expect(apiBaseUrl({})).toBe(DEFAULT_API_BASE);
  expect(apiBaseUrl({ WXT_API_BASE_URL: "not a url" })).toBe(DEFAULT_API_BASE);
});

test("a build-time address is accepted without a trailing slash", () => {
  expect(apiBaseUrl({ WXT_API_BASE_URL: "https://cringe.example/" })).toBe(
    "https://cringe.example",
  );
});

test("permissions cover local development and the configured server once", () => {
  expect(
    apiHostPermissions([
      "http://127.0.0.1:3000",
      "http://127.0.0.1:3000/",
      "https://cringe.example",
    ]),
  ).toEqual(["http://127.0.0.1:3000/*", "https://cringe.example/*"]);
});
