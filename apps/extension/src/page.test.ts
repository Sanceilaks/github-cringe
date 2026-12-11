import { expect, test } from "bun:test";

import {
  NAME_LINK_SELECTOR,
  PUBLIC_META_SELECTOR,
  VISIBILITY_SELECTOR,
  classify,
  maySendRepository,
  readSignals,
  type PageSignals,
} from "./page";

function signals(overrides: Partial<PageSignals> = {}): PageSignals {
  return {
    protocol: "https:",
    hostname: "github.com",
    pathname: "/torvalds/linux",
    visibilityLabel: "Public",
    repositoryPublic: "true",
    repoHref: "/torvalds/linux",
    ...overrides,
  };
}

test("a public page returns the name from the header", () => {
  expect(classify(signals())).toEqual({
    kind: "public",
    owner: "torvalds",
    name: "linux",
  });
});

test("the issues tab stays the same repository", () => {
  expect(classify(signals({ pathname: "/torvalds/linux/issues/1" }))).toEqual({
    kind: "public",
    owner: "torvalds",
    name: "linux",
  });
});

test("different URL casing does not change the header name", () => {
  expect(classify(signals({ pathname: "/Torvalds/Linux" }))).toEqual({
    kind: "public",
    owner: "torvalds",
    name: "linux",
  });
});

test("a localized label is public when the page flag is true", () => {
  expect(classify(signals({ visibilityLabel: "Публичный" })).kind).toBe(
    "public",
  );
});

test("a private label returns no name even if the page flag is still true", () => {
  const decision = classify(signals({ visibilityLabel: "Private" }));
  expect(decision).toEqual({ kind: "private" });
  expect(Object.hasOwn(decision, "owner")).toBe(false);
});

test("internal and localized private labels also block sending", () => {
  expect(classify(signals({ visibilityLabel: "Internal" })).kind).toBe(
    "private",
  );
  expect(classify(signals({ visibilityLabel: "Приватный" })).kind).toBe(
    "private",
  );
});

test("a false page flag blocks sending even when the label still says Public", () => {
  const decision = classify(signals({ repositoryPublic: "false" }));
  expect(decision).toEqual({ kind: "private" });
  expect(Object.hasOwn(decision, "name")).toBe(false);
});

test("an unconfirmed page does not yield a repository name", () => {
  expect(classify(signals({ repositoryPublic: null })).kind).toBe("ignore");
  expect(classify(signals({ visibilityLabel: null })).kind).toBe("ignore");
  expect(classify(signals({ repoHref: "/someone/else" })).kind).toBe("ignore");
});

test("another host and plain http are not a repository page", () => {
  expect(classify(signals({ hostname: "github.example.com" })).kind).toBe(
    "ignore",
  );
  expect(classify(signals({ hostname: "gist.github.com" })).kind).toBe(
    "ignore",
  );
  expect(classify(signals({ protocol: "http:" })).kind).toBe("ignore");
});

test("consent does not allow sending a private page", () => {
  expect(
    maySendRepository(classify(signals({ visibilityLabel: "Private" })), true),
  ).toBe(false);
  expect(maySendRepository(classify(signals()), false)).toBe(false);
  expect(maySendRepository(classify(signals()), true)).toBe(true);
});

test("signals are read only from the header and the page flag", () => {
  const nodes: Record<string, { text: string | null; content: string | null }> =
    {
      [VISIBILITY_SELECTOR]: { text: "Public", content: null },
      [NAME_LINK_SELECTOR]: { text: "linux", content: "/torvalds/linux" },
      [PUBLIC_META_SELECTOR]: { text: null, content: "true" },
    };
  const decision = classify(
    readSignals(
      {
        querySelector(selector) {
          const node = nodes[selector];
          if (!node) return null;
          return {
            textContent: node.text,
            getAttribute(name) {
              return name === "href" || name === "content"
                ? node.content
                : null;
            },
          };
        },
      },
      {
        protocol: "https:",
        hostname: "github.com",
        pathname: "/torvalds/linux",
      },
    ),
  );
  expect(decision).toEqual({
    kind: "public",
    owner: "torvalds",
    name: "linux",
  });
});
