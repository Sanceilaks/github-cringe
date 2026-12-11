import { browser } from "wxt/browser";
import { defineContentScript } from "wxt/utils/define-content-script";

import { sendMessage, startPage } from "../src/controller";
import type { ClientRequest } from "../src/messages";
import { STORAGE_KEY } from "../src/persisted";

const STARTED = "githubCringeStarted";

export default defineContentScript({
  matches: ["https://github.com/*"],
  excludeMatches: [
    "https://github.com/login",
    "https://github.com/login/*",
    "https://github.com/logout",
    "https://github.com/logout/*",
    "https://github.com/session",
    "https://github.com/session/*",
    "https://github.com/sessions",
    "https://github.com/sessions/*",
    "https://github.com/settings",
    "https://github.com/settings/*",
  ],
  runAt: "document_idle",
  allFrames: false,
  main() {
    const marker = globalThis as typeof globalThis & { [STARTED]?: boolean };
    if (marker[STARTED]) return;
    marker[STARTED] = true;

    startPage(document, window.location, {
      send(message: ClientRequest) {
        return sendMessage(message, (value) =>
          browser.runtime.sendMessage(value),
        );
      },
      async openPopup() {
        await browser.runtime.sendMessage({ type: "popup:open" });
      },
      subscribe(listener) {
        browser.storage.onChanged.addListener((changes, area) => {
          if (
            area !== "local" ||
            !Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY)
          )
            return;
          listener();
        });
      },
    });
  },
});
