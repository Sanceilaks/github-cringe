import { expect, test } from "bun:test";

import type { Api } from "./api";
import { dispatch } from "./dispatch";
import { CONSENT_VERSION } from "./messages";
import type { Stored } from "./persisted";
import { createService, type Store } from "./service";

const context = {
  extensionId: "extension",
  extensionOrigin: "chrome-extension://extension/",
  openPopup: () => Promise.resolve(),
};

test("a GitHub page cannot exchange a login code", async () => {
  const api = fakeApi();
  const service = createService(
    store({ consentVersion: CONSENT_VERSION, session: null }),
    api,
  );

  await expect(
    dispatch(
      service,
      { type: "auth:exchange", code: "one-time" },
      githubSender(),
      context,
    ),
  ).resolves.toEqual({ ok: false, error: "bad_request" });
  expect(api.calls).toEqual([]);
});

test("the extension window cannot request a reaction by name", async () => {
  const api = fakeApi();
  const service = createService(
    store({ consentVersion: CONSENT_VERSION, session: null }),
    api,
  );

  await expect(
    dispatch(
      service,
      { type: "reaction:read", owner: "torvalds", name: "linux" },
      { id: "extension", url: "chrome-extension://extension/popup.html" },
      context,
    ),
  ).resolves.toEqual({ ok: false, error: "bad_request" });
  expect(api.calls).toEqual([]);
});

test("another site cannot read the count", async () => {
  const api = fakeApi();
  const service = createService(
    store({ consentVersion: CONSENT_VERSION, session: null }),
    api,
  );

  await expect(
    dispatch(
      service,
      { type: "reaction:read", owner: "torvalds", name: "linux" },
      { id: "extension", url: "https://evil.example/torvalds/linux" },
      context,
    ),
  ).resolves.toEqual({ ok: false, error: "bad_request" });
  expect(api.calls).toEqual([]);
});

test("a public GitHub page receives only the count after consent", async () => {
  const api = fakeApi();
  const service = createService(
    store({ consentVersion: CONSENT_VERSION, session: null }),
    api,
  );

  await expect(
    dispatch(
      service,
      { type: "reaction:read", owner: "torvalds", name: "linux" },
      githubSender(),
      context,
    ),
  ).resolves.toEqual({
    ok: true,
    type: "reaction",
    reaction: { count: 1, reacted: false },
  });
});

function githubSender(): { id: string; url: string } {
  return { id: "extension", url: "https://github.com/torvalds/linux" };
}

function store(initial: Stored): Store {
  let state = initial;
  return {
    async load() {
      return state;
    },
    async save(next) {
      state = next;
    },
  };
}

function fakeApi(): Api & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async exchange() {
      calls.push("exchange");
      return {
        token: "t".repeat(32),
        user: { githubId: 1, login: "octocat", avatarUrl: null },
      };
    },
    async logout() {
      calls.push("logout");
    },
    async deleteAccount() {
      calls.push("delete");
    },
    async readReaction() {
      calls.push("read");
      return { count: 1, reacted: false };
    },
    async addReaction() {
      calls.push("add");
    },
    async removeReaction() {
      calls.push("remove");
    },
  };
}
