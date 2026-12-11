import type { ClientRequest, ServiceResponse } from "./messages";
import type { Service } from "./service";

export type ExtensionSender = {
  id?: string;
  url?: string;
};

export function dispatch(
  service: Service,
  message: unknown,
  sender: ExtensionSender,
  context: {
    extensionId: string;
    extensionOrigin: string;
    openPopup: () => Promise<void>;
  },
): Promise<ServiceResponse> {
  if (sender.id !== context.extensionId) return Promise.resolve(rejected());
  const request = parseRequest(message);
  if (!request) return Promise.resolve(rejected());

  if (request.type === "popup:open") {
    if (!fromGitHub(sender)) return Promise.resolve(rejected());
    return context
      .openPopup()
      .then(() => ({ ok: true, type: "empty" }) as const)
      .catch(() => ({ ok: false, error: "unavailable" }) as const);
  }

  if (isReaction(request)) {
    if (!fromGitHub(sender)) return Promise.resolve(rejected());
    if (request.type === "reaction:read")
      return service.readReaction(request.owner, request.name);
    if (request.type === "reaction:add")
      return service.addReaction(request.owner, request.name);
    return service.removeReaction(request.owner, request.name);
  }

  if (!fromExtension(sender, context.extensionOrigin) && !fromGitHub(sender)) {
    return Promise.resolve(rejected());
  }

  switch (request.type) {
    case "consent:status":
      return service.consentStatus();
    case "consent:accept":
      if (!fromExtension(sender, context.extensionOrigin))
        return Promise.resolve(rejected());
      return service.acceptConsent();
    case "session:status":
      return service.sessionStatus();
    case "auth:exchange":
      if (!fromExtension(sender, context.extensionOrigin))
        return Promise.resolve(rejected());
      return service.exchange(request.code);
    case "auth:logout":
      if (!fromExtension(sender, context.extensionOrigin))
        return Promise.resolve(rejected());
      return service.logout();
    case "auth:delete":
      if (!fromExtension(sender, context.extensionOrigin))
        return Promise.resolve(rejected());
      return service.deleteAccount();
    default:
      return Promise.resolve(rejected());
  }
}

function parseRequest(message: unknown): ClientRequest | null {
  if (typeof message !== "object" || message === null || !("type" in message))
    return null;
  const record = message as {
    type?: unknown;
    owner?: unknown;
    name?: unknown;
    code?: unknown;
  };
  switch (record.type) {
    case "consent:status":
    case "consent:accept":
    case "session:status":
    case "auth:logout":
    case "auth:delete":
    case "popup:open":
      return { type: record.type };
    case "auth:exchange":
      return typeof record.code === "string"
        ? { type: record.type, code: record.code }
        : null;
    case "reaction:read":
    case "reaction:add":
    case "reaction:remove":
      if (typeof record.owner !== "string" || typeof record.name !== "string")
        return null;
      return { type: record.type, owner: record.owner, name: record.name };
    default:
      return null;
  }
}

function isReaction(
  request: ClientRequest,
): request is Extract<
  ClientRequest,
  { type: "reaction:read" | "reaction:add" | "reaction:remove" }
> {
  return request.type.startsWith("reaction:");
}

function fromGitHub(sender: ExtensionSender): boolean {
  if (!sender.url) return false;
  try {
    const url = new URL(sender.url);
    return url.protocol === "https:" && url.hostname === "github.com";
  } catch {
    return false;
  }
}

function fromExtension(sender: ExtensionSender, origin: string): boolean {
  return typeof sender.url === "string" && sender.url.startsWith(origin);
}

function rejected(): ServiceResponse {
  return { ok: false, error: "bad_request" };
}
