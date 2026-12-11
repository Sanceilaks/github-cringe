import type { ClientError, PublicUser, Reaction } from "./messages";
import { isExchangeCode, isOwner, isRepoName, isSessionToken } from "./names";

export class RequestError extends Error {
  readonly code: ClientError;

  constructor(code: ClientError) {
    super(code);
    this.name = "RequestError";
    this.code = code;
  }
}

export type Api = {
  exchange(code: string): Promise<{ token: string; user: PublicUser }>;
  logout(token: string): Promise<void>;
  deleteAccount(token: string): Promise<void>;
  readReaction(
    token: string | null,
    owner: string,
    name: string,
  ): Promise<Reaction>;
  addReaction(token: string, owner: string, name: string): Promise<void>;
  removeReaction(token: string, owner: string, name: string): Promise<void>;
};

export function createApi(baseUrl: string, fetchImpl: typeof fetch): Api {
  const root = parseApiBase(baseUrl);
  if (!root) throw new RequestError("unavailable");

  return {
    async exchange(code) {
      if (!isExchangeCode(code)) throw new RequestError("bad_request");
      return parseExchange(
        await send(fetchImpl, endpoint(root, "/auth/exchange"), {
          method: "POST",
          token: null,
          body: JSON.stringify({ code }),
        }),
      );
    },
    async logout(token) {
      expectEmpty(
        await send(fetchImpl, endpoint(root, "/session"), {
          method: "DELETE",
          token,
          body: null,
        }),
      );
    },
    async deleteAccount(token) {
      expectEmpty(
        await send(fetchImpl, endpoint(root, "/account"), {
          method: "DELETE",
          token,
          body: null,
        }),
      );
    },
    async readReaction(token, owner, name) {
      return parseReaction(
        await send(fetchImpl, endpoint(root, repoPath(owner, name)), {
          method: "GET",
          token,
          body: null,
        }),
      );
    },
    async addReaction(token, owner, name) {
      expectEmpty(
        await send(
          fetchImpl,
          endpoint(root, `${repoPath(owner, name)}/reaction`),
          {
            method: "PUT",
            token,
            body: null,
          },
        ),
      );
    },
    async removeReaction(token, owner, name) {
      expectEmpty(
        await send(
          fetchImpl,
          endpoint(root, `${repoPath(owner, name)}/reaction`),
          {
            method: "DELETE",
            token,
            body: null,
          },
        ),
      );
    },
  };
}

export function parseApiBase(baseUrl: string): URL | null {
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return url;
  } catch {
    return null;
  }
}

function repoPath(owner: string, name: string): string {
  if (!isOwner(owner) || !isRepoName(name))
    throw new RequestError("bad_request");
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

function endpoint(root: URL, path: string): string {
  const url = new URL(root.href);
  const prefix = url.pathname.replace(/\/$/u, "");
  url.pathname = `${prefix}${path}`;
  url.search = "";
  url.hash = "";
  return url.href;
}

type RequestSpec = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  token: string | null;
  body: string | null;
};

async function send(
  fetchImpl: typeof fetch,
  url: string,
  spec: RequestSpec,
): Promise<unknown> {
  const headers = new Headers({ accept: "application/json" });
  if (spec.token !== null) {
    if (!isSessionToken(spec.token)) throw new RequestError("unauthorized");
    headers.set("authorization", `Bearer ${spec.token}`);
  }
  if (spec.body !== null) headers.set("content-type", "application/json");

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: spec.method,
      headers,
      body: spec.body,
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new RequestError("network");
  }

  const body = await readBody(response);
  if (!response.ok) throw errorFromResponse(response.status, body);
  return body;
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  try {
    const text = await response.text();
    if (!text) return null;
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function expectEmpty(body: unknown): void {
  if (body !== null) throw new RequestError("unavailable");
}

function parseReaction(body: unknown): Reaction {
  if (typeof body !== "object" || body === null)
    throw new RequestError("unavailable");
  const record = body as { count?: unknown; reacted?: unknown };
  if (
    typeof record.count !== "number" ||
    !Number.isSafeInteger(record.count) ||
    record.count < 0 ||
    typeof record.reacted !== "boolean"
  ) {
    throw new RequestError("unavailable");
  }
  return { count: record.count, reacted: record.reacted };
}

function parseExchange(body: unknown): { token: string; user: PublicUser } {
  if (typeof body !== "object" || body === null)
    throw new RequestError("unavailable");
  const record = body as { token?: unknown; user?: unknown };
  if (typeof record.token !== "string" || !isSessionToken(record.token)) {
    throw new RequestError("unavailable");
  }
  const user = parseUser(record.user);
  if (!user) throw new RequestError("unavailable");
  return { token: record.token, user };
}

function parseUser(value: unknown): PublicUser | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as {
    github_id?: unknown;
    login?: unknown;
    avatar_url?: unknown;
  };
  if (
    typeof record.github_id !== "number" ||
    !Number.isSafeInteger(record.github_id)
  )
    return null;
  if (record.github_id <= 0) return null;
  if (typeof record.login !== "string" || !isDisplayLogin(record.login))
    return null;
  return {
    githubId: record.github_id,
    login: record.login,
    avatarUrl: httpsAvatar(record.avatar_url),
  };
}

function isDisplayLogin(value: string): boolean {
  return (
    value.length >= 1 &&
    value.length <= 39 &&
    !/[\u0000-\u001f\u007f\s]/u.test(value)
  );
}

function httpsAvatar(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 2000)
    return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function errorFromResponse(status: number, body: unknown): RequestError {
  const code =
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
      ? body.error
      : "";
  if (status === 401 || code === "unauthorized")
    return new RequestError("unauthorized");
  if (status === 404 || code === "not_found")
    return new RequestError("not_found");
  if (status === 429 || code === "rate_limited")
    return new RequestError("rate_limited");
  if (status === 400 || code === "bad_request")
    return new RequestError("bad_request");
  return new RequestError("unavailable");
}
