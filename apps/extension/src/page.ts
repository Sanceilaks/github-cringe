import { isOwner, isRepoName } from "./names";

/**
 * Decision for the open github.com tab.
 *
 * A public repository is returned only when the header and the page flag agree
 * with the URL. The private result has no name, so it cannot be sent by accident.
 */
export type PageDecision =
  | { kind: "ignore" }
  | { kind: "private" }
  | { kind: "public"; owner: string; name: string };

export type PageLocation = {
  protocol: string;
  hostname: string;
  pathname: string;
};

export type PageSignals = PageLocation & {
  visibilityLabel: string | null;
  repositoryPublic: string | null;
  repoHref: string | null;
};

export type ReadableNode = {
  textContent: string | null;
  getAttribute(name: string): string | null;
};

export type ReadableDocument = {
  querySelector(selector: string): ReadableNode | null;
};

export const VISIBILITY_SELECTOR =
  '#repo-title-component [data-testid="repo-visibility-label"]';
export const NAME_LINK_SELECTOR =
  '#repo-title-component [data-testid="repo-name-link"]';
export const PUBLIC_META_SELECTOR =
  'meta[name="octolytics-dimension-repository_public"]';
export const ACTIONS_SELECTOR = 'ul[data-testid="repo-header-actions"]';

// GitHub's own visibility label, including localized UI text. These are not product copy.
const PRIVATE_LABELS = new Set([
  "private",
  "internal",
  "приватный",
  "внутренний",
  "закрытый",
  "privé",
  "prive",
  "privado",
  "privada",
  "privat",
  "privato",
]);

export function readSignals(
  document: ReadableDocument,
  location: PageLocation,
): PageSignals {
  const label = document.querySelector(VISIBILITY_SELECTOR);
  const link = document.querySelector(NAME_LINK_SELECTOR);
  const meta = document.querySelector(PUBLIC_META_SELECTOR);
  return {
    protocol: location.protocol,
    hostname: location.hostname,
    pathname: location.pathname,
    visibilityLabel: label?.textContent ?? null,
    repositoryPublic: meta?.getAttribute("content") ?? null,
    repoHref: link?.getAttribute("href") ?? null,
  };
}

export function classify(signals: PageSignals): PageDecision {
  if (signals.protocol !== "https:" || signals.hostname !== "github.com") {
    return { kind: "ignore" };
  }

  const label = signals.visibilityLabel?.trim().toLowerCase() ?? "";
  if (label !== "" && PRIVATE_LABELS.has(label)) return { kind: "private" };
  if (signals.repositoryPublic === "false") return { kind: "private" };

  // No label yet, or the page flag is not exactly true: do not send the name.
  if (signals.repositoryPublic !== "true" || label === "")
    return { kind: "ignore" };

  const repo = repoFromHref(signals.repoHref);
  if (!repo || !sameRepo(signals.pathname, repo)) return { kind: "ignore" };
  return { kind: "public", owner: repo.owner, name: repo.name };
}

/** A repository name may be sent only after consent, and only for a public page. */
export function maySendRepository(
  decision: PageDecision,
  accepted: boolean,
): decision is Extract<PageDecision, { kind: "public" }> {
  return accepted && decision.kind === "public";
}

function repoFromHref(
  href: string | null,
): { owner: string; name: string } | null {
  if (!href) return null;

  let path = href;
  if (href.includes("://")) {
    try {
      const url = new URL(href);
      if (url.protocol !== "https:" || url.hostname !== "github.com")
        return null;
      path = url.pathname;
    } catch {
      return null;
    }
  }

  const hash = path.indexOf("#");
  const query = path.indexOf("?");
  const end = Math.min(
    hash === -1 ? path.length : hash,
    query === -1 ? path.length : query,
  );
  const segments = decodeSegments(path.slice(0, end));
  if (!segments || segments.length !== 2) return null;

  const [owner, name] = segments;
  if (!owner || !name || !isOwner(owner) || !isRepoName(name)) return null;
  return { owner, name };
}

function sameRepo(
  pathname: string,
  repo: { owner: string; name: string },
): boolean {
  const segments = decodeSegments(pathname);
  const owner = segments?.[0];
  const name = segments?.[1];
  if (!owner || !name) return false;
  return (
    owner.toLowerCase() === repo.owner.toLowerCase() &&
    name.toLowerCase() === repo.name.toLowerCase()
  );
}

function decodeSegments(path: string): string[] | null {
  const parts: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "") continue;
    try {
      parts.push(decodeURIComponent(segment));
    } catch {
      return null;
    }
  }
  return parts;
}
