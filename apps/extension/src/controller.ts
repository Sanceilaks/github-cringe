import {
  isServiceResponse,
  type ClientRequest,
  type ServiceResponse,
} from "./messages";
import {
  ACTIONS_SELECTOR,
  classify,
  maySendRepository,
  readSignals,
  type PageLocation,
} from "./page";
import { createWidget, type Widget } from "./widget";

export type PagePort = {
  send(message: ClientRequest): Promise<ServiceResponse>;
  openPopup(): Promise<void>;
  /** Fired when consent or the session changes. The signal does not carry a repository name. */
  subscribe(listener: () => void): void;
};

/**
 * Watches GitHub navigation and shows the button only on a public repository.
 * The name is sent after consent, and the page is classified again immediately before the request.
 */
export function startPage(
  document: Document,
  location: PageLocation & { href: string },
  port: PagePort,
): void {
  let generation = 0;
  let widget: Widget | null = null;
  let loaded: string | null = null;
  let running = false;
  let queued = false;
  let revision = 0;
  let href = location.href;

  const schedule = debounce(() => {
    void render();
  });

  void render();
  port.subscribe(() => {
    revision += 1;
    loaded = null;
    schedule();
  });

  for (const name of [
    "turbo:load",
    "turbo:render",
    "soft-nav:end",
    "pjax:end",
  ]) {
    document.addEventListener(name, schedule);
  }
  window.addEventListener("popstate", schedule);
  window.addEventListener("pageshow", schedule);
  window.setInterval(() => {
    if (location.href === href) return;
    href = location.href;
    schedule();
  }, 1000);

  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  async function render(): Promise<void> {
    if (running) {
      queued = true;
      return;
    }
    running = true;
    try {
      do {
        queued = false;
        await renderOnce();
      } while (queued);
    } finally {
      running = false;
    }
  }

  async function renderOnce(): Promise<void> {
    const decision = classify(readSignals(document, location));
    if (decision.kind !== "public") {
      generation += 1;
      loaded = null;
      detach();
      return;
    }

    const anchor = document.querySelector(ACTIONS_SELECTOR);
    if (!anchor) {
      generation += 1;
      loaded = null;
      detach();
      return;
    }

    widget = ensureWidget(anchor);
    const key = `${decision.owner}/${decision.name}`;
    if (loaded === key && widget.element.isConnected) return;

    const ticket = ++generation;
    const seen = revision;
    widget.show({ kind: "loading" });
    const consent = await port.send({ type: "consent:status" });
    if (stale(ticket)) return;
    if (!consent.ok || consent.type !== "consent") {
      finish(key, seen, {
        kind: "error",
        error: consent.ok ? "unavailable" : consent.error,
      });
      return;
    }
    if (!consent.accepted) {
      finish(key, seen, { kind: "consent" });
      return;
    }

    const session = await port.send({ type: "session:status" });
    if (stale(ticket)) return;
    const signedIn =
      session.ok && session.type === "session" && session.user !== null;
    const current = classify(readSignals(document, location));
    if (
      !samePublic(current, decision) ||
      !maySendRepository(current, consent.accepted)
    )
      return;

    const reaction = await port.send({
      type: "reaction:read",
      owner: current.owner,
      name: current.name,
    });
    if (stale(ticket)) return;
    if (!reaction.ok || reaction.type !== "reaction") {
      finish(key, seen, {
        kind: "error",
        error: reaction.ok ? "unavailable" : reaction.error,
      });
      return;
    }
    finish(key, seen, {
      kind: "ready",
      count: reaction.reaction.count,
      reacted: reaction.reaction.reacted,
      signedIn,
    });
  }

  function finish(key: string, seen: number, view: Widget["view"]): void {
    if (revision !== seen || !widget) return;
    loaded = key;
    widget.show(view);
  }

  async function onClick(): Promise<void> {
    if (!widget || widget.pending) return;
    const decision = classify(readSignals(document, location));
    if (decision.kind !== "public") return;

    if (
      widget.view.kind === "consent" ||
      (widget.view.kind === "ready" && !widget.view.signedIn)
    ) {
      await port.openPopup();
      return;
    }
    if (widget.view.kind === "error") {
      loaded = null;
      await render();
      return;
    }
    if (widget.view.kind !== "ready" || !widget.view.signedIn) return;

    const consent = await port.send({ type: "consent:status" });
    const current = classify(readSignals(document, location));
    if (
      !consent.ok ||
      consent.type !== "consent" ||
      !samePublic(current, decision)
    ) {
      loaded = null;
      await render();
      return;
    }
    if (!maySendRepository(current, consent.accepted)) return;

    const removing = widget.view.reacted;
    const previous = widget.view;
    const currentWidget = widget;
    currentWidget.setPending(true);
    const response = await port.send({
      type: removing ? "reaction:remove" : "reaction:add",
      owner: current.owner,
      name: current.name,
    });
    currentWidget.setPending(false);
    if (!currentWidget.element.isConnected) return;
    if (!response.ok) {
      if (response.error === "unauthorized") {
        loaded = null;
        await render();
        return;
      }
      currentWidget.show({ kind: "error", error: response.error });
      return;
    }
    currentWidget.show({
      kind: "ready",
      count: removing ? Math.max(0, previous.count - 1) : previous.count + 1,
      reacted: !removing,
      signedIn: true,
    });
  }

  function stale(ticket: number): boolean {
    return ticket !== generation || !widget?.element.isConnected;
  }

  function ensureWidget(anchor: Element): Widget {
    if (
      widget &&
      widget.element.isConnected &&
      widget.element.parentElement === anchor
    )
      return widget;
    widget?.remove();
    const created = createWidget(document, () => {
      void onClick();
    });
    anchor.append(created.element);
    return created;
  }

  function detach(): void {
    widget?.remove();
    widget = null;
  }
}

function samePublic(
  current: ReturnType<typeof classify>,
  expected: Extract<ReturnType<typeof classify>, { kind: "public" }>,
): current is Extract<ReturnType<typeof classify>, { kind: "public" }> {
  return (
    current.kind === "public" &&
    current.owner === expected.owner &&
    current.name === expected.name
  );
}

export async function sendMessage(
  message: ClientRequest,
  send: (message: ClientRequest) => Promise<unknown>,
): Promise<ServiceResponse> {
  try {
    const response = await send(message);
    if (isServiceResponse(response)) return response;
    return { ok: false, error: "unavailable" };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

function debounce(run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(run, 50);
  };
}
