import { isSessionToken } from "./names";
import type { PublicUser } from "./messages";

export const STORAGE_KEY = "githubCringe";

export type Session = {
  token: string;
  user: PublicUser;
};

/** Consent and session. Repository names are not stored here. */
export type Stored = {
  consentVersion: number | null;
  session: Session | null;
};

export function emptyStored(): Stored {
  return { consentVersion: null, session: null };
}

export function parsePersisted(value: unknown): Stored {
  if (typeof value !== "object" || value === null) return emptyStored();
  const record = value as { consentVersion?: unknown; session?: unknown };
  return {
    consentVersion:
      typeof record.consentVersion === "number" && record.consentVersion > 0
        ? record.consentVersion
        : null,
    session: parseSession(record.session),
  };
}

function parseSession(value: unknown): Session | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as { token?: unknown; user?: unknown };
  if (typeof record.token !== "string" || !isSessionToken(record.token))
    return null;
  const user = parseUser(record.user);
  if (!user) return null;
  return { token: record.token, user };
}

function parseUser(value: unknown): PublicUser | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as {
    githubId?: unknown;
    login?: unknown;
    avatarUrl?: unknown;
  };
  if (
    typeof record.githubId !== "number" ||
    !Number.isSafeInteger(record.githubId)
  )
    return null;
  if (record.githubId <= 0) return null;
  if (typeof record.login !== "string" || !isDisplayLogin(record.login))
    return null;
  return {
    githubId: record.githubId,
    login: record.login,
    avatarUrl: httpsAvatar(record.avatarUrl),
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
