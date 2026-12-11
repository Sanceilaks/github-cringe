import { expect, test } from "bun:test";

import { isExchangeCode, isOwner, isRepoName, isSessionToken } from "./names";

test("accepts names the server also accepts", () => {
  expect(isOwner("octocat")).toBe(true);
  expect(isOwner("a-b")).toBe(true);
  expect(isRepoName("hello-world")).toBe(true);
  expect(isRepoName("v1.0_release")).toBe(true);
});

test("rejects names that cannot go in a path", () => {
  expect(isOwner("-octocat")).toBe(false);
  expect(isOwner("octo--cat")).toBe(false);
  expect(isOwner("has space")).toBe(false);
  expect(isRepoName(".hidden")).toBe(false);
  expect(isRepoName("..")).toBe(false);
  expect(isRepoName("a/b")).toBe(false);
});

test("a login code and a session token have different length rules", () => {
  expect(isExchangeCode("short-code")).toBe(true);
  expect(isExchangeCode("has space")).toBe(false);
  expect(isSessionToken("short-code")).toBe(false);
  expect(isSessionToken("a".repeat(32))).toBe(true);
});
