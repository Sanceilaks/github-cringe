import { parseApiBase } from "./api";

export const DEFAULT_API_BASE = "http://127.0.0.1:3000";

export function apiBaseUrl(
  env: { WXT_API_BASE_URL?: string } = readEnv(),
): string {
  const configured = env.WXT_API_BASE_URL?.trim();
  if (!configured) return DEFAULT_API_BASE;
  const withoutSlash = configured.replace(/\/$/u, "");
  return parseApiBase(withoutSlash) ? withoutSlash : DEFAULT_API_BASE;
}

export function apiHostPermissions(bases: readonly string[]): string[] {
  const origins = new Set<string>();
  for (const base of bases) {
    const url = parseApiBase(base);
    if (url) origins.add(`${url.origin}/*`);
  }
  return [...origins];
}

function readEnv(): { WXT_API_BASE_URL?: string } {
  const env = import.meta.env as { WXT_API_BASE_URL?: string } | undefined;
  return { WXT_API_BASE_URL: env?.WXT_API_BASE_URL };
}
