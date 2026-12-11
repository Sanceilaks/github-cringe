import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";

import { createApi } from "../src/api";
import { apiBaseUrl } from "../src/config";
import { dispatch } from "../src/dispatch";
import { createService } from "../src/service";
import { browserStore } from "../src/storage";

export default defineBackground(() => {
  const service = createService(browserStore(), createApi(apiBaseUrl(), fetch));

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    void dispatch(service, message, sender, {
      extensionId: browser.runtime.id,
      extensionOrigin: browser.runtime.getURL(""),
      openPopup: () => browser.action.openPopup(),
    }).then(sendResponse, () => {
      sendResponse({ ok: false, error: "unavailable" });
    });
    return true;
  });
});
