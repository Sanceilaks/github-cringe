import { browser } from "wxt/browser";

import { STORAGE_KEY, parsePersisted, type Stored } from "./persisted";
import type { Store } from "./service";

export function browserStore(): Store {
  return {
    async load() {
      const stored = await browser.storage.local.get(STORAGE_KEY);
      return parsePersisted(stored[STORAGE_KEY]);
    },
    async save(state: Stored) {
      await browser.storage.local.set({
        [STORAGE_KEY]: {
          consentVersion: state.consentVersion,
          session: state.session,
        },
      });
    },
  };
}
