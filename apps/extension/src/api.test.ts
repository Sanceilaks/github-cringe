import { expect, test } from "bun:test";

import { RequestError, createApi } from "./api";

const token = "a".repeat(32);

test("reads the count without a session and does not set Authorization", async () => {
  const { fetchImpl, calls } = fakeFetch(
    json(200, { count: 3, reacted: false }),
  );
  const api = createApi("http://127.0.0.1:3000", fetchImpl);

  await expect(api.readReaction(null, "torvalds", "linux")).resolves.toEqual({
    count: 3,
    reacted: false,
  });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url).toBe("http://127.0.0.1:3000/repos/torvalds/linux");
  expect(calls[0]?.init?.method).toBe("GET");
  expect(header(calls[0]?.init, "authorization")).toBeNull();
  expect(calls[0]?.init?.redirect).toBe("error");
  expect(String(calls[0]?.url)).not.toContain(token);
});

test("sends the session only in the header", async () => {
  const { fetchImpl, calls } = fakeFetch(new Response(null, { status: 204 }));
  const api = createApi("http://127.0.0.1:3000/", fetchImpl);

  await api.addReaction(token, "octocat", "hello-world");
  expect(calls[0]?.url).toBe(
    "http://127.0.0.1:3000/repos/octocat/hello-world/reaction",
  );
  expect(calls[0]?.init?.method).toBe("PUT");
  expect(header(calls[0]?.init, "authorization")).toBe(`Bearer ${token}`);
  expect(calls[0]?.url).not.toContain(token);
});

test("an invalid name does not produce a request", async () => {
  const { fetchImpl, calls } = fakeFetch(new Response(null, { status: 204 }));
  const api = createApi("http://127.0.0.1:3000", fetchImpl);

  await expect(
    api.readReaction(null, "octo/cat", "linux"),
  ).rejects.toMatchObject({
    code: "bad_request",
  });
  expect(calls).toHaveLength(0);
});

test("the code exchange uses the request body, not the URL", async () => {
  const { fetchImpl, calls } = fakeFetch(
    json(200, {
      token,
      user: {
        github_id: 7,
        login: "octocat",
        avatar_url: "https://avatars.githubusercontent.com/u/7",
      },
    }),
  );
  const api = createApi("http://127.0.0.1:3000", fetchImpl);
  const session = await api.exchange("one-time-code");

  expect(session.user).toEqual({
    githubId: 7,
    login: "octocat",
    avatarUrl: "https://avatars.githubusercontent.com/u/7",
  });
  expect(calls[0]?.url).toBe("http://127.0.0.1:3000/auth/exchange");
  expect(calls[0]?.init?.body).toBe(JSON.stringify({ code: "one-time-code" }));
  expect(calls[0]?.url).not.toContain("one-time-code");
});

test("a server error does not surface the response body as text", async () => {
  const { fetchImpl } = fakeFetch(
    json(404, { error: "not_found", repository: "secret/private" }),
  );
  const api = createApi("http://127.0.0.1:3000", fetchImpl);

  try {
    await api.readReaction(null, "octocat", "hello");
    throw new Error("the request should have failed");
  } catch (error) {
    expect(error).toBeInstanceOf(RequestError);
    expect(error).toMatchObject({ code: "not_found" });
    expect(String(error)).not.toContain("secret/private");
  }
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fakeFetch(response: Response): {
  fetchImpl: typeof fetch;
  calls: Array<{ url: string; init?: RequestInit }>;
} {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return response.clone();
  };
  return { fetchImpl, calls };
}

function header(init: RequestInit | undefined, name: string): string | null {
  const headers = new Headers(init?.headers);
  return headers.get(name);
}
