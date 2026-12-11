import { expect, test } from "bun:test";

import { RequestError, type Api } from "./api";
import { CONSENT_VERSION } from "./messages";
import { emptyStored, type Stored } from "./persisted";
import { createService, type Store } from "./service";

test("before consent the repository name is not sent to the API", async () => {
  const api = fakeApi();
  const { store } = memory();
  const service = createService(store, api);

  await expect(service.readReaction("torvalds", "linux")).resolves.toEqual({
    ok: false,
    error: "consent_required",
  });
  expect(api.calls).toEqual([]);
});

test("after consent it reads the count and does not return the token", async () => {
  const api = fakeApi();
  const { store } = memory({ consentVersion: CONSENT_VERSION, session: null });
  const service = createService(store, api);

  await expect(service.readReaction("torvalds", "linux")).resolves.toEqual({
    ok: true,
    type: "reaction",
    reaction: { count: 2, reacted: false },
  });
  expect(api.calls).toEqual(["read"]);
});

test("a malformed name is rejected before the request", async () => {
  const api = fakeApi();
  const { store } = memory({ consentVersion: CONSENT_VERSION, session: null });
  const service = createService(store, api);

  await expect(service.readReaction("a/b", "linux")).resolves.toEqual({
    ok: false,
    error: "bad_request",
  });
  expect(api.calls).toEqual([]);
});

test("sign-in stores the session and the response contains only the profile", async () => {
  const api = fakeApi();
  const { store, box } = memory({
    consentVersion: CONSENT_VERSION,
    session: null,
  });
  const service = createService(store, api);

  await expect(service.exchange("one-time")).resolves.toEqual({
    ok: true,
    type: "user",
    user: { githubId: 1, login: "octocat", avatarUrl: null },
  });
  expect(box.state.session?.token).toBe("t".repeat(32));
  expect(JSON.stringify(await service.sessionStatus())).not.toContain(
    "t".repeat(32),
  );
});

test("a failed logout keeps the session so it can be revoked again", async () => {
  const api = fakeApi();
  api.logout = () => Promise.reject(new RequestError("network"));
  const session = {
    token: "t".repeat(32),
    user: { githubId: 1, login: "octocat", avatarUrl: null },
  };
  const { store, box } = memory({ consentVersion: CONSENT_VERSION, session });
  const service = createService(store, api);

  await expect(service.logout()).resolves.toEqual({
    ok: false,
    error: "network",
  });
  expect(box.state.session).toEqual(session);
});

function memory(initial: Stored = emptyStored()): {
  store: Store;
  box: { state: Stored };
} {
  const box = { state: initial };
  return {
    box,
    store: {
      async load() {
        return {
          consentVersion: box.state.consentVersion,
          session: box.state.session
            ? {
                token: box.state.session.token,
                user: { ...box.state.session.user },
              }
            : null,
        };
      },
      async save(state) {
        box.state = state;
      },
    },
  };
}

function fakeApi(): Api & { calls: string[]; logout: Api["logout"] } {
  const calls: string[] = [];
  const api: Api & { calls: string[] } = {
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
      return { count: 2, reacted: false };
    },
    async addReaction() {
      calls.push("add");
    },
    async removeReaction() {
      calls.push("remove");
    },
  };
  return api;
}
