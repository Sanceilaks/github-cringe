import { browser } from "wxt/browser";

import { isExchangeCode } from "./names";

export type LoginCode =
  | { ok: true; code: string }
  | { ok: false; error: "cancelled" | "bad_request" | "unavailable" };

/**
 * Opens server sign-in and returns the one-time code.
 * That redirect never receives the session. The code is exchanged in a separate request.
 */
export async function requestExchangeCode(baseUrl: string): Promise<LoginCode> {
  let redirectUrl: string;
  try {
    redirectUrl = browser.identity.getRedirectURL();
  } catch {
    return { ok: false, error: "unavailable" };
  }

  let start: URL;
  try {
    start = new URL("auth/github", `${baseUrl.replace(/\/$/u, "")}/`);
  } catch {
    return { ok: false, error: "unavailable" };
  }
  start.searchParams.set("redirect_uri", redirectUrl);

  let finalUrl: string | undefined;
  try {
    finalUrl = await browser.identity.launchWebAuthFlow({
      url: start.toString(),
      interactive: true,
    });
  } catch {
    return { ok: false, error: "cancelled" };
  }
  if (!finalUrl) return { ok: false, error: "cancelled" };

  let code: string | null;
  try {
    code = new URL(finalUrl).searchParams.get("code");
  } catch {
    return { ok: false, error: "bad_request" };
  }
  if (!code || !isExchangeCode(code))
    return { ok: false, error: "bad_request" };
  return { ok: true, code };
}

export function currentRedirectUrl(): string | null {
  try {
    return browser.identity.getRedirectURL();
  } catch {
    return null;
  }
}
