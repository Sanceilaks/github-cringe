import { browser } from "wxt/browser";

import { apiBaseUrl } from "../../src/config";
import { errorText } from "../../src/copy";
import { sendMessage } from "../../src/controller";
import { currentRedirectUrl, requestExchangeCode } from "../../src/login";
import type {
  ClientError,
  ClientRequest,
  PublicUser,
  ServiceResponse,
} from "../../src/messages";
import { policyBlocks } from "../../src/policy";

import "./style.css";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("Extension popup root is missing");

void render();

async function render(): Promise<void> {
  const consent = await ask({ type: "consent:status" });
  if (!consent.ok || consent.type !== "consent") {
    showError(consent.ok ? "unavailable" : consent.error);
    return;
  }
  if (!consent.accepted) {
    showConsent();
    return;
  }

  const session = await ask({ type: "session:status" });
  if (!session.ok || session.type !== "session") {
    showError(session.ok ? "unavailable" : session.error);
    return;
  }
  if (session.user) showSignedIn(session.user);
  else showSignedOut();
}

function showConsent(): void {
  const root = frame("GitHub Cringe");
  root.append(
    paragraph(
      "Until you agree, the extension does not send the repository name, your GitHub profile, or a session.",
    ),
    paragraph(`After you agree, requests go to ${apiBaseUrl()}.`),
    policy(),
  );
  const button = action("Agree and enable");
  button.addEventListener("click", () => {
    button.disabled = true;
    void ask({ type: "consent:accept" }).then(() => render());
  });
  root.append(button);
}

function showSignedOut(error?: ClientError): void {
  const root = frame("GitHub Cringe");
  root.append(
    paragraph(
      "Sign in with GitHub to add or remove a clown. The count is visible without signing in.",
    ),
  );
  const button = action("Sign in with GitHub");
  const status = note(error ? errorText(error) : "");
  button.addEventListener("click", () => {
    button.disabled = true;
    status.textContent = "";
    void requestExchangeCode(apiBaseUrl()).then(async (code) => {
      if (!code.ok) {
        button.disabled = false;
        status.textContent = errorText(code.error);
        return;
      }
      const response = await ask({ type: "auth:exchange", code: code.code });
      if (!response.ok || response.type !== "user") {
        button.disabled = false;
        status.textContent = errorText(
          response.ok ? "unavailable" : response.error,
        );
        return;
      }
      showSignedIn(response.user);
    });
  });
  root.append(button, status, redirectHelp(), policy());
}

function showSignedIn(
  user: PublicUser,
  error?: ClientError,
  confirming = false,
): void {
  const root = frame("GitHub Cringe");
  const row = document.createElement("div");
  row.className = "user";
  if (user.avatarUrl) {
    const avatar = document.createElement("img");
    avatar.alt = "";
    avatar.src = user.avatarUrl;
    row.append(avatar);
  }
  const login = document.createElement("strong");
  login.textContent = user.login;
  row.append(login);
  root.append(
    row,
    paragraph(
      "On a public repository, the clown button sits next to the stars.",
    ),
  );

  const actions = document.createElement("div");
  actions.className = "actions";
  if (confirming) {
    const confirm = action("Delete permanently");
    confirm.classList.add("danger");
    const cancel = action("Cancel");
    cancel.classList.add("secondary");
    confirm.addEventListener("click", () => {
      confirm.disabled = true;
      void ask({ type: "auth:delete" }).then((response) => {
        if (!response.ok) {
          showSignedIn(user, response.error);
          return;
        }
        showSignedOut();
      });
    });
    cancel.addEventListener("click", () => showSignedIn(user));
    actions.append(confirm, cancel);
    root.append(
      paragraph(
        "This deletes the account and all of your clowns. They cannot be restored.",
      ),
    );
  } else {
    const logout = action("Log out");
    logout.classList.add("secondary");
    const remove = action("Delete account");
    remove.classList.add("danger");
    logout.addEventListener("click", () => {
      logout.disabled = true;
      void ask({ type: "auth:logout" }).then((response) => {
        if (!response.ok) {
          showSignedIn(user, response.error);
          return;
        }
        showSignedOut();
      });
    });
    remove.addEventListener("click", () => showSignedIn(user, error, true));
    actions.append(logout, remove);
  }
  root.append(actions);
  if (error) root.append(note(errorText(error)));
  root.append(policy());
}

function showError(error: ClientError): void {
  const root = frame("GitHub Cringe");
  root.append(paragraph(errorText(error)));
}

function frame(title: string): HTMLElement {
  if (!app) throw new Error("Extension popup root is missing");
  app.replaceChildren();
  const heading = document.createElement("h1");
  heading.textContent = title;
  app.append(heading);
  return app;
}

function paragraph(text: string): HTMLParagraphElement {
  const element = document.createElement("p");
  element.textContent = text;
  return element;
}

function note(text: string): HTMLParagraphElement {
  const element = paragraph(text);
  element.className = "status";
  element.setAttribute("role", "status");
  return element;
}

function action(text: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  return button;
}

function policy(): HTMLElement {
  const box = document.createElement("section");
  box.className = "policy";
  box.setAttribute("aria-label", "Privacy policy");
  for (const block of policyBlocks) {
    if (block.type === "heading") {
      const heading = document.createElement("h2");
      heading.textContent = block.text;
      box.append(heading);
    } else {
      box.append(paragraph(block.text));
    }
  }
  return box;
}

function redirectHelp(): HTMLElement {
  const details = document.createElement("details");
  details.className = "redirect";
  const summary = document.createElement("summary");
  summary.textContent = "Redirect URL after sign-in";
  const text = paragraph(
    "Add this exact URL to OAUTH_REDIRECT_ALLOWLIST and restart the server. It receives a one-time code, not the session.",
  );
  const code = document.createElement("code");
  code.textContent =
    currentRedirectUrl() ?? "This browser did not provide a redirect URL.";
  details.append(summary, text, code);
  return details;
}

function ask(message: ClientRequest): Promise<ServiceResponse> {
  return sendMessage(message, (value) => browser.runtime.sendMessage(value));
}
