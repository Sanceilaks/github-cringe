import { expect, test } from "bun:test";

import { parsePersisted } from "./persisted";

test("storage restores only consent and the session", () => {
  const stored = parsePersisted({
    consentVersion: 1,
    repository: "secret/private",
    session: {
      token: "t".repeat(32),
      user: {
        githubId: 4,
        login: "octocat",
        avatarUrl: "http://example.test/avatar.png",
      },
    },
  });

  expect(stored.consentVersion).toBe(1);
  expect(stored.session?.user).toEqual({
    githubId: 4,
    login: "octocat",
    avatarUrl: null,
  });
  expect(JSON.stringify(stored)).not.toContain("secret/private");
});

test("a broken session does not count as signed in", () => {
  expect(
    parsePersisted({
      session: { token: "short", user: { githubId: 1, login: "a" } },
    }).session,
  ).toBeNull();
  expect(parsePersisted("nope")).toEqual({
    consentVersion: null,
    session: null,
  });
});
