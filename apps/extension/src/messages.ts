export const CONSENT_VERSION = 1;

export type PublicUser = {
  githubId: number;
  login: string;
  avatarUrl: string | null;
};

export type Reaction = {
  count: number;
  reacted: boolean;
};

export type ClientError =
  | "consent_required"
  | "unauthorized"
  | "not_found"
  | "rate_limited"
  | "unavailable"
  | "bad_request"
  | "network"
  | "cancelled";

export type ClientRequest =
  | { type: "consent:status" }
  | { type: "consent:accept" }
  | { type: "session:status" }
  | { type: "auth:exchange"; code: string }
  | { type: "auth:logout" }
  | { type: "auth:delete" }
  | { type: "reaction:read"; owner: string; name: string }
  | { type: "reaction:add"; owner: string; name: string }
  | { type: "reaction:remove"; owner: string; name: string }
  | { type: "popup:open" };

export type ServiceResponse =
  | { ok: true; type: "consent"; accepted: boolean }
  | { ok: true; type: "session"; user: PublicUser | null }
  | { ok: true; type: "user"; user: PublicUser }
  | { ok: true; type: "reaction"; reaction: Reaction }
  | { ok: true; type: "empty" }
  | { ok: false; error: ClientError };

export function isServiceResponse(value: unknown): value is ServiceResponse {
  if (typeof value !== "object" || value === null || !("ok" in value))
    return false;
  const record = value as { ok: unknown; type?: unknown; error?: unknown };
  if (record.ok === false) return typeof record.error === "string";
  if (record.ok !== true) return false;
  return (
    record.type === "consent" ||
    record.type === "session" ||
    record.type === "user" ||
    record.type === "reaction" ||
    record.type === "empty"
  );
}
