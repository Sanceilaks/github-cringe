import type { ClientError } from "./messages";

export function errorText(error: ClientError): string {
  switch (error) {
    case "consent_required":
      return "Accept what the extension sends before it can use the network.";
    case "unauthorized":
      return "The session is no longer valid. Sign in again.";
    case "not_found":
      return "The repository was not found, or it is not public.";
    case "rate_limited":
      return "Too many requests. Wait a moment.";
    case "unavailable":
      return "The server is unavailable.";
    case "bad_request":
      return "The server rejected the request. For sign-in, add the redirect URL to OAUTH_REDIRECT_ALLOWLIST.";
    case "network":
      return "Cannot reach the server.";
    case "cancelled":
      return "Sign-in was cancelled.";
  }
}

export function formatCount(count: number): string {
  return new Intl.NumberFormat("en-US").format(count);
}
