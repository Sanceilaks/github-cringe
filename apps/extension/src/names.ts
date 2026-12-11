/** GitHub path names. The rules match the server check. */

export function isOwner(value: string): boolean {
  if (value.length < 1 || value.length > 39) return false;
  if (value.startsWith("-") || value.endsWith("-")) return false;

  let previousHyphen = false;
  for (const char of value) {
    const hyphen = char === "-";
    if (hyphen && previousHyphen) return false;
    const code = char.codePointAt(0) ?? 0;
    const alphanumeric =
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122);
    if (!alphanumeric && !hyphen) return false;
    previousHyphen = hyphen;
  }

  return true;
}

export function isRepoName(value: string): boolean {
  if (value.length < 1 || value.length > 100 || value.startsWith("."))
    return false;

  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    const alphanumeric =
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122);
    if (!alphanumeric && char !== "." && char !== "_" && char !== "-")
      return false;
  }

  return true;
}

/** One-time code the server puts in the redirect URL. It is not a session. */
export function isExchangeCode(value: string): boolean {
  return value.length >= 1 && value.length <= 200 && !/\s/u.test(value);
}

/** Session token safe to send in the Authorization header. */
export function isSessionToken(value: string): boolean {
  return value.length >= 20 && value.length <= 200 && !/\s/u.test(value);
}
