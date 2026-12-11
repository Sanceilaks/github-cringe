import { defineConfig } from "wxt";

import { apiHostPermissions, DEFAULT_API_BASE } from "./src/config";

const LOCAL_API_BASES = [DEFAULT_API_BASE, "http://localhost:3000"];

export default defineConfig({
  targetBrowsers: ["chrome", "firefox"],
  manifest: ({ browser }) => ({
    name: "GitHub Cringe",
    description: "Adds a clown count to public GitHub repositories.",
    permissions: ["storage", "identity"],
    host_permissions: apiHostPermissions(hostBases()),
    browser_specific_settings:
      browser === "firefox"
        ? {
            gecko: {
              id: "github-cringe@github-cringe",
              strict_min_version: "140.0",
              data_collection_permissions: {
                required: [
                  "personallyIdentifyingInfo",
                  "authenticationInfo",
                  "websiteActivity",
                ],
              },
            },
          }
        : undefined,
  }),
});

function hostBases(): string[] {
  const configured = process.env.WXT_API_BASE_URL?.trim().replace(/\/$/u, "");
  return configured ? [...LOCAL_API_BASES, configured] : LOCAL_API_BASES;
}
