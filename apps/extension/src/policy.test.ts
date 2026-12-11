import { readFileSync } from "node:fs";

import { expect, test } from "bun:test";

import { policyMarkdown } from "./policy";

test("the public policy file matches the extension text", () => {
  const file = readFileSync(
    new URL("../../../PRIVACY.md", import.meta.url),
    "utf8",
  );
  expect(file).toBe(policyMarkdown());
});
